import {icon, logo} from './icons.mjs';
import {plan, repositories} from './commands.mjs';
import {candidates} from './related.mjs';

const $ = (id) => document.getElementById(id);
const dialog = $('dialog');
const esc = (text) =>
  String(text ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c],
  );
const short = (sha) => sha?.slice(0, 8);
const label = (id) => repositories[id].label;
const repoIds = Object.keys(repositories);
const themes = {system: 'System', light: 'Light', dark: 'Dark'};
const root = document.documentElement;
function applyTheme(value) {
  const theme = Object.hasOwn(themes, value) ? value : 'system';
  root.dataset.theme = theme;
  if ($('theme')) {
    $('theme').value = theme;
    $('themeIcon').innerHTML = icon(theme, 18);
    $('theme').title = 'Theme · ' + themes[theme];
  }
}
applyTheme(localStorage.getItem('theme'));
window.addEventListener('storage', (event) => {
  if (event.key === 'theme' || event.key === null) applyTheme(event.newValue);
});
const day = new Intl.DateTimeFormat('en-AU', {day: 'numeric', month: 'short'});
const fullDate = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const ranges = {
  week: 'Last 7 days',
  month: 'Last month',
  quarter: 'Last 3 months',
  half: 'Last 6 months',
  year: 'Last year',
  threeYears: 'Last 3 years',
};
const descriptions = {
  direct: 'Same commit in branch history',
  trailer: 'Cherry-pick trailer references this commit',
  patch: 'Matching Git patch ID',
  edits: 'Matching title, author timestamp and edits with different surrounding lines',
  similar: 'Same title, different patch. Review before picking.',
  reverted: 'A subsequent commit records a revert. Review both patches.',
  missing: 'No backport found',
  skipped: 'Skipped in this browser',
};
const pageSize = 50;
let repo = repoIds.find((id) => id === localStorage.getItem('repo')) || 'web';
let deploySource = localStorage.getItem('deploySource');
let range = localStorage.getItem('range') || 'quarter';
let snapshot,
  histories = [],
  selected,
  visible = [],
  page = 0,
  loading = false,
  running = false;
let query = '',
  type = 'changes',
  coverage = 'all',
  ascending = false;
let errorMessage = '',
  companionError = '',
  reviewKey,
  pending,
  toastTimer;
const reviews = new Map();
const positions = {};
let skipped = new Set(JSON.parse(localStorage.getItem('skipped') || '[]'));
const verified = new Set(JSON.parse(localStorage.getItem('verified') || '[]'));

async function api(method, params = {}) {
  const response = await fetch('/api', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Backport-Token': document.querySelector('meta[name=backport-token]').content,
    },
    body: JSON.stringify({method, id: snapshot?.id, ...params}),
  });
  if (response.status === 403) throw new Error('Session expired. Reload this page.');
  const {value, error} = await response.json();
  if (error) throw new Error(error);
  return value;
}

function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').classList.add('show');
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}

function button(action, content, title = '', value = '', classes = 'btn', disabled = false) {
  return `<button type="button" data-action="${action}" data-value="${esc(value)}" class="${classes}"
    ${title ? 'title="' + esc(title) + '" aria-label="' + esc(title) + '"' : ''} ${disabled ? 'disabled' : ''}>${content}</button>`;
}
function select(id, title, items, current, symbol) {
  return `<label class="select ${current !== 'all' && current !== 'changes' && id !== 'range' ? 'active' : ''}">
    ${icon(symbol)}<select aria-label="${title}" id="${id}">${Object.entries(items)
      .map(
        ([key, value]) =>
          `<option ${key === current ? 'selected' : ''} value="${esc(key)}">${esc(value)}</option>`,
      )
      .join('')}</select>${icon('chevron', 14)}
  </label>`;
}
function badge(c) {
  return `<span class="badge ${esc(c.type)}">${esc(c.type)}</span>`;
}
function subject(c) {
  const title = c.subject.replace(/^[a-z]+(?:\([^)]+\))?!?:\s*/i, '');
  return esc(title ? title[0].toUpperCase() + title.slice(1) : c.subject);
}
function skipKey(c, branch) {
  return [repo, c.sha, branch].join(':');
}
function verifyKey(c, branch) {
  return skipKey(c, branch) + ':' + c.matches[branch].sha;
}
function manual(c, branch) {
  return c.matches[branch].kind === 'similar' && verified.has(verifyKey(c, branch));
}
function state(c, branch) {
  const kind = c.matches[branch].kind;
  if (['direct', 'patch', 'trailer', 'edits'].includes(kind) || manual(c, branch)) return 'present';
  if (skipped.has(skipKey(c, branch))) return 'skipped';
  return kind === 'missing' ? 'missing' : 'review';
}
function statusDot(status) {
  return `<span class="dot ${status}">${{present: icon('check', 13), review: '?', skipped: '−'}[status] || ''}</span>`;
}
function evidence(c, branch) {
  const match = c.matches[branch];
  if (manual(c, branch)) return branch + ' · Marked as backported in this browser · ' + short(match.sha);
  return (
    branch +
    ' · ' +
    descriptions[state(c, branch) === 'skipped' ? 'skipped' : match.kind] +
    (match.sha ? ' · ' + short(match.sha) : '')
  );
}
const copy = (sha) =>
  button('copy', short(sha) + icon('copy', 13), 'Copy full commit hash', sha, 'copy mono');
