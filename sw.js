// Service worker: la app se abre desde la memoria del móvil al instante (y sin cobertura).
// Los archivos de la app (FILES) salen SOLO de la caché de su versión, que se llena entera al instalarse: una versión
// nunca mezcla archivos de otra.
// v2.21: cada archivo lleva la huella (SHA-1) de su contenido. Al llegar una versión nueva solo se descargan los
// archivos que han cambiado (los demás se copian de la caché anterior) y cada descarga se comprueba contra su huella:
// si GitHub aún sirviera un archivo viejo, se pide otra vez y, si sigue sin cuadrar, la versión nueva espera y la
// app sigue con la anterior, entera. FILES lo genera tools/stamp-sw.mjs: no se edita a mano.
// @files-start
const VERSION = 'v2.36.0';
const FILES = {"./": "dc1be21c055f", "css/app.css": "d7e97974f77a", "icons/apple-touch-icon.png": "b0eb8b05615f", "icons/favicon-64.png": "a729c3239528", "icons/icon-192.png": "2483c6109e58", "icons/icon-512.png": "1f0c6beb5248", "icons/icon-maskable-512.png": "b49a2dbe6011", "index.html": "dc1be21c055f", "js/ai.js": "f67bfd646705", "js/annot-editor.js": "4b90d33c600c", "js/annot-geom.js": "9c2f8e1fd16e", "js/annot.js": "42a699a2bbe9", "js/api.js": "aafde8ae6b66", "js/app.js": "87fd7821f05d", "js/assign-text.js": "c9c058a43bf5", "js/assignment.js": "48b6d79a5ff1", "js/chat-model.js": "093ce4afd024", "js/chat-outbox.js": "207771aea73a", "js/config.js": "", "js/db.js": "8638bd8310e7", "js/elements.js": "945ab34aa076", "js/english.js": "3c99e33a21e0", "js/fields.js": "c7dd288581ef", "js/geo.js": "2f9603f8c751", "js/i18n-dict.js": "8c8855bddf38", "js/i18n.js": "cc5a1a73527f", "js/icons.js": "3a4db2cb5ce3", "js/live-ops.js": "12aaae8f2ae2", "js/live-proto.js": "5a96b47e4e3a", "js/live-report.js": "001177147741", "js/live-rules.js": "3a0ae5e54a81", "js/live-session.js": "5c23e991cd01", "js/live-ui.js": "6abd0ea40b4f", "js/live.js": "eadb84cc21cd", "js/mailer.js": "004024e5b356", "js/marks.js": "860297d2a6a6", "js/merge.js": "afd49025331d", "js/mime.js": "9ce468ee0bf2", "js/multi.js": "7af6fd59ea9a", "js/pdf.js": "1971d8f898ec", "js/pdf-flow.js": "18c196dc2d1b", "js/perms.js": "3706e645112f", "js/person-filter.js": "7813bf92cefa", "js/photo-net.js": "a143b166e590", "js/review-notify.js": "133bb0c95a6e", "js/photo-select.js": "19521e379f19", "js/photo-client.js": "5e808cf58d7e", "js/photo-gate.js": "371f65e24a46", "js/photo-sections.js": "1d93f65f3024", "js/photo-wait.js": "6f0b4a626bc0", "js/photos.js": "6b451c466c2f", "js/pool.js": "4c4548a295a7", "js/richtext.js": "866004d9c075", "js/serial.js": "df2287745bcf", "js/sig-codec.js": "222c92f35013", "js/signature.js": "81e643e92e4e", "js/stickers.js": "9bbcca2c4840", "js/store.js": "d68eebbbcf27", "js/svg.js": "a9077155393d", "js/starlink-tools.js": "918b540a521d", "js/sw.js": "b461c2245dee", "js/systems.js": "8f36aa54fd39", "js/tasks.js": "245b9fb6f2c0", "js/teams.js": "e7134a655133", "js/templates.js": "189780b3adb5", "js/ui.js": "8a2892bb2e9f", "js/units.js": "ec64b5d788f5", "js/usage.js": "0d1bef3989ca", "js/version.js": "631296b48a55", "js/views/admin.js": "cfd3abd9bae0", "js/views/chat.js": "af7912162f7d", "js/views/editor.js": "d10b06f363fc", "js/views/list.js": "de7d859d34ae", "js/views/outputs.js": "8a4f1b356125", "js/views/starlink-tools.js": "7bf6e8772582", "js/views/stats.js": "ba8618b00aee", "js/views/teams.js": "5a9c68c8bf77", "js/worklog.js": "8e7fe851bfbd", "manifest.webmanifest": "ab471071cace", "vendor/pdf-lib.min.js": "0fe9d5550429"};
// @files-end
const CACHE = 'field-reports-' + VERSION;
const MANIFEST = '__files__'; // la lista con huellas de esta versión, guardada en su caché
const UNVERIFIED = new Set(['js/config.js']); // la configuración de cada instalación: se descarga siempre, sin huella

