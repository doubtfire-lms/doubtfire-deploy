import {execFile, spawn} from 'node:child_process';
import {readFile, readdir} from 'node:fs/promises';
import {promisify} from 'node:util';
import {repositories} from './public/commands.mjs';

export const repos = Object.keys(repositories);
export const defaults = ['11.2.x', '11.1.x', '11.0.x', '10.0.x'];
const exec = promisify(execFile);

function options(repo) {
  if (!repos.includes(repo)) throw new Error('Unknown repository.');
  return {
    cwd: repositories[repo].path,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_OPTIONAL_LOCKS: '0',
      // An uninitialised submodule must never fall back to the parent repository.
      GIT_CEILING_DIRECTORIES: repo === 'deploy' ? '/' : '/workspace',
      LC_ALL: 'C',
    },
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
  };
}

export async function git(repo, ...args) {
  try {
    const flags = repo === 'deploy' ? ['-c', 'submodule.recurse=false'] : [];
    return (await exec('git', [...flags, ...args], options(repo))).stdout;
  } catch (error) {
    throw new Error([error.stdout, error.stderr].join('\n').trim() || error.message);
  }
}

export async function refs(repo) {
  const output = await git(
    repo,
    'for-each-ref',
    '--format=%(refname) %(objectname)',
    'refs/heads',
    'refs/remotes',
  );
  const refs = new Map(
    output
      .trim()
      .split('\n')
      .map((line) => line.split(' ')),
  );
  const remote = ['upstream', 'origin'].find((r) =>
    repo === 'deploy'
      ? [...refs.keys()].some((key) => key.startsWith('refs/remotes/' + r + '/'))
      : refs.has('refs/remotes/' + r + '/development'),
  );
  const branches = {};
  for (const ref of refs.keys()) {
    const match = ref.match(/^refs\/(?:heads|remotes\/([^/]+))\/(development|\d+\.\d+\.x)$/);
    if (!match || (match[1] && match[1] !== remote)) continue;
    const name = match[2];
    const local = refs.get('refs/heads/' + name);
    const upstream = remote && refs.get('refs/remotes/' + remote + '/' + name);
    branches[name] = {name, local, upstream, tip: local || upstream, ahead: 0, behind: 0};
  }
  if (repo !== 'deploy' && !branches.development) throw new Error('No development branch found.');
  return {remote, branches};
}

export async function checkout(repo) {
  const [path, branch, sha, files] = await Promise.all([
    git(repo, 'rev-parse', '--absolute-git-dir'),
    git(repo, 'branch', '--show-current'),
    git(repo, 'rev-parse', 'HEAD'),
    git(repo, 'status', '--porcelain=v1', '--no-renames', '-z', '--untracked-files=normal'),
  ]);
  const dir = path.trim();
  const names = await readdir(dir);
  const operation = Object.entries({
    CHERRY_PICK_HEAD: 'cherry-pick',
    'rebase-merge': 'rebase',
    'rebase-apply': 'rebase or am',
    MERGE_HEAD: 'merge',
    REVERT_HEAD: 'revert',
    BISECT_LOG: 'bisect',
    sequencer: 'sequencer',
    'index.lock': 'another Git command',
  }).find(([marker]) => names.includes(marker))?.[1];
  const picking =
    operation === 'cherry-pick' ? (await readFile(dir + '/CHERRY_PICK_HEAD', 'utf8')).trim() : null;
  // The dashboard itself may be an untracked directory in the Deploy checkout.
  const paths = files.split('\0').filter((p) => p && !(repo === 'deploy' && p === '?? backport/'));
  const conflicts = paths.filter((s) => /^(?:.U|U.|AA|DD) /.test(s)).map((s) => s.slice(3));
  return {branch: branch.trim(), sha: sha.trim(), changed: paths.length, operation, picking, conflicts};
}

export async function describe(repo, branch) {
  const {local, upstream, name, tip} = branch;
  if (local && upstream && local !== upstream) {
    const counts = await git(repo, 'rev-list', '--left-right', '--count', local + '...' + upstream);
    [branch.ahead, branch.behind] = counts.trim().split(/\s+/).map(Number);
  }
  if (name !== 'development') {
    const pattern = 'v' + name.slice(0, -1) + '[0-9]*';
    const tag = await git(repo, 'describe', '--tags', '--match', pattern, '--long', '--always', tip);
    const parsed = tag.trim().match(/^(v.*)-(\d+)-g[\da-f]+$/);
    if (parsed) {
      branch.tag = parsed[1];
      branch.sinceTag = Number(parsed[2]);
    }
  }
}

// A single streamed log avoids a docker exec and a Git process per commit.
// Only the patch fingerprints stay in memory, never the patch stream.
const fingerprintsByContext = new Map([
  [3, new Map()],
  [0, new Map()],
]);
export async function fingerprints(repo, commits, context = 3) {
  const patchCache = fingerprintsByContext.get(context);
  const ids = [
    ...new Set(commits.filter((c) => c.type !== 'merge' && !patchCache.has(c.sha)).map((c) => c.sha)),
  ];
  if (!ids.length) return patchCache;
  const log = spawn(
    'git',
    [
      'log',
      '--no-walk=unsorted',
      '--stdin',
      '--no-merges',
      '-p',
      '-U' + context,
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--no-color',
      '--full-index',
      '--format=commit %H',
    ],
    options(repo),
  );
  const patch = spawn('git', ['patch-id', '--stable'], options(repo));
  function finish(child) {
    return new Promise((resolve, reject) => {
      let error = '';
      child.stderr.on('data', (chunk) => {
        error += chunk;
      });
      child.on('error', reject);
      child.stdin.on('error', reject);
      child.on('close', (code) =>
        code === 0 ? resolve() : reject(new Error(error || 'Patch comparison stopped.')),
      );
    });
  }
  const done = Promise.all([finish(log), finish(patch)]);
  let result = '';
  patch.stdout.on('data', (chunk) => {
    result += chunk;
  });
  log.stdout.pipe(patch.stdin);
  log.stdin.end(ids.join('\n') + '\n');
  try {
    await done;
  } catch (error) {
    log.kill();
    patch.kill();
    throw error;
  }
  for (const sha of ids) patchCache.set(sha, null);
  for (const line of result.trim().split('\n')) {
    const [id, sha] = line.split(' ');
    if (sha) patchCache.set(sha, id);
  }
  return patchCache;
}