function empty(title, description = '') {
  return `<div class="empty">${icon('commit', 28)}<strong>${esc(title)}</strong><p>${esc(description)}</p></div>`;
}

function renderNav() {
  const current = snapshot?.state;
  const locked = running || loading;
  $('nav').innerHTML = `
    <span class="brand">${logo}Backport</span><span class="divider"></span>
    <div class="switcher">${repoIds.map((id) => button('repo', icon(id, 17) + label(id), 'doubtfire-' + id, id, id === repo ? 'on' : '', locked)).join('')}</div>
    <div class="grow"></div>
    <span class="connection ${!snapshot ? 'offline' : ''}"><i></i>${snapshot ? 'Devcontainer' : loading ? 'Connecting' : 'Disconnected'}</span>
    ${button(
      'branches',
      icon('branch') +
        esc(current?.branch || (current ? 'Detached HEAD' : 'Branches')) +
        icon('chevron', 14),
      'Current checkout · Switch branches or fast-forward',
      '',
      'btn checkout',
      !snapshot || locked,
    )}
    <div class="split">${button('refresh', icon('refresh', 17), 'Refresh local history', '', 'btn square ' + (loading ? 'busy' : ''), locked)}
    ${button('fetch', icon('chevron', 13), 'Fetch from ' + (snapshot?.remote || 'remote'), '', 'btn', locked || !snapshot?.remote)}</div>
    <label class="theme-control">
      <span id="themeIcon"></span>
      <select id="theme" aria-label="Theme">
        ${Object.entries(themes)
          .map(([key, name]) => `<option value="${key}">${name}</option>`)
          .join('')}
      </select>
    </label>
    ${button('settings', icon('settings', 19), 'Choose release branches and view shortcuts', '', 'plain square', !snapshot || locked)}
  `;
  applyTheme(root.dataset.theme);
}
function renderAlerts() {
  const messages = [];
  if (errorMessage)
    messages.push(
      `<div class="alert error">${icon('warn', 18)}<pre>${esc(errorMessage)}</pre>${button('dismiss', icon('close'), 'Dismiss', '', 'plain')}</div>`,
    );
  if (snapshot) {
    const {state: s, branches, remote, selected: targets} = snapshot;
    if (s.operation || s.changed) {
      const pick = s.picking;
      const summary = s.operation
        ? 'Git stopped for ' + s.operation + (pick ? ' ' + short(pick) : '')
        : s.changed + ' local change' + (s.changed === 1 ? '' : 's');
      const hint = pick
        ? 'Resolve and stage files in ' +
          repositories[repo].path +
          ', then run git cherry-pick --continue or git cherry-pick --abort. Refresh when done.'
        : s.operation
          ? 'Finish the operation in the devcontainer and refresh.'
          : 'Commit or stash changes before switching or cherry-picking.';
      messages.push(`<div class="alert">${icon('warn', 18)}<div><strong>${esc(summary)} on ${esc(s.branch || 'detached HEAD')}</strong> · ${esc(hint)}
        ${s.conflicts.length ? `<pre>${esc(s.conflicts.join('\n'))}</pre>` : ''}</div></div>`);
    }
    const behind = [snapshot.source, ...targets].filter((name) => branches[name].behind);
    if (behind.length)
      messages.push(
        `<div class="alert">${icon('warn', 18)}<span>Showing local history. ${esc(behind.join(', '))} behind ${esc(remote)}.</span>${button('branches', 'Review branches', '', '', 'text')}</div>`,
      );
    if (companionError)
      messages.push(`<div class="alert">${icon('warn', 18)} ${esc(companionError)}</div>`);
  }
  $('alerts').innerHTML = messages.join('');
}
function renderTools() {
  const {commits, selected: targets, source, sources} = snapshot;
  const sourceControl =
    repo === 'deploy'
      ? select('source', 'Source branch', Object.fromEntries(sources.map((b) => [b, b])), source, 'branch')
      : `<span class="source">${icon('branch', 14)}${esc(source)}</span>`;
  const types = {
    changes: 'All changes',
    fix: 'Fixes',
    feat: 'Features',
    perf: 'Performance',
    chore: 'Chores',
  };
  for (const kind of [...new Set(commits.map((c) => c.type))].sort()) {
    if (!Object.hasOwn(types, kind)) types[kind] = kind[0].toUpperCase() + kind.slice(1);
  }
  types.all = 'All commits';
  const statuses = {
    all: 'Coverage',
    open: 'Needs backport',
    present: 'On all branches',
    review: 'Needs review',
    skipped: 'Skipped',
  };
  for (const b of targets) statuses[b] = 'Missing on ' + b;
  if (!Object.hasOwn(types, type)) type = 'changes';
  if (!Object.hasOwn(statuses, coverage)) coverage = 'all';
  $('tools').innerHTML = `
    <div class="row heading"><h1>Commits</h1><span class="count" id="total"></span>
    ${sourceControl}<span class="grow"></span>
    ${select('range', 'History range', ranges, range, 'calendar')}</div>
    <div class="row filters"><label class="search">${icon('search', 17)}
      <input type="search" placeholder="Search commits, hashes, files…" id="query" aria-label="Search commits" value="${esc(query)}">
      <kbd>/</kbd></label>
      ${select('type', 'Commit type', types, type, 'filter')}${select('coverage', 'Branch coverage', statuses, coverage, 'layers')}</div>`;
}
function matchesFilters(c) {
  if (type === 'changes' ? c.merge || c.type === 'release' : type !== 'all' && c.type !== type)
    return false;
  if (coverage !== 'all') {
    const statuses = snapshot.selected.map((b) => state(c, b));
    if (coverage === 'open' && !statuses.some((s) => s === 'missing' || s === 'review')) return false;
    if (coverage === 'present' && !statuses.every((s) => s === 'present')) return false;
    if (['review', 'skipped'].includes(coverage) && !statuses.includes(coverage)) return false;
    if (snapshot.selected.includes(coverage) && !['missing', 'review'].includes(state(c, coverage)))
      return false;
  }
  if (!query.trim()) return true;
  const data = [c.subject, c.author, c.sha, ...c.paths, ...Object.values(c.matches).map((m) => m.sha)]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((token) => data.includes(token));
}
function filter(keep, reveal = false) {
  const previous = visible.findIndex((c) => c.sha === keep);
  visible = snapshot.commits.filter(matchesFilters);
  if (ascending) visible.reverse();
  selected =
    visible.find((c) => c.sha === keep) || visible[Math.min(previous, visible.length - 1)] || visible[0];
  page = Math.max(0, Math.floor(visible.indexOf(selected) / pageSize));
  renderList();
  renderDetail();
  if (reveal) showSelection();
}
function renderList() {
  $('total').textContent = visible.length;
  const start = page * pageSize;
  const slice = visible.slice(start, start + pageSize);
  $('table').innerHTML = slice.length
    ? `<table><thead><tr>
    <th>${button('order', '<span class="fullLabel">Commit</span><span class="compactLabel">' + esc(snapshot.source) + '</span>' + icon(ascending ? 'asc' : 'down', 14), ascending ? 'Oldest first' : 'Newest first', '', 'order')}</th>
    ${snapshot.selected.map((b) => `<th>${button('missing', b, 'Filter missing on ' + b, b, 'column ' + (coverage === b ? 'active' : ''))}</th>`).join('')}
    </tr></thead><tbody>${slice
      .map(
        (c) => `<tr data-sha="${c.sha}" class="${selected === c ? 'selected' : ''}">
      <td><button class="commit" data-action="select" data-value="${c.sha}" title="${esc(c.subject)}">
        <span class="row message">${badge(c)}<span class="clip">${subject(c)}</span></span>
        <span class="meta"><span class="mono">${short(c.sha)}</span><i>·</i><span class="clip">${esc(c.author)}</span><i>·</i>${day.format(c.time * 1000)}</span></button></td>
      ${snapshot.selected.map((b) => `<td title="${esc(evidence(c, b))}">${statusDot(state(c, b))}</td>`).join('')}
    </tr>`,
      )
      .join('')}</tbody></table>`
    : empty('No matching commits', 'Change the filters or search a longer period.') +
      button('clear', 'Clear filters', '', '', 'btn reset');
  $('table').scrollTop = 0;
  $('footer').innerHTML =
    `<div class="legend">${['present', 'missing', 'review', 'skipped'].map((s) => `<span>${statusDot(s)}${s[0].toUpperCase() + s.slice(1)}</span>`).join('')}</div>
    <div class="pager">${slice.length ? start + 1 + '–' + (start + slice.length) + ' of ' + visible.length : '0 results'}
    ${button('page', icon('left'), 'Previous page', '-1', 'plain square', !page)}${button('page', icon('right'), 'Next page', '1', 'plain square', start + pageSize >= visible.length)}</div>`;
}
function renderDetail() {
  const c = selected;
  const index = visible.indexOf(c);
  $('detailNav').innerHTML =
    `${button('list', icon('left'), 'Back to commits', '', 'plain square back')}<h2>Commit details</h2><div class="grow"></div>
    ${button('step', icon('up'), 'Previous commit · K', '-1', 'btn square', index <= 0)}
    ${button('step', icon('chevron'), 'Next commit · J', '1', 'btn square', !c || index === visible.length - 1)}`;
  if (!c) {
    $('detail').innerHTML = empty('Select a commit');
    return;
  }
  const total = snapshot.selected.length;
  const present = snapshot.selected.filter((b) => state(c, b) === 'present').length;
  $('detail').innerHTML = `
    <section class="summary">
      <div class="row">${badge(c)}${copy(c.sha)}<div class="grow"></div>
      ${button('diff', icon('files', 15) + ' View diff', 'View ' + snapshot.source + ' patch', c.sha, 'text')}</div>
      <h3>${subject(c)}</h3>
      <div class="meta"><strong>${esc(c.author)}</strong><i>·</i>${fullDate.format(c.time * 1000)}<i>·</i>${c.paths.length} file${c.paths.length === 1 ? '' : 's'}</div>
    </section>
    <section class="coverage">
      <div class="row"><h4>Branch coverage</h4><div class="grow"></div><span class="ratio">${present} of ${total} branches</span></div>
      <div class="graph">
        <div class="lane root"><span class="track"><span class="node"></span></span><strong>${esc(snapshot.source)}</strong><span class="sourceTag">Source</span></div>
        ${snapshot.selected.map((branch, i) => branchRow(c, branch, i === total - 1)).join('')}
      </div>
      ${c.merge ? '<p>Merge commit. Select an individual change to cherry-pick.</p>' : ''}
    </section>
    <section id="related"></section>`;
  $('detail').scrollTop = 0;
  renderRelated();
}

