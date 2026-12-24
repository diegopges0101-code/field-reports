// Página «Orbius Test Starlink»: abrir la extensión de pruebas Starlink o, si aún no
// está en este ordenador, cómo instalarla. No toca informes ni el servidor.
import { h, toast } from '../ui.js';
import { icon } from '../svg.js';
import { tools, browserKind, installSteps, updateSteps, isOutdated, STORE_URL, ZIP_URL, TOOL_NAME, TOOL_VERSION } from '../starlink-tools.js';

export const NO_OPEN_MSG = `${TOOL_NAME} didn't open. Use the extension icon in the browser toolbar.`;

/** Abre el panel en una pestaña nueva; si no está instalada, lleva a la página de instalación. */
export async function openStarlinkTools() {
  try {
    const r = await tools.launch();
    if (r === 'not-installed') { if (location.hash !== '#/starlink-tools') location.hash = '#/starlink-tools'; else toast(`${TOOL_NAME} is not installed in this browser yet.`); }
    else if (r !== 'opened') toast(NO_OPEN_MSG);
    // Se abre igual; al volver a la app, la página ya enseña cómo actualizarla
    else if (isOutdated(tools.version()) && location.hash !== '#/starlink-tools') location.hash = '#/starlink-tools';
  } catch { toast(NO_OPEN_MSG); }
}

const code = (t) => h('code', { style: { userSelect: 'all', background: '#eef0f3', padding: '1px 5px', borderRadius: '4px' } }, t);

function stepsList(steps = installSteps()) {
  return h('ol', { class: 'stack', style: { paddingLeft: '22px', margin: '8px 0 0' } },
    steps.map((s, i) => h('li', {}, i === 1
      ? ['Open the extensions page: type ', code('chrome://extensions'), ' in Chrome, or ', code('edge://extensions'), ' in Edge, in the address bar.']
      : s)));
}

function manualInstall() {
  return h('div', { class: 'stack' },
    h('a', { class: 'btn primary', href: ZIP_URL, download: 'orbius-test-starlink.zip' }, icon('download'), 'Download extension (.zip)'),
    stepsList(),
    h('p', { class: 'muted small' }, 'Updates installed this way are manual: download the new .zip and repeat the steps with it.'));
}

function updateNotice(installed) {
  return h('div', { class: 'warn stack', 'data-slot': 'starlink-update' },
    h('strong', {}, `Version ${TOOL_VERSION} is available. This computer has ${installed}.`),
    h('a', { class: 'btn primary', href: ZIP_URL, download: 'orbius-test-starlink.zip' }, icon('download'), `Download version ${TOOL_VERSION} (.zip)`),
    stepsList(updateSteps()));
}

export async function starlinkToolsView(page) {
  const intro = h('p', {}, 'Test the Starlink dish and router from this laptop: speed, latency, outages, obstructions, alignment, alerts and the router\'s devices. Connect the laptop to the Starlink Wi‑Fi first. Save what you need as screenshots and add them to the report.');
  const openBox = h('div', { class: 'stack' },
    h('button', { type: 'button', class: 'btn primary', onclick: openStarlinkTools }, icon('chart'), `Open ${TOOL_NAME}`),
    h('p', { class: 'muted small' }, 'It opens in a new tab. You can also open it with the extension icon in the browser toolbar.'));
  const card = h('div', { class: 'card stack' }, h('h2', {}, TOOL_NAME), intro);
  const foot = h('p', { class: 'muted small' }, `${TOOL_NAME} is based on Dishylink (MIT licence). It works only on a computer, with Chrome or Edge.`);
  page.replaceChildren(card);
  // ¿Instalada? Se pregunta a la extensión ahora mismo (no hace falta recargar tras instalarla)
  const installed = tools.available() || (await tools.probe().catch(() => false));
  let body;
  if (installed) {
    body = openBox;
    if (isOutdated(tools.version())) openBox.append(updateNotice(tools.version()));
  }
  else if (browserKind() !== 'chromium') body = h('div', { class: 'warn' }, `Open Field Reports in Google Chrome or Microsoft Edge to install ${TOOL_NAME}.`);
  else if (STORE_URL) {
    body = h('div', { class: 'stack' },
      h('a', { class: 'btn primary', href: STORE_URL, target: '_blank', rel: 'noopener' }, icon('install'), 'Install from Chrome Web Store'),
      h('p', { class: 'muted small' }, 'Click «Add to Chrome», then come back here.'),
      h('details', {}, h('summary', {}, 'Other ways to install'), manualInstall()));
  } else body = h('div', { class: 'stack' }, h('h3', {}, 'Install on this computer'), manualInstall());
  card.append(body, foot);
}
