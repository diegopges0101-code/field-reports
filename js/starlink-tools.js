// «Starlink tools»: la extensión del navegador (copia de Dishylink) que prueba
// la antena y el router Starlink. La app solo sabe si está instalada y le pide
// abrirse; no recibe ningún dato. Nada de aquí lanza errores: si la extensión
// falla o no está, la app sigue igual.

/** Enlace de la tienda de Chrome cuando la extensión esté publicada (vacío = aún no). */
export const STORE_URL = '';
/** La extensión ya construida, publicada junto a la app (instalación a mano). */
export const ZIP_URL = 'tools/starlink-tools.zip';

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
    'Unzip the downloaded file into a folder you will keep (for example Documents › Starlink tools). Don\'t delete that folder later.',
    'Open the extensions page: type chrome://extensions in Chrome, or edge://extensions in Edge, in the address bar.',
    'Turn on «Developer mode» (top right in Chrome, left side in Edge).',
    'Click «Load unpacked» and choose the folder from step 1.',
    'Come back to Field Reports and reload the page. «Starlink tools» in the menu now opens the tests.',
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
  return { available, open };
}

/** La de la app, creada al cargar para no perder el anuncio de la extensión. */
let instance = null;
try { if (globalThis.window) instance = createTools(globalThis.window); } catch { instance = null; }
export const tools = {
  available: () => { try { return !!instance?.available(); } catch { return false; } },
  open: () => (instance ? instance.open() : Promise.resolve('no-response')),
};