function branchRow(c, branch, last) {
  const target = snapshot.branches[branch];
  const status = state(c, branch);
  const match = c.matches[branch];
  const label = manual(c, branch)
    ? 'Verified'
    : {
        direct: 'Direct',
        patch: 'Patch match',
        edits: 'Same edits',
        trailer: 'Cherry-picked',
        similar: 'Similar title',
        reverted: 'Reverted',
        missing: 'Missing',
      }[match.kind];
  const blocked = running || loading || snapshot.state.changed || snapshot.state.operation || target.behind;
  const blockedReason = target.behind
    ? 'Update ' + branch + ' first'
    : 'Finish local changes before cherry-picking';
  const present = status === 'present';
  const tag = target.tag
    ? target.tag + (target.sinceTag ? ' + ' + target.sinceTag : '')
    : short(target.tip);
  const info = status === 'skipped' ? 'Skipped' : label;
  const line = `<svg class="rail" viewBox="0 0 60 56" aria-hidden="true">
    <path d="M12 0 V${last ? '10' : '56'}" stroke="var(--rail)" fill="none" stroke-width="2"/>
    <path d="M12 0 V10 Q12 28 30 28 H48" fill="none" stroke="currentColor" stroke-width="2"
      ${present ? '' : 'stroke-dasharray="4 4"'} stroke-linecap="round"/></svg>`;
  return `<div class="lane ${status}" title="${esc(evidence(c, branch))}">
    <span class="track">${line}${statusDot(status)}</span>
    <div class="branchInfo"><strong>${branch}</strong><small>${esc(tag)}</small></div>
    <div class="grow"></div>
    ${
      present
        ? `<div class="matched"><span>${info}</span>${button('diff', short(match.sha), 'View matching patch', match.sha, 'mono hash')}</div>`
        : status === 'skipped'
          ? button('skip', 'Undo skip', 'Include ' + branch + ' in review', branch, 'text')
          : status === 'review'
            ? button(
                'inspect',
                icon('warn', 14) + ' Review',
                'Review ' + info.toLowerCase(),
                branch,
                'btn reviewBtn',
              )
            : !c.merge
              ? button(
                  'pick',
                  icon('cherry', 16) + ' Cherry-pick',
                  blocked ? blockedReason : 'Preview cherry-pick into ' + branch,
                  branch,
                  'btn pick',
                  !!blocked,
                )
              : '<small>Missing</small>'
    }
    ${button('inspect', icon('more', 17), 'Options for ' + branch, branch, 'plain square menuBtn')}
  </div>`;
}
function renderRelated() {
  if (!selected || !$('related')) return;
  const key = repo + selected.sha;
  const review = reviews.get(key);
  const related =
    review?.related ||
    candidates(snapshot, histories, selected)
      .filter((r) => r.strong)
      .slice(0, 6);
  $('related').innerHTML = `
    <div class="row"><h4>Related commits</h4><span class="count">${related.length}</span><div class="grow"></div>
      ${button('ask', icon('spark', 15) + (reviewKey === key ? ' Reviewing…' : review ? ' Recheck' : ' Ask Codex'), 'Review feature dependencies with Codex', '', 'btn ai', !!reviewKey)}</div>
    ${review ? `<p class="advice"><strong>${esc(review.feature)}</strong> ${esc(review.summary)}</p>` : ''}
    ${
      related.length
        ? related
            .map(
              ({commit: r, reason, role}) =>
                `<button data-action="related" class="suggestion" data-value="${r.repo}:${r.sha}" title="${esc(reason)}">
        <span class="message row">${badge(r)}<span class="clip">${subject(r)}</span>${icon('right', 14)}</span>
        <span class="meta">${icon(r.repo, 13)}${label(r.repo)}<i>·</i><span class="mono">${short(r.sha)}</span><i>·</i>
          <span class="clip">${esc(role || reason)}</span></span>
        ${role ? `<span class="reason">${esc(reason)}</span>` : ''}</button>`,
            )
            .join('')
        : `<p>${review ? 'No related changes identified.' : 'No close matches in this period. Ask Codex to check for related changes.'}</p>`
    }
    ${!review && related.length ? '<small>Suggestions use titles, changed files and timing.</small>' : ''}`;
}
function showSelection() {
  if (!selected) return;
  const target = $('table').querySelector('tr[data-sha="' + selected.sha + '"]');
  if (!target) return;
  const bounds = target.getBoundingClientRect(),
    area = $('table').getBoundingClientRect();
  if (bounds.top < area.top + 42) $('table').scrollTop += bounds.top - area.top - 42;
  if (bounds.bottom > area.bottom) $('table').scrollTop += bounds.bottom - area.bottom;
}
function choose(c, open = false) {
  if (!c) return;
  selected = c;
  positions[repo] = c.sha;
  const nextPage = Math.floor(visible.indexOf(c) / pageSize);
  if (page !== nextPage) {
    page = nextPage;
    renderList();
  } else {
    $('table').querySelector('.selected')?.classList.remove('selected');
    $('table')
      .querySelector('tr[data-sha="' + c.sha + '"]')
      ?.classList.add('selected');
  }
  showSelection();
  renderDetail();
  if (open && matchMedia('(max-width: 950px)').matches) {
    document.querySelector('.inspector').scrollIntoView({behavior: 'smooth'});
  }
}

