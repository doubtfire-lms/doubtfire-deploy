import {checkout, defaults, describe, fingerprints, git, refs, repos} from './git.mjs';

const windows = {
  week: '1 week',
  month: '1 month',
  quarter: '3 months',
  half: '6 months',
  year: '12 months',
  threeYears: '3 years',
};
const history = new Map();

function commitType(subject, parents) {
  if (parents.includes(' ')) return 'merge';
  if (/^chore\(release\)/i.test(subject)) return 'release';
  const type = subject.match(/^([a-z]+)(?:\([^)]+\))?!?:/i)?.[1]?.toLowerCase();
  return (
    {fixes: 'fix', bugfix: 'fix', hotfix: 'fix', feature: 'feat', chores: 'chore'}[type] || type || 'other'
  );
}

async function log(repo, tip, range, source) {
  const key = [repo, tip, range, source, Math.floor(Date.now() / 3600000)].join(':');
  if (history.has(key)) return history.get(key);
  const data = await git(
    repo,
    'log',
    '--since=' + windows[range] + ' ago',
    '--no-show-signature',
    '--format=%x00%H%x00%P%x00%ct%x00%an%x00%s%x00%b%x00%at%x00',
    ...(source ? ['--name-only', '--no-renames'] : []),
    tip,
    '--',
  );
  const parts = data.split('\0');
  const commits = [];
  for (let i = 1; i + 7 < parts.length; i += 8) {
    const [sha, parents, time, author, subject, body, authored, files] = parts.slice(i, i + 8);
    commits.push({
      sha,
      time: Number(time),
      author,
      authored,
      subject,
      type: commitType(subject, parents),
      merge: parents.includes(' '),
      paths: source ? files.split('\n').filter(Boolean) : undefined,
      origins: Array.from(body.matchAll(/^\(cherry picked from commit ([\da-f]{40})\)$/gm), (m) => m[1]),
      revert: body.match(/^This reverts commit ([\da-f]{40})/m)?.[1],
    });
  }
  if (history.size >= 32) history.delete(history.keys().next().value);
  history.set(key, commits);
  return commits;
}

function title(commit) {
  return commit.subject
    .trim()
    .toLowerCase()
    .replace(/^\[backport [^\]]+\]\s*/, '')
    .replace(/ \(#\d+\)$/, '');
}

async function coverage(repo, source, branch, sourceTip, range) {
  // Reachability is independent of the date of a target branch's last commit.
  const [unique, targets] = await Promise.all([
    git(repo, 'rev-list', sourceTip, '^' + branch.tip),
    log(repo, branch.tip, range, false),
  ]);
  const missing = new Set(unique.trim().split('\n'));
  const trailers = new Map(),
    subjects = new Map(),
    reverts = new Map();
  for (const c of targets) {
    for (const sha of c.origins) trailers.set(sha, c);
    const key = title(c);
    if (!subjects.has(key)) subjects.set(key, c);
    if (c.revert) reverts.set(c.revert, c.sha);
  }
  const unmatched = source.filter((c) => missing.has(c.sha) && !trailers.has(c.sha));
  const patches = new Map();
  let ids;
  if (unmatched.length) {
    ids = await fingerprints(repo, [...unmatched, ...targets]);
    for (const c of targets) {
      const id = ids.get(c.sha);
      if (id && !patches.has(id)) patches.set(id, c);
    }
  }
  // Cherry-picks preserve the author's timestamp. Only compare zero-context
  // patches with this extra evidence and a matching title, never in isolation.
  const possible = unmatched.flatMap((c) => {
    const candidate = subjects.get(title(c));
    if (!candidate || patches.has(ids.get(c.sha)) || c.authored !== candidate.authored) return [];
    return [c, candidate];
  });
  const edits = await fingerprints(repo, possible, 0);
  for (const c of source) {
    let kind, match;
    if (!missing.has(c.sha)) {
      kind = 'direct';
      match = c;
    } else if (trailers.has(c.sha)) {
      kind = 'trailer';
      match = trailers.get(c.sha);
    } else if (patches.has(ids.get(c.sha))) {
      kind = 'patch';
      match = patches.get(ids.get(c.sha));
    } else if (subjects.has(title(c))) {
      match = subjects.get(title(c));
      kind =
        c.authored === match.authored && edits.get(c.sha) && edits.get(c.sha) === edits.get(match.sha)
          ? 'edits'
          : 'similar';
    } else {
      kind = 'missing';
    }
    const reverted = reverts.get(match?.sha);
    c.matches[branch.name] = {kind: reverted ? 'reverted' : kind, sha: match?.sha, reverted};
  }
}

export function branchChoices(repo, branches, deploySource) {
  const releases = Object.keys(branches)
    .filter((b) => b !== 'development')
    .sort((a, b) => b.localeCompare(a, 'en', {numeric: true}));
  const sources = repo === 'deploy' ? releases.slice(0, -1) : [];
  if (branches.development) sources.push('development');
  if (!sources.length) throw new Error('No source branch with a lower release was found.');
  const source = sources.includes(deploySource) ? deploySource : sources[0];
  const available = source === 'development' ? releases : releases.slice(releases.indexOf(source) + 1);
  return {source, sources, available};
}

export async function scan({repo, range, targets, deploySource}) {
  if (!Object.hasOwn(windows, range)) throw new Error('Invalid date range.');
  const {branches, remote} = await refs(repo);
  const {source, sources, available} = branchChoices(repo, branches, deploySource);
  const wanted = targets ?? defaults;
  if (!Array.isArray(wanted) || wanted.length > 8) throw new Error('Choose up to eight release branches.');
  let selected = available.filter((b) => wanted.includes(b));
  if (!selected.length) selected = available.slice(0, 4);
  const sourceTip = branches[source].tip;
  const commits = (await log(repo, sourceTip, range, true)).map((c) => ({...c, matches: {}}));
  // Keep one patch-id process pair active at a time and reuse fingerprints between branches.
  for (const name of selected) await coverage(repo, commits, branches[name], sourceTip, range);
  await Promise.all(Object.values(branches).map((b) => describe(repo, b)));
  const state = await checkout(repo);
  return {
    repo,
    range,
    source,
    sources,
    deploySource,
    selected,
    available,
    branches,
    remote,
    commits,
    state,
  };
}

export async function companion({repo, range, deploySource}) {
  if (!repos.includes(repo) || !Object.hasOwn(windows, range)) throw new Error('Unknown history.');
  const others = repos.filter((id) => id !== repo);
  const results = await Promise.allSettled(
    others.map(async (id) => {
      const {branches} = await refs(id);
      const {source} = branchChoices(id, branches, deploySource);
      return {repo: id, commits: await log(id, branches[source].tip, range, true)};
    }),
  );
  return {
    histories: results.filter((result) => result.status === 'fulfilled').map((result) => result.value),
    unavailable: others.filter((_, i) => results[i].status === 'rejected'),
  };
}
