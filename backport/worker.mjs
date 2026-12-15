import {randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline';
import {checkout, git, refs} from './git.mjs';
import {companion, scan} from './history.mjs';
import {plan} from './public/commands.mjs';
import {candidates} from './public/related.mjs';

const snapshots = new Map();
const stale = 'The checkout or branch tips changed. Refresh and review the command again.';

function requireClean(state) {
  if (state.operation) throw new Error('Finish the ' + state.operation + ' in the devcontainer first.');
  if (state.changed) throw new Error('The working tree has local changes. Commit or stash them first.');
}

async function run(snapshot, {action, target, sha}) {
  const {repo, branches, state, remote, source} = snapshot;
  const commands = plan(snapshot, action, target, sha);
  const output = [];
  for (const args of commands) {
    const fresh = await refs(repo);
    if (fresh.remote !== remote) throw new Error(stale);
    if (action !== 'fetch') {
      const before = branches[target],
        current = fresh.branches[target];
      const actual = await checkout(repo);
      requireClean(actual);
      if (
        !current ||
        current.tip !== before.tip ||
        current.upstream !== before.upstream ||
        fresh.branches[source]?.tip !== branches[source].tip
      )
        throw new Error(stale);
      if (args[0] === 'switch') {
        if (actual.branch !== state.branch || actual.sha !== state.sha || before.local !== current.local)
          throw new Error(stale);
      } else if (actual.branch !== target || actual.sha !== current.local) {
        throw new Error(stale);
      }
      if (action === 'pick') {
        await git(repo, 'merge-base', '--is-ancestor', sha, fresh.branches[source].tip);
      }
    }
    output.push('git ' + args.join(' '));
    try {
      output.push(await git(repo, ...args));
    } catch (error) {
      throw new Error([...output, error.message].filter(Boolean).join('\n'));
    }
  }
  return {output: output.filter(Boolean).join('\n')};
}

async function diff(snapshot, sha) {
  const found = snapshot.commits.some(
    (c) => c.sha === sha || Object.values(c.matches).some((m) => m.sha === sha || m.reverted === sha),
  );
  if (!found || !/^[a-f0-9]{40}$/.test(sha)) throw new Error('Unknown commit.');
  const output = await git(
    snapshot.repo,
    'show',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--diff-merges=first-parent',
    '--format=%B',
    '--stat',
    '--patch',
    sha,
    '--',
  );
  return output.length > 320000
    ? output.slice(0, 320000) + '\n… Preview truncated. Use git show ' + sha + ' for the full patch.'
    : output;
}

async function handle(request) {
  if (request.method === 'scan') {
    const snapshot = await scan(request);
    snapshot.id = randomUUID();
    if (snapshots.size >= 8) snapshots.delete(snapshots.keys().next().value);
    snapshots.set(snapshot.id, snapshot);
    return snapshot;
  }
  const snapshot = snapshots.get(request.id);
  if (!snapshot) throw new Error('History expired. Refresh to get the latest branch tips.');
  if (request.method === 'companion') return companion(snapshot);
  if (request.method === 'context') {
    const selected = snapshot.commits.find((c) => c.sha === request.sha);
    if (!selected) throw new Error('Select a source commit.');
    const other = await companion(snapshot);
    const ranked = candidates(snapshot, other.histories, selected);
    return [{...selected, repo: snapshot.repo}, ...ranked.slice(0, 48).map((r) => r.commit)].map(
      ({repo, sha, subject, paths, time}) => ({
        repo,
        sha,
        subject: subject.slice(0, 240),
        paths: paths.slice(0, 8),
        date: new Date(time * 1000).toISOString().slice(0, 10),
      }),
    );
  }
  if (request.method === 'diff') return diff(snapshot, request.sha);
  if (request.method === 'run') return run(snapshot, request);
  throw new Error('Unknown request.');
}

// One serial queue per server. There is no endpoint for arbitrary commands.
for await (const line of createInterface({input: process.stdin})) {
  try {
    const value = await handle(JSON.parse(line));
    process.stdout.write(JSON.stringify({value}) + '\n');
  } catch (error) {
    process.stdout.write(JSON.stringify({error: error.message}) + '\n');
  }
}