async function load(keep = selected?.sha, message = '') {
  if (loading) return;
  loading = true;
  const repoChanged = repo !== snapshot?.repo;
  if (repoChanged) {
    snapshot = null;
    histories = [];
    selected = null;
    visible = [];
  }
  errorMessage = message;
  companionError = '';
  renderNav();
  renderAlerts();
  if (!snapshot) {
    $('tools').innerHTML = '';
    $('table').innerHTML =
      '<div class="empty"><span class="spinner"></span><strong>Comparing patches…</strong><p>Reading doubtfire-' +
      repo +
      ' in the devcontainer</p></div>';
    $('footer').innerHTML = $('detailNav').innerHTML = $('detail').innerHTML = '';
  }
  document.querySelector('.workspace').inert = true;
  try {
    const targets = JSON.parse(localStorage.getItem('targets-' + repo) || 'null');
    snapshot = await api('scan', {repo, range, targets, deploySource});
    loading = false;
    histories = [];
    document.title = 'Backport · doubtfire-' + repo;
    renderTools();
    filter(keep, true);
    const id = snapshot.id;
    api('companion')
      .then((value) => {
        if (snapshot?.id === id) {
          histories = value.histories;
          if (value.unavailable.length) {
            companionError =
              'Related commits unavailable for ' + value.unavailable.map(label).join(', ') + '.';
            renderAlerts();
          }
          renderRelated();
        }
      })
      .catch(() => {
        if (snapshot?.id === id) {
          companionError = 'Related commits are limited to this repo. Refresh to retry.';
          renderAlerts();
        }
      });
  } catch (error) {
    errorMessage = [message, error.message].filter(Boolean).join('\n');
    if (!snapshot)
      $('table').innerHTML =
        empty('Unable to read the repository', 'Check the devcontainer, then refresh.') +
        button('refresh', 'Try again', '', '', 'btn reset');
    else {
      range = snapshot.range;
      deploySource = snapshot.deploySource;
      renderTools();
      filter(keep, true);
    }
  } finally {
    loading = false;
    document.querySelector('.workspace').inert = false;
    renderAlerts();
    renderNav();
  }
}

