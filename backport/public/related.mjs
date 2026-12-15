const ignored = new Set(
  'a an the of and in to on with for at when from into use using by is if be are as or no not new add adds make get set can allow show update fix fixes feat remove prevent keep only all after before instead during on without missing support change improve bump chore refactor perf test tests ci'.split(
    ' ',
  ),
);
const genericFiles =
  /(^|\/)(package(-lock)?\.json|CHANGELOG\.md|Gemfile(\.lock)?|schema\.rb|routes\.rb|doubtfire-angular\.module\.ts)$/;
const words = (text) =>
  new Set((text.toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter((t) => !ignored.has(t)));
const intersection = (left, right) => [...left].filter((value) => right.has(value));

function features(commit) {
  const paths = commit.paths.filter((p) => !genericFiles.test(p));
  return {
    tokens: words(commit.subject.replace(/ \(#\d+\)$/, '')),
    files: new Set(paths),
    dirs: new Set(paths.filter((p) => p.split('/').length >= 5).map((p) => p.slice(0, p.lastIndexOf('/')))),
  };
}

// Rank candidates for both the immediate local suggestions and optional Codex review.
// A shared manifest, author, or timestamp alone is never a local suggestion.
export function candidates(snapshot, histories, selected) {
  const data = [
    ...snapshot.commits.map((c) => ({...c, repo: snapshot.repo})),
    ...histories.flatMap((other) => other.commits.map((c) => ({...c, repo: other.repo}))),
  ];
  const source = features(selected);
  const frequency = new Map();
  for (const c of data) {
    for (const token of words(c.subject)) frequency.set(token, (frequency.get(token) || 0) + 1);
  }
  const ranked = [];
  for (const c of data) {
    if (c.sha === selected.sha || c.merge || c.type === 'release') continue;
    const same = c.repo === snapshot.repo;
    const f = features(c);
    const files = same ? intersection(source.files, f.files) : [];
    const dirs = same ? intersection(source.dirs, f.dirs) : [];
    const tokens = intersection(source.tokens, f.tokens);
    const days = Math.abs(selected.time - c.time) / 86400;
    // Keep shared terms useful even in a short window dominated by one feature.
    const text = tokens.reduce(
      (n, t) => n + Math.max(1, Math.min(2.6, Math.log(data.length / (frequency.get(t) || 1)) / 1.75)),
      0,
    );
    const overlap = Math.min(6, files.length * 2.4) + (dirs.length ? 1.5 : 0);
    const proximity =
      (days < 1 ? 2 : days < 7 ? 1 : 0) + (days < 3 && selected.author === c.author ? 0.5 : 0);
    const score = (text + overlap + proximity) / (1 + days / 45);
    const strong =
      score >= 5 &&
      (tokens.length >= 2 ||
        (files.length && (tokens.length || days < 1)) ||
        (dirs.length && tokens.length));
    const reason = [
      files.length
        ? files.length + ' shared file' + (files.length === 1 ? '' : 's')
        : dirs.length
          ? 'Same folder'
          : '',
      tokens.length ? tokens.slice(0, 4).join(', ') : '',
    ]
      .filter(Boolean)
      .join(' · ');
    ranked.push({commit: c, score, strong, reason});
  }
  return ranked.sort((a, b) => b.score - a.score);
}
