// Imágenes directas entre el móvil y Drive (v2.24.1 F2). El servidor (Supabase) da un vale firmado y la imagen va y
// viene del puente de Apps Script sin pasar por Supabase (su plan gratuito tiene poco tráfico). Si el servidor no
// conoce los vales (vuelta atrás a Apps Script), se usa la forma de siempre: upload/replace devuelven null y la
// descarga usa getPhotos.
import { runPool } from './pool.js';

class NetError extends Error { constructor(msg, code) { super(msg); this.code = code; } }
const oldServer = (e) => /^Acción desconocida/.test(String(e && e.message));

/** POST en texto plano (sin «preflight»), siguiendo la redirección de Apps Script. */
export function makePost(ApiError = NetError, { timeout = 120000 } = {}) {
  return async (url, body) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: ctrl.signal, redirect: 'follow' });
    } catch (e) {
      throw new ApiError(e && e.name === 'AbortError' ? 'El servidor de fotos tarda demasiado' : 'No se puede conectar con el servidor de fotos', 'offline');
    } finally { clearTimeout(t); }
    try { return await res.json(); } catch { throw new ApiError('Respuesta no válida del servidor de fotos', 'bad_response'); }
  };
}

/**
 * api(action, params): la de la app (con el token). post(url, body): makePost() salvo en las pruebas.
 * @returns {{ upload(p): Promise<{fileId, receipt}|null>, replace(p): Promise<{fileId, receipt}|null>, download(photos, opts?): Promise<Record<string,string>> }}
 */
export function photoNet({ api, post, ApiError = NetError, action = 'photoTicket' }) { // v2.27: action 'chatPhotoTicket' para el chat
  async function bridge(url, body) {
    let r;
    try { r = await post(url, body); }
    catch (e) { throw e && e.code ? e : new ApiError('No se puede conectar con el servidor de fotos', 'offline'); }
    if (!r || !r.ok) throw new ApiError((r && r.error) || 'Error del servidor de fotos', r && r.code);
    return r.data;
  }
  async function send(op, p, req) {
    let t;
    try { t = await api(action, req); } catch (e) { if (oldServer(e)) return null; throw e; }
    const d = await bridge(t.url, { op, ticket: t.ticket, base64: p.dataUrl.split(',')[1] });
    return { fileId: d.id, receipt: d.receipt };
  }
  /** Imágenes completas: { idFoto: dataUrl }. onGot(id, dataUrl) según llegan (para guardarlas aunque luego falle otra). */
  async function download(photos, { onGot } = {}) {
    const out = {};
    const got = (id, url) => { out[id] = url; onGot?.(id, url); };
    const ids = photos.map((p) => p.id);
    let i = 0;
    for (; i < ids.length; i += 30) {
      const chunk = ids.slice(i, i + 30);
      let t;
      try { t = await api(action, { op: 'get', ids: chunk }); } catch (e) { if (oldServer(e)) break; throw e; }
      if (!t.ticket) continue;
      const byFile = {};
      for (const [pid, x] of Object.entries(t.files || {})) (byFile[x.f] ||= []).push({ pid, m: x.m || 'image/jpeg' });
      const fids = Object.keys(byFile), groups = [];
      for (let j = 0; j < fids.length; j += 3) groups.push(fids.slice(j, j + 3));
      const errs = await runPool(groups, 2, async (g) => {
        const d = await bridge(t.url, { op: 'photoGetT', ticket: t.ticket, ids: g });
        for (const f of g) if (d && d[f]) for (const x of byFile[f]) got(x.pid, `data:${x.m};base64,${d[f]}`);
      });
      if (errs.length) throw errs[0];
    }
    // servidor antiguo: getPhotos de 3 en 3 con lo que falte (solo fotos de informes)
    if (action === 'photoTicket') for (let j = i; j < ids.length; j += 3) {
      const res = await api('getPhotos', { ids: ids.slice(j, j + 3) });
      for (const [id, url] of Object.entries(res || {})) if (url) got(id, url);
    }
    return out;
  }
  return {
    upload: (p, req) => send('photoPutT', p, req || { op: 'put', reportId: p.reportId, id: p.id }),
    replace: (p) => send('photoReplaceT', p, { op: 'replace', id: p.id }),
    download,
  };
}