function modal(title, body, actions = '', wide = false) {
  dialog.className = wide ? 'wide' : '';
  dialog.innerHTML = `<div class="modalHeader"><h2 id="dialogTitle">${esc(title)}</h2>
    ${button('close', icon('close', 18), 'Close', '', 'plain square')}</div>
    <div id="modalBody">${body}</div>${actions ? '<div class="modalFooter">' + button('close', 'Cancel') + actions + '</div>' : ''}`;
  if (!dialog.open) dialog.showModal();
  $('modalBody').scrollTop = 0;
}
function branches() {
  const {branches, state: s, selected, available, remote} = snapshot;
  const blocked = s.changed || s.operation;
  const list = [...new Set([snapshot.source, ...selected, ...available, ...snapshot.sources])];
  modal(
    'Switch branch',
    `<p>Working in <code>${repositories[repo].path}</code>. This changes the active checkout for this repository.</p>
    ${list
      .map((name) => {
        const b = branches[name];
        const details = [
          b.tag && b.tag + (b.sinceTag ? ' + ' + b.sinceTag : ''),
          !b.local
            ? remote + ' only'
            : !b.upstream
              ? 'Local only'
              : b.ahead || b.behind
                ? [b.ahead ? b.ahead + ' ahead' : '', b.behind ? b.behind + ' behind' : '']
                    .filter(Boolean)
                    .join(', ')
                : 'Up to date',
        ];
        return `<div class="branchLine">${icon('branch')}<div><strong>${name}</strong><small>${esc(details.filter(Boolean).join(' · '))}</small></div>
        <div class="grow"></div>${b.behind && !b.ahead ? button('update', 'Fast-forward', 'Switch and fast-forward ' + name, name, 'btn', !!blocked) : ''}
        ${name === s.branch ? '<span class="current">Current</span>' : button('switch', 'Switch', 'Switch to ' + name, name, 'btn', !!blocked)}</div>`;
      })
      .join('')}
    <p>${remote ? 'Compared with local ' + esc(remote) + ' refs. Fetch to check for newer commits.' : 'Showing local refs.'}</p>
    ${remote ? button('fetch', icon('fetch') + ' Fetch ' + esc(remote)) : ''}`,
  );
}

