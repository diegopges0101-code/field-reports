// «Orbius Test Starlink»: la extensión del navegador (copia de Dishylink) que prueba
// la antena y el router Starlink. La app solo sabe si está instalada y le pide
// abrirse; no recibe ningún dato. Nada de aquí lanza errores: si la extensión
// falla o no está, la app sigue igual.

/** Nombre de la herramienta (el de la extensión en Chrome). */
export const TOOL_NAME = 'Orbius Test Starlink';
/** Identificador fijo de la extensión (clave pública en su manifest). */
export const EXT_ID = 'kbfeokcfpignnndkbbnbcpamcnbhbodm';
/** Su panel: se puede abrir en una pestaña desde la app. */
export const DASHBOARD_URL = `chrome-extension://${EXT_ID}/dashboard.html`;
const PROBE_URL = `chrome-extension://${EXT_ID}/icon/16.png`;

/** Enlace de la tienda de Chrome cuando la extensión esté publicada (vacío = aún no). */
export const STORE_URL = '';
/** La extensión ya construida, publicada junto a la app (instalación a mano). */
export const ZIP_URL = 'tools/orbius-test-starlink.zip';
/** Versión que lleva ese zip: se cambia a la vez que él. */
export const TOOL_VERSION = '1.4.0';

/** ¿La versión instalada es anterior a la publicada? Si no se sabe cuál es, no se molesta. */
export function isOutdated(installed, latest = TOOL_VERSION) {
  const parts = (v) => (/^\d+(\.\d+)*$/.test(String(v || '')) ? String(v).split('.').map(Number) : null);
  const a = parts(installed), b = parts(latest);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
  }
  return false;
}

/** ¿Navegador de ordenador? (un iPad que dice ser Mac cuenta como móvil) */
export function isDesktop(nav = globalThis.navigator) {
  try {
    if (!nav) return false;
    if (typeof nav.userAgentData?.mobile === 'boolean') return !nav.userAgentData.mobile;
    const ua = String(nav.userAgent || '');
    if (/Mobi|Android|iPhone|iPad/i.test(ua)) return false;
    if (/Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1) return false;
    return true;
  } catch { return false; }
}

/** Solo Chrome y Edge pueden instalar la extensión. */
export function browserKind(nav = globalThis.navigator) {
  try {
    const ua = String(nav?.userAgent || '');
    return /Chrome\/|Edg\//.test(ua) && !/OPR\//.test(ua) ? 'chromium' : 'other';
  } catch { return 'other'; }
}

/** Pasos para instalarla a mano desde el zip (Windows y Mac). */
export function installSteps() {
  return [
    'Unzip the downloaded file into a folder you will keep (for example Documents › Orbius Test Starlink). Don\'t delete that folder later.',
    'Open the extensions page: type chrome://extensions in Chrome, or edge://extensions in Edge, in the address bar.',
    'Turn on «Developer mode» (top right in Chrome, left side in Edge).',
    'Click «Load unpacked» and choose the folder from step 1.',
    'Come back to Field Reports. «Orbius Test Starlink» in the menu now opens the tests in a new tab.',
  ];
}

/** Pasos para pasar a la versión nueva sin perder nada (la extensión es la misma). */
export function updateSteps() {
  return [
    'Unzip the downloaded file into the same folder you used before, replacing the old files.',
    'Open the extensions page: type chrome://extensions in Chrome, or edge://extensions in Edge, in the address bar.',
    `Click the reload arrow on the ${TOOL_NAME} card.`,
    'Come back here and reload this page.',
  ];
}

export function createTools(win = globalThis.window, { openTimeoutMs = 3000 } = {}) {
  let heard = false;
  try {
    win.addEventListener('message', (e) => {
      try {
        if (e.source === win && e.data && e.data.type === 'fr-sl-hello' && e.data.v === 1) heard = true;
      } catch { /* nada */ }
    });
  } catch { /* nada */ }
  const available = () => {
    try { return heard || !!win.document?.documentElement?.dataset?.frSlTools; } catch { return false; }
  };
  /** Versión instalada, si la extensión la anunció al cargar la página; '' si no se sabe. */
  const version = () => {
    try { return String(win.document?.documentElement?.dataset?.frSlTools || ''); } catch { return ''; }
  };
  /** Pide abrir el panel. 'opened' si la ventana pierde el foco (se abrió la de la extensión). */
  const open = () => new Promise((resolve) => {
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      try { win.removeEventListener('blur', onBlur); win.removeEventListener('message', onMsg); } catch { /* nada */ }
      clearTimeout(timer);
      resolve(r);
    };
    const onBlur = () => finish('opened');
    // La extensión confirma que abrió su panel (más fiable que perder el foco)
    const onMsg = (e) => { try { if (e.source === win && e.data?.type === 'fr-sl-opened' && e.data.v === 1) finish('opened'); } catch { /* nada */ } };
    const timer = setTimeout(() => finish(win.document?.hidden ? 'opened' : 'no-response'), openTimeoutMs);
    try {
      win.addEventListener('blur', onBlur);
      win.addEventListener('message', onMsg);
      win.postMessage({ type: 'fr-sl-open', v: 1 }, win.location?.origin || '*');
    } catch { finish('no-response'); }
  });
  /** ¿Está instalada? (pregunta a la extensión en ese momento; no hace falta recargar la app) */
  const probe = async () => {
    try { const r = await win.fetch(PROBE_URL, { cache: 'no-store' }); return !!r?.ok; } catch { return false; }
  };
  /** Abre el panel en una pestaña nueva; si el navegador la bloquea, se lo pide a la extensión. */
  const launch = async () => {
    try {
      if (!(await probe())) return available() ? await open() : 'not-installed';
      let tab = null;
      try { tab = win.open(DASHBOARD_URL, '_blank'); } catch { tab = null; }
      if (tab) { try { tab.opener = null; } catch { /* nada */ } return 'opened'; }
      return await open();
    } catch { return 'no-response'; }
  };
  return { available, version, open, probe, launch };
}

/** La de la app, creada al cargar para no perder el anuncio de la extensión. */
let instance = null;
try { if (globalThis.window) instance = createTools(globalThis.window); } catch { instance = null; }
export const tools = {
  available: () => { try { return !!instance?.available(); } catch { return false; } },
  version: () => (instance ? instance.version() : ''),
  open: () => (instance ? instance.open() : Promise.resolve('no-response')),
  launch: () => (instance ? instance.launch() : Promise.resolve('no-response')),
  probe: () => (instance ? instance.probe() : Promise.resolve(false)),
};
