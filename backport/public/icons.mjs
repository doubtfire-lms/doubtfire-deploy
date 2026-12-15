const paths = {
  system: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor"/>',
  light:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  dark: '<path d="M20.8 14.1A9.1 9.1 0 0 1 9.9 3.2 9 9 0 1 0 20.8 14.1Z"/>',
  web: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  api: '<ellipse cx="12" cy="5" rx="8.5" ry="3.2"/><path d="M3.5 5v14c0 4 17 4 17 0V5M3.5 12c0 4 17 4 17 0"/>',
  deploy: '<path d="m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 20V12L3 7m9 5 9-5m-13.5-2.5 9 5"/>',
  branch:
    '<circle cx="6" cy="18" r="3"/><circle cx="18" cy="6" r="3"/><path d="M6 3v12m12-6c0 5-4 9-9 9"/>',
  commit: '<circle cx="12" cy="12" r="4"/><path d="M2 12h6m8 0h6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="M12 4v16m-6-6 6 6 6-6"/>',
  asc: '<path d="M12 20V4m-6 6 6-6 6 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1"/>',
  refresh: '<path d="M20.5 10A8.5 8.5 0 0 0 6 6L3 9m0-6v6h6M3.5 14A8.5 8.5 0 0 0 18 18l3-3m0 6v-6h-6"/>',
  sliders:
    '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/>',
  settings:
    '<path d="m9 4 .8-2h4.4l.8 2 2.3 1.3 2.2-.25 2.2 3.8-1.4 1.8v2.7l1.4 1.8-2.2 3.8-2.2-.25L15 20l-.8 2H9.8L9 20l-2.3-1.3-2.2.25-2.2-3.8 1.4-1.8v-2.7L2.3 8.85l2.2-3.8 2.2.25Z"/><circle cx="12" cy="12" r="3.5"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  skip: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
  more: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></g>',
  filter: '<path d="M3 6h18M6 12h12m-9 6h6"/>',
  spark:
    '<path d="M10.5 4.5c.9 5.8 2.7 7.6 8.5 8.5-5.8.9-7.6 2.7-8.5 8.5C9.6 15.7 7.8 13.9 2 13c5.8-.9 7.6-2.7 8.5-8.5ZM19 2v6m-3-3h6"/>',
  files: '<path d="M6 2h8l5 5v15H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm8 0v6h5M9 12h6M9 16h4"/>',
  layers: '<path d="m2 7 10-5 10 5-10 5-10-5Zm0 5 10 5 10-5M2 17l10 5 10-5"/>',
  diff: '<path d="M7 3v10M2 8h10m0 9h10"/>',
  cherry:
    '<path d="M7 13c0-3 3-8 7-10m0 0c-1 4 0 7 2 11M14 3c2 4 4 5 8 4-1-3-4-5-8-4Z"/><circle cx="6.5" cy="16.5" r="4"/><circle cx="17" cy="17.5" r="4"/>',
  warn: '<path d="m10.3 4-8 14a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0ZM12 9v5m0 3v.2"/>',
  link: '<path d="m9 15 6-6m-5-2 3-3a5 5 0 0 1 7 7l-3 3m-3 3-3 3a5 5 0 0 1-7-7l3-3"/>',
  tag: '<path d="M3 3h9l9 9-9 9-9-9Z"/><circle cx="8" cy="8" r="1.2"/>',
  fetch: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
};
export const icon = (name, size = 16) =>
  '<svg aria-hidden="true" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  paths[name] +
  '</svg>';
export const logo =
  '<svg aria-hidden="true" width="34" height="34" viewBox="0 0 34 34" fill="none"><rect x="0" y="0" width="34" height="34" rx="10" fill="#5845DC"/><path d="M10.5 22.5V9m0 9C12 14 22 18 23 11m-12.5 6c1 4 10 0 12.5 6" stroke="white" stroke-width="2" stroke-linecap="round"/><circle cx="10.5" cy="24" r="3.3" fill="white"/><circle cx="23" cy="9.5" r="3.3" fill="white"/><circle cx="23" cy="24.5" r="3.3" fill="#BFB6FF"/></svg>';