function settings() {
  modal(
    'Release branches',
    `<p>Choose the comparison columns for doubtfire-${repo}. Cherry-picks always target one branch at a time.</p>
    ${snapshot.available
      .map(
        (
          b,
        ) => `<label class="branchLine"><input type="checkbox" name="target" value="${b}" ${snapshot.selected.includes(b) ? 'checked' : ''}>
      ${b}<span class="grow"></span><code>${esc(snapshot.branches[b].tag || short(snapshot.branches[b].tip))}</code></label>`,
      )
      .join('')}
    <h4>Keyboard shortcuts</h4><p><kbd>J</kbd> Next commit &nbsp; <kbd>K</kbd> Previous commit &nbsp; <kbd>/</kbd> Search</p>
    <p>All changes excludes merges and release commits. Choose All commits to see them. Skips stay in this browser.</p>`,
    button('save', 'Apply branches', '', '', 'btn primary'),
  );
}

function inspect(branch) {
  const b = snapshot.branches[branch],
    c = selected,
    m = c.matches[branch],
    s = state(c, branch);
  const blocked = snapshot.state.changed || snapshot.state.operation;
  modal(
    branch + ' · ' + (s === 'review' ? 'Review match' : 'Branch details'),
    `
    <div class="row">${badge(c)}${copy(c.sha)}</div><h3>${subject(c)}</h3>
    <p>${esc(manual(c, branch) ? 'You marked this match as backported in this browser.' : descriptions[m.kind])}</p>
    <div class="row wrap">${button('diff', 'Source diff', '', '' + c.sha)}
      ${m.sha ? button('diff', 'Target diff · ' + short(m.sha), '', m.sha) : ''}
      ${m.sha && m.sha !== c.sha ? button('compare', 'Compare patches', '', branch, 'btn primary') : ''}
      ${m.reverted ? button('diff', 'Revert · ' + short(m.reverted), '', m.reverted) : ''}</div>
    ${m.kind === 'similar' && s !== 'skipped' ? button('verify', icon('check') + (manual(c, branch) ? 'Undo verification' : 'Mark as backported'), 'Verify match in this browser', branch, 'text verify') : ''}
    <div class="branchLine"><div><strong>${branch}</strong><small>${b.local ? 'Local' : esc(snapshot.remote)} · ${short(b.tip)}</small></div>
      <div class="grow"></div>${snapshot.state.branch === branch ? '<span class="current">Current</span>' : button('switch', 'Switch branch', '', branch, 'btn', !!blocked)}</div>
    ${b.tag ? `<div class="branchLine">${icon('tag')} ${esc(b.tag)} <span class="muted">${b.sinceTag ? ' · ' + b.sinceTag + ' commits since tag' : ' · At tip'}</span></div>` : ''}
    ${s !== 'present' ? '<p>Skip removes this branch from the outstanding work for this commit on this browser.</p>' : ''}`,
    s === 'present'
      ? ''
      : button('skip', s === 'skipped' ? 'Undo skip' : 'Skip branch', '', branch) +
          (!c.merge && s !== 'skipped'
            ? button(
                'pick',
                icon('cherry') + ' Cherry-pick',
                '',
                branch,
                'btn primary',
                !!blocked || !!b.behind,
              )
            : ''),
  );
}

