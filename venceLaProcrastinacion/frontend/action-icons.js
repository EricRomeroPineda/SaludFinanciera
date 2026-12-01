import { css, html, svg } from 'lit'

const paths = {
  edit: svg`<path d="m15 4 5 5M4 20l5-1L20 8a3.5 3.5 0 0 0-5-5L4 14z" />`,
  trash: svg`<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />`,
  play: svg`<path d="m8 4 13 8-13 8z" />`,
  pause: svg`<path d="M7 4h3v16H7zm7 0h3v16h-3z" />`,
  stop: svg`<path d="M5 5h14v14H5z" />`,
  save: svg`<path d="M4 3h13l4 4v14H3V3zm3 0v6h9V3M7 21v-8h10v8" />`,
  check: svg`<path d="m4 12 5 5L20 6" />`,
  x: svg`<path d="m6 6 12 12M6 18 18 6" />`,
  plus: svg`<path d="M12 4v16M4 12h16" />`,
  retry: svg`<path d="M20 5v6h-6M20 11a8 8 0 1 0-2 7" />`,
  calendar: svg`<path d="M4 5h16v16H4zM8 3v4m8-4v4M4 11h16" />`,
  left: svg`<path d="m10 5-7 7 7 7M3 12h18" />`,
  right: svg`<path d="m14 5 7 7-7 7M3 12h18" />`,
  up: svg`<path d="m5 10 7-7 7 7M12 3v18" />`,
  down: svg`<path d="m5 14 7 7 7-7M12 3v18" />`,
  help: svg`<circle cx="12" cy="12" r="9" /><path d="M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 3m0 3h.01" />`,
}

export function actionIcon(name) {
  return html`<svg class="action-icon" data-icon=${name} viewBox="0 0 24 24"
    aria-hidden="true" focusable="false" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`
}

export const actionIconStyles = css`
  .action-icon { display: inline-block; width: 20px; height: 20px; margin-inline-end: 6px; vertical-align: middle; flex-shrink: 0; }
  button svg, button svg * { pointer-events: none; }
  button.action-edit { color: var(--momentum-edit, light-dark(#705200, #ffe082)); }
  button.action-delete { color: var(--momentum-delete, light-dark(#982f2b, #ffc9c4)); }
`
