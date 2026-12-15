import assert from 'node:assert/strict';
import {test} from 'node:test';
import {plan, repositories} from './public/commands.mjs';
import {branchChoices} from './history.mjs';
import {candidates} from './public/related.mjs';

const sha = 'a'.repeat(40);
const target = '11.2.x';
function snapshot(kind = 'missing') {
  return {
    repo: 'web',
    remote: 'upstream',
    selected: [target],
    state: {branch: 'development'},
    branches: {development: {local: sha}, [target]: {local: 'b'.repeat(40)}},
    commits: [
      {
        sha,
        type: 'fix',
        author: 'Sam',
        time: 1000,
        subject: 'fix: keep activity chart labels visible',
        paths: ['src/app/charts/activity/chart.ts'],
        matches: {[target]: {kind}},
      },
    ],
  };
}

test('a backport switches once and picks exactly one hash with provenance', () => {
  const data = snapshot();
  assert.deepEqual(plan(data, 'pick', target, sha), [
    ['switch', '--no-guess', '--no-overwrite-ignore', target],
    ['cherry-pick', '-x', sha],
  ]);
  data.state.branch = target;
  assert.deepEqual(plan(data, 'pick', target, sha), [['cherry-pick', '-x', sha]]);
});

test('already matched changes, merge commits and untrusted arguments are rejected', () => {
  for (const kind of ['direct', 'patch', 'edits', 'trailer']) {
    assert.throws(() => plan(snapshot(kind), 'pick', target, sha), /already/);
  }
  const data = snapshot();
  assert.throws(() => plan(data, 'pick', 'development', sha));
  assert.throws(() => plan(data, 'switch', '--detach'));
  assert.throws(() => plan(data, 'pick', [target], sha));
  assert.throws(() => plan(data, 'pick', target, [sha, sha]));
  assert.throws(() => plan(data, 'pick', target, 'c'.repeat(40)));
  data.commits[0].merge = true;
  assert.throws(() => plan(data, 'pick', target, sha));
});

test('behind branches need a separate fast-forward and diverged branches cannot be updated', () => {
  const data = snapshot();
  data.branches[target].behind = 1;
  assert.throws(() => plan(data, 'pick', target, sha), /Update/);
  assert.deepEqual(plan(data, 'update', target).at(-1), ['merge', '--ff-only', 'upstream/' + target]);
  data.branches[target].ahead = 2;
  assert.throws(() => plan(data, 'update', target));
});

test('Deploy uses the workspace root and only compares lower release branches', () => {
  assert.equal(repositories.deploy.path, '/workspace');
  const branches = {'10.0.x': {}, '11.0.x': {}, '11.1.x': {}, development: {}};
  const choices = branchChoices('deploy', branches);
  assert.equal(choices.source, '11.1.x');
  assert.deepEqual(choices.available, ['11.0.x', '10.0.x']);
  assert.deepEqual(branchChoices('deploy', branches, '11.0.x').available, ['10.0.x']);
  assert.equal(branchChoices('deploy', branches, 'development').source, 'development');
  assert.equal(branchChoices('api', branches, '11.0.x').source, 'development');
  assert.equal(branchChoices('web', branches, '11.0.x').source, 'development');
});

test('related changes span all repos and ignore incidental manifest edits', () => {
  const data = snapshot();
  const selected = data.commits[0];
  selected.paths.push('package.json');
  data.commits.push(
    {...selected, sha: 'd'.repeat(40), type: 'feat', subject: 'feat: draw activity chart labels'},
    {
      ...selected,
      sha: 'e'.repeat(40),
      type: 'chore',
      subject: 'chore: update dependencies',
      paths: ['package.json'],
    },
  );
  const other = {
    repo: 'api',
    commits: [
      {
        ...selected,
        sha: 'f'.repeat(40),
        type: 'feat',
        subject: 'feat: expose activity chart labels',
        paths: ['app/models/activity.rb'],
      },
    ],
  };
  const deploy = {
    repo: 'deploy',
    commits: [{...selected, sha: '1'.repeat(40), paths: ['production/activity.conf']}],
  };
  const related = candidates(data, [other, deploy], selected).filter((row) => row.strong);
  assert.deepEqual(
    related.map((row) => row.commit.repo),
    ['web', 'deploy', 'api'],
  );
});