function preview(action, target) {
  const {state, remote} = snapshot;
  const sha = selected?.sha;
  const commands = plan(snapshot, action, target, sha);
  const pick = action === 'pick';
  const title = {
    fetch: 'Fetch ' + remote,
    update: 'Fast-forward ' + target,
    pick: 'Cherry-pick into ' + target,
    switch: 'Switch to ' + target,
  }[action];
  const description = {
    fetch: 'Update remote-tracking refs for this repository. Your checkout stays on the current branch.',
    switch: 'Change the active checkout in your devcontainer.',
    update: 'Advance this checkout to the fetched branch tip. Git will stop if the branches have diverged.',
    pick:
      'Apply one commit locally and leave this repository on ' +
      target +
      '. Conflicts stay open in the devcontainer. No push or tag.',
  }[action];
  pending = {action, target, sha};
  modal(
    title,
    `
    ${pick ? `<div class="row">${badge(selected)}${copy(sha)}</div><h3>${subject(selected)}</h3>` : ''}
    ${pick && stateOfReview(target) ? '<div class="alert">' + esc(descriptions[selected.matches[target].kind]) + '</div>' : ''}
    <p>${esc(description)}</p>
    <pre class="commands">cd ${repositories[repo].path}\n${commands
      .map((args) => 'git ' + args.join(' '))
      .map(esc)
      .join('\n')}</pre>
    <p>Current checkout · <strong>${esc(state.branch || 'detached')} @ ${short(state.sha)}</strong></p>`,
    button('confirm', pick ? icon('cherry') + ' Cherry-pick' : esc(title), '', '', 'btn primary'),
  );
}
function stateOfReview(target) {
  return state(selected, target) === 'review';
}

async function run() {
  if (!pending || running) return;
  const request = pending;
  pending = null;
  running = true;
  dialog.close();
  renderNav();
  document.querySelector('.workspace').inert = true;
  $('alerts').innerHTML =
    '<div class="alert working"><span class="spinner"></span>Running Git in doubtfire-' + repo + '…</div>';
  let message = '';
  try {
    await api('run', request);
    toast(
      {
        pick: 'Cherry-picked ' + short(request.sha) + ' into ' + request.target,
        switch: 'Switched to ' + request.target,
        update: 'Updated ' + request.target,
        fetch: 'Fetched ' + snapshot.remote,
      }[request.action],
    );
  } catch (error) {
    message = error.message;
  } finally {
    running = false;
    await load(request.sha, message);
  }
}

function patchHtml(patch) {
  const content = patch
    .split('\n')
    .map((line) => {
      const color = line.startsWith('diff --git')
        ? 'file'
        : line.startsWith('@@')
          ? 'hunk'
          : line.startsWith('+')
            ? 'plus'
            : line.startsWith('-')
              ? 'minus'
              : '';
      return '<span class="' + color + '">' + esc(line) + '</span>';
    })
    .join('\n');
  return `<pre class="diff">${content}</pre>`;
}

async function diff(sha) {
  modal('Patch · ' + short(sha), '<p>Loading patch…</p>', '', true);
  const body = $('modalBody');
  try {
    const patch = await api('diff', {sha});
    body.innerHTML =
      `<div class="row">${copy(sha)}<span class="grow"></span> doubtfire-${repo}</div>` + patchHtml(patch);
  } catch (error) {
    body.textContent = error.message;
  }
}

async function compare(branch) {
  const match = selected.matches[branch];
  modal(
    'Compare patches · ' + branch,
    '<p>Reading both patches…</p>',
    button('inspect', 'Back to branch', '', branch, 'btn primary'),
    true,
  );
  const body = $('modalBody');
  const shas = [selected.sha, match.sha];
  try {
    const patches = await Promise.all(shas.map((sha) => api('diff', {sha})));
    body.innerHTML =
      '<div class="comparison">' +
      patches
        .map(
          (patch, i) =>
            `<section><div class="row"><strong>${esc(i ? branch : snapshot.source)}</strong>${copy(shas[i])}</div>${patchHtml(patch)}</section>`,
        )
        .join('') +
      '</div>';
  } catch (error) {
    body.textContent = error.message;
  }
}

async function askCodex() {
  dialog.close();
  const key = repo + selected.sha;
  reviewKey = key;
  renderRelated();
  try {
    const result = await api('ask', {sha: selected.sha});
    reviews.set(key, result);
    if (key !== repo + selected?.sha) toast('Codex review ready · ' + result.feature);
  } catch (error) {
    errorMessage = error.message;
    renderAlerts();
  } finally {
    reviewKey = null;
    renderRelated();
  }
}

function clearFilters() {
  query = '';
  type = 'changes';
  coverage = 'all';
}
function step(delta) {
  choose(visible[visible.indexOf(selected) + delta]);
}
function changeRepo(id, sha) {
  positions[repo] = selected?.sha;
  repo = id;
  localStorage.setItem('repo', id);
  if (sha) clearFilters();
  load(sha || positions[id]);
}

