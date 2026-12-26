/** Styles shared by the site analytics panels (component styles are scoped, so each panel lists this). */
export const GA_STYLES = `
  :host { display: grid; gap: 14px; min-width: 0; }
  h3, h4, p { margin: 0; }
  h3 { font-size: 14px; font-weight: 600; color: var(--text-primary); }
  h4 { font-size: 12px; font-weight: 600; color: var(--text-muted); }
  .panel {
    display: grid; gap: 10px; align-content: start; min-width: 0; padding: 14px 16px;
    background: var(--surface-primary); border: 1px solid var(--border-default); border-radius: var(--r-xl);
  }
  .head, .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .head { justify-content: space-between; }
  .meta { font-size: 12px; color: var(--text-muted); }
  .text { font-size: 13px; color: var(--text-secondary); overflow-wrap: anywhere; }
  .alert { font-size: 13px; color: var(--danger-text); }
  .warn { color: var(--warning-text); }
  .scroll { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
  th, td { padding: 6px 10px; text-align: right; white-space: nowrap; color: var(--text-secondary); border-bottom: 1px solid var(--border-default); }
  th { font-size: 12px; font-weight: 600; color: var(--text-muted); }
  th:first-child, td:first-child { padding-left: 0; text-align: left; color: var(--text-primary); }
  tr:last-child td { border-bottom: 0; }
  .link { padding: 0; border: 0; background: none; font-size: 13px; text-align: left; color: var(--text-link); overflow-wrap: anywhere; }
  .link:hover { text-decoration: underline; }
  .link:focus-visible, summary:focus-visible { outline: 2px solid var(--border-focus); outline-offset: 2px; }
  .badge { text-transform: none; letter-spacing: 0; white-space: nowrap; }
  textarea.input { height: auto; padding: 8px 12px; font: inherit; font-size: 13px; resize: vertical; }
`;
