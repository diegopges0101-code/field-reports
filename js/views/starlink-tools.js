// Página «Starlink tools»: abrir la extensión de pruebas Starlink o, si aún no
// está en este ordenador, cómo instalarla. No toca informes ni el servidor.
import { h, toast } from '../ui.js';
import { icon } from '../svg.js';
import { tools, browserKind, installSteps, STORE_URL, ZIP_URL } from '../starlink-tools.js';

export const NO_OPEN_MSG = 'Starlink tools didn\'t open. Use the extension icon in the browser toolbar.';

/** Pide abrir el panel; si no se abre, lo dice. */
export async function openStarlinkTools() {
  try {
    if ((await tools.open()) !== 'opened') toast(NO_OPEN_MSG);
  } catch { toast(NO_OPEN_MSG); }
}

const code = (t) => h('code', { style: { userSelect: 'all', background: '#eef0f3', padding: '1px 5px', borderRadius: '4px' } }, t);

function stepsList() {
  return h('ol', { class: 'stack', style: { paddingLeft: '22px', margin: '8px 0 0' } },
    installSteps().map((s, i) => h('li', {}, i === 1
      ? ['Open the extensions page: type ', code('chrome://extensions'), ' in Chrome, or ', code('edge://extensions'), ' in Edge, in the address bar.']
      : s)));
}

function manualInstall() {
  return h('div', { class: 'stack' },
    h('a', { class: 'btn primary', href: ZIP_URL, download: 'starlink-tools.zip' }, icon('download'), 'Download extension (.zip)'),
    stepsList(),
    h('p', { class: 'muted small' }, 'Updates installed this way are manual: download the new .zip and repeat the steps with it.'));
}

export function starlinkToolsView(page) {
  const intro = h('p', {}, 'Test the Starlink dish and router from this laptop: speed, latency, outages, obstructions, alignment, alerts and the router\'s devices. Connect the laptop to the Starlink Wi‑Fi first. Save what you need as screenshots and add them to the report.');
  let body;
  if (tools.available()) {
    body = h('div', { class: 'stack' },
      h('button', { type: 'button', class: 'btn primary', onclick: openStarlinkTools }, icon('chart'), 'Open Starlink tools'),
      h('p', { class: 'muted small' }, 'You can also open it with the extension icon in the browser toolbar.'));
  } else if (browserKind() !== 'chromium') {
    body = h('div', { class: 'warn' }, 'Open Field Reports in Google Chrome or Microsoft Edge to install Starlink tools.');
  } else if (STORE_URL) {
    body = h('div', { class: 'stack' },
      h('a', { class: 'btn primary', href: STORE_URL, target: '_blank', rel: 'noopener' }, icon('install'), 'Install from Chrome Web Store'),
      h('p', { class: 'muted small' }, 'Click «Add to Chrome», then come back here and reload the page.'),
      h('details', {}, h('summary', {}, 'Other ways to install'), manualInstall()));
  } else {
    body = h('div', { class: 'stack' }, h('h3', {}, 'Install on this computer'), manualInstall());
  }
  page.replaceChildren(h('div', { class: 'card stack' }, h('h2', {}, 'Starlink tools'), intro, body,
    h('p', { class: 'muted small' }, 'Starlink tools is based on Dishylink (MIT licence). It works only on a computer, with Chrome or Edge.')));
}
