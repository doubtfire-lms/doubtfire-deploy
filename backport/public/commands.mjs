export const repositories = {
  web: {label: 'Web', path: '/workspace/doubtfire-web'},
  api: {label: 'API', path: '/workspace/doubtfire-api'},
  deploy: {label: 'Deploy', path: '/workspace'},
};

// Both the preview and the devcontainer use the same restricted command builder.
// The worker always uses its own snapshot and verifies live Git state before each step.
export function plan(snapshot, action, target, sha) {
  const {branches, state, remote, selected, commits} = snapshot;
  if (action === 'fetch' && remote) return [['fetch', '--no-recurse-submodules', remote]];
  if (typeof target !== 'string' || !Object.hasOwn(branches, target)) throw new Error('Unknown branch.');
  const branch = branches[target];
  const steps = [];
  if (state.branch !== target) {
    const to = branch.local ? [target] : ['--track', '-c', target, remote + '/' + target];
    steps.push(['switch', '--no-guess', '--no-overwrite-ignore', ...to]);
  }
  if (action === 'switch' && steps.length) return steps;
  if (action === 'update' && branch.behind && !branch.ahead) {
    return [...steps, ['merge', '--ff-only', remote + '/' + target]];
  }
  if (action !== 'pick' || target === snapshot.source || !selected.includes(target))
    throw new Error('Unknown action or target.');
  const commit = commits.find((c) => c.sha === sha);
  if (!commit || commit.merge) throw new Error('Choose a single non-merge source commit.');
  if (!['missing', 'similar', 'reverted'].includes(commit.matches[target]?.kind)) {
    throw new Error('This commit is already on ' + target + '.');
  }
  if (branch.behind) throw new Error('Update ' + target + ' before cherry-picking.');
  return [...steps, ['cherry-pick', '-x', commit.sha]];
}
