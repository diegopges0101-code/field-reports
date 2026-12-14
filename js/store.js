// Estado de la app + sincronización con el servidor (funciona sin cobertura)
import { versionGte, PHOTO_LINKS_SERVER } from './elements.js';
import { api, ApiError, getToken } from './api.js';
import { idb, kv } from './db.js';
import { TEMPLATES, initialData } from './templates.js';
import { uid, makeThumb, blobToDataUrl } from './ui.js';
import { runPool } from './pool.js';
import { photoNet, makePost } from './photo-net.js';
import { lang } from './i18n.js';
import { withClientPick } from './photo-client.js';
import { mergeReport } from './merge.js';
import { diffOps, applyOp } from './live-ops.js';
import { prepareMerge, savedMerge } from './live-rules.js';

export const state = { user: null, people: [], teams: [], catalog: [], config: {}, logo: '', syncing: false, lastError: '' };
const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

// v2.26 (F4) trabajo en directo. La sesión del informe abierto rellena estos ganchos: antes de subir un informe manda
// lo que tenga pendiente por el canal; hints/keep quitan los falsos choques del directo al fusionar.
export const liveHooks = { beforeSave: async () => {}, hints: () => null, keep: () => [] };
// Una sola escritura a la vez por informe (lo que llega por el canal, lo que escribo, lo que sube sync…).
const locks = new Map();
export function withLock(id, fn) {
  const run = (locks.get(id) || Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  locks.set(id, tail);
  tail.then(() => { if (locks.get(id) === tail) locks.delete(id); });
  return run;
}
const root = (x) => ({ data: x?.data ?? {}, english: x?.english ?? {} });
/** v2.14: ¿el Code.gs guarda a qué equipo pertenece cada foto? (2.5.0 o posterior) */
export const photoLinksOnServer = () => versionGte(state.serverVersion, PHOTO_LINKS_SERVER);
// Lo que se sincroniza de una foto aparte de la imagen: si cambia mientras se sube, se vuelve a enviar
const photoMeta = (p) => JSON.stringify([p.caption ?? '', p.sort, p.category, p.annots || [], p.equipment_id || '', p.stage || '']);
// v2.24.1 F2: la imagen va y viene directamente de Drive con un vale del servidor (o como siempre, con un servidor antiguo)
const net = photoNet({ api, post: makePost(ApiError), ApiError });
const b64 = (dataUrl) => String(dataUrl || '').split(',')[1] || '';

// ---------------------------------------------------------------------
// Arranque: datos de la empresa, usuarios, catálogo (con copia local)
// ---------------------------------------------------------------------
// El servidor no reenvía el logo si el dispositivo ya tiene el mismo (logo: null): se conserva el guardado
const applyBoot = (b) => {
  if (b.logo == null) { b.logo = state.logo || ''; if (!b.logo) b.logoKey = ''; }
  Object.assign(state, { user: b.user, people: b.people, teams: b.teams || [], catalog: b.catalog, config: b.config, logo: b.logo, logoKey: b.logoKey || '', serverVersion: b.version || '',
    can: Array.isArray(b.can) ? b.can : null, grantable: Array.isArray(b.grantable) ? b.grantable : null, // v2.19: permisos que manda el servidor
    chatUnread: Number(b.chatUnread) || 0 }); // v2.27: mensajes del chat sin leer (servidor 2.15.0)
};
/** Clave del logo que ya tiene este dispositivo (para no volver a descargarlo). */
export async function logoKey() {
  if (state.logoKey && state.logo) return state.logoKey;
  const c = await kv.get('boot');
  if (c?.logo && c.logoKey) { state.logo = c.logo; state.logoKey = c.logoKey; return c.logoKey; }
  return '';
}

/** Guarda los datos que llegan junto con el login (así no hace falta otra petición). */
export async function applyBootData(b) { applyBoot(b); await kv.set('boot', b); bootFresh = Date.now(); }
let bootFresh = 0;

/** Arranque. Con copia guardada abre al instante y actualiza en segundo plano. */
export async function bootstrap({ cachedFirst = false } = {}) {
  const cached = await kv.get('boot');
  if (cachedFirst && cached && getToken()) {
    applyBoot(cached);
    if (Date.now() - bootFresh < 60000) return true; // recién recibido con el login
    api('bootstrap', { logoKey: cached.logoKey || '' }).then(async (b) => { applyBoot(b); await kv.set('boot', b); emit('boot-refreshed'); }).catch((e) => {
      if (e.code === 'auth' || e.code === 'must_change') return; // api.js ya avisa a la app
    });
    return true;
  }
  try {
    const b = await api('bootstrap', { logoKey: await logoKey() });
    applyBoot(b);
    await kv.set('boot', b);
    return true;
  } catch (e) {
    if (e.code === 'offline' && getToken() && cached) { applyBoot(cached); return true; }
    throw e;
  }
}

// ---------------------------------------------------------------------
// Informes
// ---------------------------------------------------------------------
export async function createReport(type, data) {
  const r = {
    id: uid(), type, number: '', status: 'draft', version: 0,
    data: { input_lang: lang(), ...withClientPick(type, data || initialData(TEMPLATES[type], state.user.id)) }, english: {}, // v2.33: client_pick
    created_by: state.user.id, dirty: true, isNew: true, updated_local: Date.now(),
  };
  await idb.put('reports', r);
  scheduleSync(100);
  return r;
}

/** Abre un informe. Si hay copia en el dispositivo se abre al instante y se comprueba el servidor en segundo plano. */
export async function loadReport(id, { cachedFirst = true } = {}) {
  const local = await idb.get('reports', id);
  if (local && cachedFirst) {
    if (navigator.onLine && !local.isNew) refreshReport(id).catch(() => {});
    return local;
  }
  if (!navigator.onLine) return local || null;
  try {
    return await refreshReport(id);
  } catch (e) {
    if (local) return local;
    throw e;
  }
}

/** Trae la versión del servidor y la fusiona con la local sin perder cambios. */
export async function refreshReport(id) {
  const server = await api('getReport', { id });
  return withLock(id, () => refreshLocal(id, server));
}
async function refreshLocal(id, server) {
  const local = await idb.get('reports', id);
  // v2.26: algo escrito que aún no ha llegado al móvil cuenta como cambio sin subir (se junta, no se pisa)
  if (local && !local.dirty && writing.get(id)) local.dirty = true;
  if (!local || (!local.dirty && Number(local.version) !== Number(server.version)) || !local.dirty && local.status !== server.status) {
    const r = { ...server, dirty: false, base: { data: server.data, english: server.english } };
    await idb.put('reports', r);
    if (local) emit('report-refreshed', { id });
    return r;
  }
  if (local.dirty && Number(server.version) !== Number(local.version)) {
    // v2.17: se guarda la versión del servidor para fusionarla con la mía
    local.conflict = { version: server.version, updated_by: server.updated_by, data: server.data, english: server.english, status: server.status };
    await idb.put('reports', local);
    if ((await mergeNow(id)).done) return idb.get('reports', id);
    emit('report-state', { id });
  }
  if (local.status !== server.status || local.number !== server.number) {
    Object.assign(local, { status: server.status, number: server.number || local.number, review_comment: server.review_comment, snapshot: server.snapshot });
    await idb.put('reports', local);
  }
  return local;
}

/**
 * v2.21: deja en el móvil los informes en los que estoy trabajando (asignados a mí, míos o en los que participo),
 * para abrirlos al instante y poder seguir sin cobertura. En segundo plano, de uno en uno, sin fotos y solo si
 * hay una versión más nueva que la del móvil. Con «ahorro de datos» o 2G no se hace.
 */
let prefetching = false;
export async function prefetchReports(rows, max = 8) {
  const c = navigator.connection;
  if (prefetching || !navigator.onLine || (c && (c.saveData || /2g/.test(c.effectiveType || '')))) return 0;
  const me = state.user?.id;
  prefetching = true;
  let n = 0;
  try {
    const want = [];
    for (const r of rows || []) {
      if (want.length >= max) break;
      if (r.isNew || ['issued', 'archived'].includes(r.status)) continue;
      const mine = r.created_by === me || (r.participants || []).includes(me) || (r.assigned_to || []).includes(me);
      if (!mine) continue;
      const local = await idb.get('reports', r.id);
      if (local && (local.dirty || Number(local.version) >= Number(r.version))) continue;
      want.push(r.id);
    }
    for (const id of want) {
      if (!navigator.onLine) break;
      try { await refreshReport(id); n++; } catch { /* lo intentará la próxima vez */ }
      await new Promise((ok) => setTimeout(ok, 300));
    }
  } finally { prefetching = false; }
  return n;
}

// lo que la pantalla ya ha escrito y aún espera su turno para guardarse en el móvil (cuenta como «sin subir»)
const writing = new Map();
export function saveLocal(r) {
  writing.set(r.id, (writing.get(r.id) || 0) + 1);
  return withLock(r.id, () => saveLocalNow(r)).finally(() => { const n = writing.get(r.id) - 1; if (n > 0) writing.set(r.id, n); else writing.delete(r.id); });
}
async function saveLocalNow(r) {
  // los campos que gestiona el servidor se toman siempre de la copia local más reciente
  const cur = await idb.get('reports', r.id);
  if (cur) {
    r.version = cur.version; r.number = cur.number || r.number; r.isNew = cur.isNew; r.status = cur.status || r.status;
    if (cur.conflict) r.conflict = cur.conflict; else delete r.conflict;
    r.base = cur.base; // lo último que sabemos que está en el servidor (para fusionar)
    // v2.17: se fusionó con cambios de otra persona y esta pantalla aún no lo sabe: se aplica lo nuevo encima de lo fusionado
    if (cur.merged && r.merged !== cur.merged) {
      const re = mergeReport(cur.preMerge, { data: r.data, english: r.english }, { data: cur.data, english: cur.english }, 'mine');
      Object.assign(r, { data: re.data, english: re.english, merged: cur.merged, preMerge: cur.preMerge });
    }
  }
  r.dirty = true;
  r.updated_local = Date.now();
  await idb.put('reports', { ...r });
  // v2.26: lo que he cambiado, hoja a hoja, para mandarlo por el canal en directo
  const ops = cur ? diffOps(root(cur), root(r)) : [];
  if (ops.length) emit('report-local-ops', { id: r.id, ops });
  emit('report-state', { id: r.id });
  scheduleSync(900);
}

/**
 * v2.17: fusiona mis cambios con los que otra persona guardó en el servidor.
 * Sin «prefer», solo se aplica si no chocan (si chocan, quedan anotados en conflict.clashes para preguntar).
 * Con prefer = 'mine' | 'theirs' se resuelven los choques así. Devuelve { done, clashes }.
 */
export function autoMerge(id, prefer) { return withLock(id, () => mergeNow(id, prefer)); }
async function mergeNow(id, prefer) {
  const cur = await idb.get('reports', id);
  if (!cur?.conflict?.data) return { done: false, clashes: [] };
  if (!cur.base && !prefer) { cur.conflict.clashes = [['*']]; await idb.put('reports', cur); emit('report-state', { id }); return { done: false, clashes: [['*']] }; }
  const theirs = { data: cur.conflict.data, english: cur.conflict.english || {} };
  // v2.26: sin los falsos choques del directo (lo que me llegó de otros, ecos de lo mío, lo ya decidido)
  const hints = liveHooks.hints(id);
  const p = hints ? prepareMerge(root(cur), theirs, hints) : { mine: root(cur), theirs };
  const res = mergeReport(cur.base, p.mine, p.theirs, prefer || 'mine');
  if (res.clashes.length && !prefer) {
    cur.conflict.clashes = res.clashes;
    await idb.put('reports', cur);
    emit('report-state', { id });
    return { done: false, clashes: res.clashes };
  }
  const stamp = Date.now();
  const by = cur.conflict.updated_by;
  Object.assign(cur, { preMerge: { data: cur.data, english: cur.english }, data: res.data, english: res.english, version: cur.conflict.version,
    status: cur.conflict.status || cur.status, base: theirs, merged: stamp, dirty: true, updated_local: stamp });
  delete cur.conflict;
  await idb.put('reports', cur);
  emit('report-merged', { id, by, clashes: res.clashes.length, prefer });
  emit('report-state', { id });
  scheduleSync(300);
  return { done: true, clashes: res.clashes };
}

export async function resolveConflict(r, keepMine) {
  if (keepMine) {
    const cur = (await idb.get('reports', r.id)) || r;
    cur.version = cur.conflict?.version ?? r.conflict?.version;
    delete cur.conflict; delete r.conflict;
    cur.data = r.data; cur.english = r.english; cur.dirty = true; cur.updated_local = Date.now();
    await idb.put('reports', cur);
    r.version = cur.version;
    scheduleSync(200);
    return r;
  }
  delete r.conflict;
  r.dirty = false;
  await idb.put('reports', r);
  return loadReport(r.id);
}

/**
 * v2.26: cambios de otra persona que llegan por el canal. No marca «por subir».
 * pick: los cambios, o una función que, con lo que hay ahora en el móvil ({ data, english }), dice cuáles aplicar
 * (se decide dentro del turno del informe, después de lo que yo haya escrito). Devuelve el informe o null si nada.
 */
export function applyRemote(id, pick, onDone) {
  return withLock(id, async () => {
    const cur = await idb.get('reports', id);
    if (!cur) return null;
    const before = root(cur);
    const ops = typeof pick === 'function' ? pick(before) : pick;
    if (!ops || !ops.length) return null;
    const next = ops.reduce(applyOp, before);
    cur.data = next.data; cur.english = next.english;
    await idb.put('reports', cur);
    // la pantalla aplica lo mismo a lo suyo dentro de este turno: lo que se está escribiendo no se pierde
    if (onDone) onDone(diffOps(before, next), cur);
    return cur;
  });
}

/** v2.26: tras elegir en un choque, el informe se vuelve a subir para que el servidor tenga lo elegido. */
export function touchReport(id) {
  return withLock(id, async () => {
    const cur = await idb.get('reports', id);
    if (!cur) return;
    cur.dirty = true; cur.updated_local = Date.now();
    await idb.put('reports', cur);
    emit('report-state', { id });
    scheduleSync(300);
  });
}

/**
 * v2.26: aviso «guardado» de otra persona { by, from, to, ops | big, status, seq }. Si mi versión es la anterior a su
 * guardado, se calcula lo que hay en el servidor y se junta sin descargar; si no cuadra, se descarga y se junta como
 * siempre. Devuelve 'ok' | 'clash' | 'refresh'.
 */
export async function applySaved(id, msg, onDone) {
  const kind = await withLock(id, async () => {
    const cur = await idb.get('reports', id);
    if (!cur || cur.isNew || cur.conflict) return cur ? 'refresh' : 'none';
    const out = savedMerge(cur, msg, { ...(liveHooks.hints(id) || {}), keep: liveHooks.keep(id, msg.by, msg.seq) });
    if (out.kind === 'clash') { cur.conflict = out.conflict; await idb.put('reports', cur); return 'clash'; }
    if (out.kind === 'ok') {
      const before = root(cur);
      Object.assign(cur, { data: out.data, english: out.english, base: out.base, version: out.version, status: out.status });
      await idb.put('reports', cur);
      if (onDone) onDone(diffOps(before, root(cur)), cur);
    }
    return out.kind;
  });
  if (kind === 'refresh' && navigator.onLine) await refreshReport(id).catch(() => {});
  if (kind !== 'none') emit('report-state', { id });
  return kind;
}

export async function localDrafts() {
  return (await idb.all('reports')).filter((r) => r.dirty);
}

// ---------------------------------------------------------------------
// Fotos (se guardan en el dispositivo y se suben cuando hay conexión)
// ---------------------------------------------------------------------
export async function listPhotos(reportId, { cachedFirst = false } = {}) {
  const localAll = () => idb.all('photos').then((all) => all.filter((p) => p.reportId === reportId));
  const visible = (arr) => arr.filter((p) => !p.deleted).sort((a, b) => a.sort - b.sort);
  const known = await kv.get(`ph-${reportId}`);
  if (cachedFirst && known) {
    if (navigator.onLine) refreshPhotos(reportId).catch(() => {});
    return visible(await localAll());
  }
  try { await refreshPhotos(reportId); } catch { /* sin conexión */ }
  return visible(await localAll());
}

/** Descarga la lista de fotos (sin imágenes) y la guarda en el dispositivo. v2.24.1 F2: las peticiones a la vez
 *  del mismo informe (un paso con varias cuadrículas de fotos) comparten una sola. */
const refreshing = new Map();
function refreshPhotos(reportId) {
  if (!refreshing.has(reportId)) refreshing.set(reportId, doRefreshPhotos(reportId).finally(() => refreshing.delete(reportId)));
  return refreshing.get(reportId);
}
/** Cambia unos campos de una foto sobre lo que tenga ahora el dispositivo (no pisa lo que otro guardó entretanto). */
async function patchPhoto(id, patch) {
  const cur = await idb.get('photos', id);
  if (cur) { Object.assign(cur, patch); await idb.put('photos', cur); }
}
async function doRefreshPhotos(reportId) {
  if (!navigator.onLine) return;
  const r = await idb.get('reports', reportId);
  if (!r || r.isNew) { await kv.set(`ph-${reportId}`, Date.now()); return; }
  const server = await api('listPhotos', { reportId });
  const local = (await idb.all('photos')).filter((p) => p.reportId === reportId);
  const map = new Map(local.map((p) => [p.id, p]));
  let changed = false;
  const thumbs = []; // v2.24.1 F2: miniaturas que hay que traer (fotos sin la imagen completa en este dispositivo)
  for (const s of server) {
    const l = map.get(s.id);
    // v2.14: equipo y etapa solo se leen si el servidor los envía (Code.gs 2.5.0); con uno antiguo se conserva lo del dispositivo
    const links = 'equipment_id' in s ? { equipment_id: s.equipment_id || '', stage: s.stage || '' } : {};
    const thumbV = s.thumb_v || ''; // versión de la miniatura en el servidor ('' = no tiene)
    if (s.thumb && !(l && l.dataUrl) && (!l || l.thumbDataV !== thumbV)) thumbs.push({ id: s.id, url: s.thumb, v: thumbV });
    if (!l) {
      if (!(await idb.get('photos', s.id))) await idb.put('photos', { id: s.id, reportId, category: s.category, caption: s.caption, sort: s.sort, annots: s.annots || [], ...links, uploaded: true, thumbV });
      changed = true;
    } else if (!l.pendingMeta && !l.deleted && (l.caption !== s.caption || l.sort !== s.sort || l.category !== s.category || JSON.stringify(l.annots || []) !== JSON.stringify(s.annots || [])
      || ('equipment_id' in s && ((l.equipment_id || '') !== links.equipment_id || (l.stage || '') !== links.stage)))) {
      await patchPhoto(s.id, { caption: s.caption, sort: s.sort, category: s.category, annots: s.annots || [], ...links, thumbV }); changed = true;
    } else if ((l.thumbV || '') !== thumbV) await patchPhoto(s.id, { thumbV });
  }
  if (thumbs.length) fetchThumbs(thumbs).then((n) => { if (n) emit('photos-refreshed', { reportId }); }).catch(() => {});
  // fotos borradas en otro dispositivo
  const ids = new Set(server.map((s) => s.id));
  for (const l of local) if (l.uploaded && !l.pendingMeta && !l.deleted && !ids.has(l.id)) { await idb.del('photos', l.id); changed = true; }
  await kv.set(`ph-${reportId}`, Date.now());
  if (changed) emit('photos-refreshed', { reportId });
}

/** v2.24.1 F2: trae las miniaturas (URL firmadas del servidor) de 3 en 3. Devuelve cuántas se guardaron. */
async function fetchThumbs(list) {
  let n = 0;
  await runPool(list, 3, async (t) => {
    const res = await fetch(t.url);
    if (!res.ok) return;
    const dataUrl = await blobToDataUrl(await res.blob());
    const cur = await idb.get('photos', t.id);
    if (!cur || cur.dataUrl) return;
    cur.thumbData = dataUrl; cur.thumbDataV = t.v;
    await idb.put('photos', cur); n++;
  });
  return n;
}

// Imágenes completas que se están bajando ahora (idFoto → promesa de la dataUrl, o undefined si no llegó):
// el aviso de carga de una foto espera a la descarga que ya está en marcha en vez de pedirla otra vez.
const inflight = new Map();
const saveFull = async (id, dataUrl) => {
  const cur = await idb.get('photos', id);
  if (cur && !cur.dataUrl) { cur.dataUrl = dataUrl; await idb.put('photos', cur); }
  return cur;
};

/** Asegura que cada foto tenga su imagen (descarga de Drive y guarda en el dispositivo). */
export async function ensurePhotoData(photos, onProgress) {
  const missing = photos.filter((p) => !p.dataUrl);
  if (!missing.length) return photos;
  let n = 0, err = null;
  const mine = missing.filter((p) => !inflight.has(p.id));
  const others = missing.filter((p) => inflight.has(p.id)).map((p) => inflight.get(p.id).then((u) => { if (u) { p.dataUrl = u; onProgress?.(++n, missing.length); } }));
  const done = {};
  for (const p of mine) inflight.set(p.id, new Promise((ok) => { done[p.id] = ok; }));
  const saves = [], noThumb = [];
  try {
    await net.download(mine, { onGot: (id, url) => {
      const p = mine.find((x) => x.id === id);
      if (!p) return;
      p.dataUrl = url;
      onProgress?.(++n, missing.length);
      done[id](url);
      saves.push(saveFull(id, url).then((cur) => { if (cur && cur.uploaded && !cur.thumbV) noThumb.push({ id, url }); }));
    } });
  } catch (e) { err = e; }
  finally { for (const p of mine) { done[p.id](p.dataUrl); inflight.delete(p.id); } }
  await Promise.allSettled([...saves, ...others]);
  // fotos sin miniatura en el servidor (subidas antes de F2 o con Apps Script): se hace aquí y se manda, de 2 en 2
  // y sin esperar; si falla (servidor antiguo, informe emitido) da igual: se ve la completa
  if (noThumb.length) runPool(noThumb, 2, async (x) => { await api('putThumb', { id: x.id, thumb: b64(await makeThumb(x.url)) }); }).catch(() => {});
  if (err) throw err;
  return photos;
}

/** v2.24.1 F2: la imagen completa de una foto (para el aviso «Cargando la foto en calidad completa…»). */
export async function fetchFullPhoto(p) {
  if (!p.dataUrl && inflight.has(p.id)) { const u = await inflight.get(p.id); if (u) p.dataUrl = u; }
  if (!p.dataUrl) await ensurePhotoData([p]);
  if (!p.dataUrl) throw new ApiError('No se pudo descargar la foto', 'missing');
  return p.dataUrl;
}

/** extra (v2.14): { equipment_id, stage } para las fotos de un equipo. */
export async function addPhoto(reportId, category, dataUrl, sort, extra = {}) {
  const p = { id: uid(), reportId, category, caption: '', sort, dataUrl, uploaded: false };
  if (extra.equipment_id) p.equipment_id = extra.equipment_id;
  if (extra.stage) p.stage = extra.stage;
  p.thumbData = await makeThumb(dataUrl).catch(() => ''); // v2.24.1 F2: va al servidor con la foto
  await idb.put('photos', p);
  emit('report-state', { id: reportId });
  emit('photos-changed', { reportId });
  scheduleSync(300);
  return p;
}

export async function updatePhoto(p, patch) {
  const cur = (await idb.get('photos', p.id)) || { ...p };
  Object.assign(cur, patch);
  if (patch.dataUrl) { cur.thumbData = await makeThumb(patch.dataUrl).catch(() => ''); delete cur.pendingFile; }
  if (cur.uploaded) { cur.pendingMeta = true; if (patch.dataUrl) cur.pendingImage = true; }
  await idb.put('photos', cur);
  emit('photos-changed', { reportId: cur.reportId });
  scheduleSync(600);
  return cur;
}

export async function deletePhoto(p) {
  const cur = (await idb.get('photos', p.id)) || { ...p };
  if (!cur.uploaded) { await idb.del('photos', p.id); emit('photos-changed', { reportId: cur.reportId }); return; }
  cur.deleted = true;
  await idb.put('photos', cur);
  emit('photos-changed', { reportId: cur.reportId });
  scheduleSync(300);
}

// ---------------------------------------------------------------------
// Sincronización
// ---------------------------------------------------------------------
let timer;
export function scheduleSync(ms = 1000) {
  clearTimeout(timer);
  timer = setTimeout(sync, ms);
}

export async function pendingCount() {
  const reps = (await idb.all('reports')).filter((r) => r.dirty && !r.conflict).length;
  const ph = (await idb.all('photos')).filter((p) => !p.uploaded || p.pendingMeta || p.deleted).length;
  return { reports: reps, photos: ph, total: reps + ph };
}

export async function sync() {
  if (state.syncing || !navigator.onLine || !getToken()) return;
  state.syncing = true;
  emit('sync', { state: 'running' });
  let failed = false;
  try {
    // 1. Informes
    for (const r of (await idb.all('reports')).filter((x) => x.dirty && !x.conflict)) {
      const stamp = r.updated_local;
      try {
        await liveHooks.beforeSave(r.id); // v2.26: lo escrito hasta ahora sale por el canal antes que el aviso «guardado»
        const res = await api('saveReport', { report: { id: r.id, type: r.type, data: r.data, english: r.english, version: r.version } });
        await withLock(r.id, async () => {
          const cur = await idb.get('reports', r.id);
          Object.assign(cur, { version: res.version, number: res.number, status: res.status, isNew: false, base: { data: r.data, english: r.english } });
          if (cur.updated_local === stamp) cur.dirty = false;
          await idb.put('reports', cur);
        });
        // v2.26: los demás calculan lo que hay ahora en el servidor con su base y estos cambios, sin descargarlo
        const ops = r.base ? diffOps(root(r.base), root(r)) : null;
        const big = !ops || Number(res.version) !== Number(r.version) + 1 || JSON.stringify(ops).length > 48 * 1024;
        emit('report-saved', { id: r.id, from: Number(r.version), to: Number(res.version), ...(big ? { big: true } : { ops }), status: res.status, isNew: !!r.isNew, statusChanged: res.status !== r.status });
        emit('report-state', { id: r.id });
      } catch (e) {
        if (e.code === 'conflict') {
          let s = null;
          try { s = await api('getReport', { id: r.id }); } catch { /* */ }
          const merged = await withLock(r.id, async () => {
            const cur = await idb.get('reports', r.id);
            cur.conflict = s ? { version: s.version, updated_by: s.updated_by, data: s.data, english: s.english, status: s.status } : { version: null };
            await idb.put('reports', cur);
            return s ? (await mergeNow(r.id)).done : false;
          });
          // v2.17: si los cambios no chocan, se juntan solos y se vuelven a subir
          if (!merged) emit('report-state', { id: r.id });
        } else { failed = true; state.lastError = e.message; if (e.code === 'offline') break; }
      }
    }
    // 2. Fotos (v2.24.1 F2: 3 a la vez; sin cobertura no se empiezan más y la cola queda como estaba)
    const reports = new Map((await idb.all('reports')).map((r) => [r.id, r]));
    const todo = (await idb.all('photos')).filter((p) => {
      const rep = reports.get(p.reportId);
      return !(rep && rep.isNew) && (p.deleted || !p.uploaded || p.pendingMeta); // sin informe en el servidor aún, espera
    });
    const errs = await runPool(todo, 3, syncPhoto);
    if (errs.length) { failed = true; state.lastError = errs[errs.length - 1].message; }
  } finally {
    state.syncing = false;
    const pend = await pendingCount();
    emit('sync', { state: failed ? 'error' : pend.total ? 'pending' : 'done', pending: pend });
    if (failed && navigator.onLine) scheduleSync(15000);
    else if (pend.total) scheduleSync(3000);
  }
}

/** Una foto pendiente: borrarla, subirla o mandar sus cambios. La imagen, directa a Drive con vale si el servidor lo
 *  admite; el archivo ya subido se recuerda (pendingFile) para no subirlo dos veces si falla el paso siguiente. */
async function syncPhoto(p) {
  if (p.deleted) {
    await api('deletePhoto', { id: p.id });
    await idb.del('photos', p.id);
    return;
  }
  const meta = { caption: p.caption, sort: p.sort, category: p.category, annots: p.annots || [], equipmentId: p.equipment_id || '', stage: p.stage || '' };
  const direct = async (send) => {
    if (p.pendingFile) return p.pendingFile;
    const f = await send(p);
    if (f) {
      const cur = await idb.get('photos', p.id);
      if (cur && cur.dataUrl === p.dataUrl) { cur.pendingFile = f; await idb.put('photos', cur); }
    }
    return f;
  };
  if (!p.uploaded) {
    const f = await direct(net.upload);
    const img = f ? { fileId: f.fileId, receipt: f.receipt, thumb: b64(p.thumbData) || undefined } : { base64: b64(p.dataUrl) };
    await api('uploadPhoto', { id: p.id, reportId: p.reportId, mime: 'image/jpeg', ...meta, ...img }, { timeout: 120000 });
    const cur = await idb.get('photos', p.id);
    if (cur) {
      cur.uploaded = true; delete cur.pendingFile;
      if (photoMeta(cur) !== photoMeta(p)) cur.pendingMeta = true;
      if (cur.dataUrl !== p.dataUrl) { cur.pendingMeta = true; cur.pendingImage = true; } // la cambiaron mientras subía
      await idb.put('photos', cur);
      emit('photo-synced', { reportId: cur.reportId, id: cur.id, uploaded: true, pendingMeta: !!cur.pendingMeta });
    }
  } else if (p.pendingMeta) {
    let img = {};
    if (p.pendingImage) {
      const f = await direct(net.replace);
      img = f ? { fileId: f.fileId, receipt: f.receipt, thumb: b64(p.thumbData) || undefined } : { base64: b64(p.dataUrl) };
    }
    await api('updatePhoto', { id: p.id, ...meta, ...img }, { timeout: 120000 });
    const cur = await idb.get('photos', p.id);
    if (cur && photoMeta(cur) === photoMeta(p) && (!p.pendingImage || cur.dataUrl === p.dataUrl)) {
      cur.pendingMeta = false; cur.pendingImage = false; delete cur.pendingFile;
      await idb.put('photos', cur);
      emit('photo-synced', { reportId: cur.reportId, id: cur.id, uploaded: true, pendingMeta: false });
    }
  }
}

window.addEventListener('online', () => scheduleSync(500));

/**
 * v2.16: borra un borrador en el servidor (si ya estaba subido) y en este dispositivo, con sus fotos.
 * El servidor decide si se puede (el administrador, o quien lo creó mientras es borrador).
 */
export async function removeReport(r) {
  if (!r.isNew) {
    if (!navigator.onLine) throw new ApiError('Sin conexión: para borrar un informe ya subido hace falta conexión', 'offline');
    await api('deleteReport', { id: r.id });
  }
  await idb.del('reports', r.id);
  for (const p of (await idb.all('photos')).filter((p) => p.reportId === r.id)) await idb.del('photos', p.id);
  emit('report-state', { id: r.id });
}