document.addEventListener('click', async (event) => {
  const el = event.target.closest('[data-action]');
  if (loading || running) return;
  if (!el) {
    const row = event.target.closest('tr[data-sha]');
    if (row)
      choose(
        visible.find((c) => c.sha === row.dataset.sha),
        true,
      );
    return;
  }
  const {action, value} = el.dataset;
  switch (action) {
    case 'repo':
      if (value !== repo) changeRepo(value);
      break;
    case 'refresh':
      load();
      break;
    case 'list':
      window.scrollTo({top: 0, behavior: 'smooth'});
      break;
    case 'dismiss':
      errorMessage = '';
      renderAlerts();
      break;
    case 'branches':
      branches();
      break;
    case 'settings':
      settings();
      break;
    case 'save': {
      const targets = Array.from(dialog.querySelectorAll('input:checked'), (el) => el.value);
      if (!targets.length || targets.length > 8) {
        $('modalBody').querySelector('p').textContent = 'Choose between one and eight release branches.';
        return;
      }
      localStorage.setItem('targets-' + repo, JSON.stringify(targets));
      dialog.close();
      load();
      break;
    }
    case 'clear':
      clearFilters();
      renderTools();
      filter();
      break;
    case 'order':
      ascending = !ascending;
      filter();
      break;
    case 'missing':
      coverage = coverage === value ? 'all' : value;
      renderTools();
      filter();
      break;
    case 'select':
      choose(
        visible.find((c) => c.sha === value),
        true,
      );
      break;
    case 'step':
      step(Number(value));
      break;
    case 'page':
      choose(visible[(page + Number(value)) * pageSize]);
      break;
    case 'diff':
      diff(value);
      break;
    case 'compare':
      compare(value);
      break;
    case 'close':
      dialog.close();
      break;
    case 'copy':
      try {
        await navigator.clipboard.writeText(value);
        toast('Commit hash copied');
      } catch {
        modal('Commit hash', '<code>' + esc(value) + '</code>');
      }
      break;
    case 'inspect':
      inspect(value);
      break;
    case 'verify': {
      const key = verifyKey(selected, value);
      if (verified.has(key)) verified.delete(key);
      else verified.add(key);
      localStorage.setItem('verified', JSON.stringify([...verified]));
      dialog.close();
      filter(selected.sha, true);
      break;
    }
    case 'skip': {
      const key = skipKey(selected, value);
      if (skipped.has(key)) skipped.delete(key);
      else skipped.add(key);
      localStorage.setItem('skipped', JSON.stringify([...skipped]));
      dialog.close();
      filter(selected.sha, true);
      break;
    }
    case 'pick':
    case 'switch':
    case 'update':
    case 'fetch':
      preview(action, value);
      break;
    case 'confirm':
      await run();
      break;
    case 'related': {
      const [id, sha] = value.split(':');
      if (id !== repo) changeRepo(id, sha);
      else {
        if (!visible.some((c) => c.sha === sha)) {
          clearFilters();
          renderTools();
          filter(sha, true);
        }
        choose(visible.find((c) => c.sha === sha));
      }
      break;
    }
    case 'ask':
      modal(
        'Review related commits',
        `<h3>${subject(selected)}</h3>
        <p>Codex will look for prerequisites and follow-up changes across Web, API and Deploy. It receives titles, dates and up to eight changed file paths per commit for this change and up to 48 candidates.</p>
        <p>Uses the server’s signed-in Codex CLI and your model allowance. Suggestions only. No patches or file contents are included.</p>`,
        button('review', icon('spark') + ' Ask Codex', '', '', 'btn primary'),
      );
      break;
    case 'review':
      await askCodex();
      break;
  }
});
document.addEventListener('input', (event) => {
  if (event.target.id === 'query') {
    query = event.target.value;
    filter();
  }
});
document.addEventListener('change', (event) => {
  const {id, value} = event.target;
  if (id === 'theme') {
    applyTheme(value);
    localStorage.setItem('theme', value);
  }
  if (id === 'source') {
    deploySource = value;
    localStorage.setItem('deploySource', value);
    clearFilters();
    reviews.clear();
    load(null);
  }
  if (id === 'range') {
    range = value;
    localStorage.setItem('range', range);
    load();
  }
  if (id === 'type' || id === 'coverage') {
    if (id === 'type') type = value;
    else coverage = value;
    renderTools();
    filter();
  }
});
document.addEventListener('keydown', (event) => {
  if (
    dialog.open ||
    loading ||
    running ||
    !snapshot ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.target.matches('input, select')
  )
    return;
  if (event.key === '/') {
    event.preventDefault();
    $('query').focus();
  }
  if (['j', 'ArrowDown', 'k', 'ArrowUp'].includes(event.key)) {
    event.preventDefault();
    step(['j', 'ArrowDown'].includes(event.key) ? 1 : -1);
  }
});
load();