async function sha(buf) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', buf));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
}
async function fetchChecked(file, hash) {
  // 1.º normal (sin la caché HTTP del navegador); 2.º con ?v= por si un servidor intermedio guarda la copia anterior
  for (const url of [file, `${file}${file.includes('?') ? '&' : '?'}v=${hash || Date.now()}`]) {
    const res = await fetch(new Request(url, { cache: 'reload' })).catch(() => null);
    if (!res || !res.ok) continue;
    const buf = await res.arrayBuffer();
    if (hash && UNVERIFIED.has(file) === false && (await sha(buf)) !== hash) continue;
    return new Response(buf, { status: 200, headers: { 'content-type': res.headers.get('content-type') || 'application/octet-stream' } });
  }
  throw new Error(`No se pudo descargar bien ${file}`);
}
/** Hasta n tareas a la vez (no saturar una conexión mala). */
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
    // lo que ya tenemos de versiones anteriores, con su huella
    const olds = [];
    for (const k of await caches.keys()) {
      if (k === CACHE || !k.startsWith('field-reports-')) continue;
      const c = await caches.open(k);
      const m = await c.match(MANIFEST);
      if (m) olds.push({ c, files: await m.json().catch(() => ({})) });
    }
    await pool(Object.entries(FILES), 4, async ([file, hash]) => {
      if (hash && !UNVERIFIED.has(file)) {
        for (const o of olds) {
          if (o.files[file] !== hash) continue;
          const hit = await o.c.match(file);
          if (hit) { await cache.put(file, hit); return; }
        }
      }
      await cache.put(file, await fetchChecked(file, hash));
    });
    await cache.put(MANIFEST, new Response(JSON.stringify(FILES), { headers: { 'content-type': 'application/json' } }));
    } catch (err) {
      await caches.delete(CACHE); // a medias no sirve: se vuelve a intentar entera en la próxima comprobación
      throw err;
    }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Rutas de FILES (sin ?búsqueda), para reconocerlas en cada petición
const PRECACHED = new Set(Object.keys(FILES).map((f) => new URL(f, self.location).pathname));
const offline = () => new Response('Sin conexión', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // la API de Google va siempre por red
  const nav = e.request.mode === 'navigate'; // solo una navegación puede recibir index.html como respaldo
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (PRECACHED.has(url.pathname)) {
      // Archivo de la app: de la caché de esta versión, sin revalidarlo ni reescribirlo. Si faltara, de la red, sin guardarlo.
      if (hit) return hit;
      const res = await fetch(e.request).catch(() => null);
      return res || (nav && (await cache.match('index.html'))) || offline();
    }
    // Lo demás del mismo origen: copia local al instante + actualización en segundo plano
    const net = fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || (nav && (await cache.match('index.html'))) || offline();
  }));
});
