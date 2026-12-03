// v2.19: adjuntos de las instrucciones de un trabajo asignado y aviso por correo a quien se le asigna.
// Lo usan «Asignar trabajo» (lista) y «Cambiar asignación» (editor): una sola implementación.
import { h, toast, downloadBlob } from './ui.js';
import { icon } from './svg.js';
import { api } from './api.js';
import { kv } from './db.js';
import { state } from './store.js';
import { bytesToB64 } from './mime.js';
import { sendMail } from './mailer.js';
import { assignEmail } from './assign-text.js';
import { docTitle, MODALITIES, OPT } from './templates.js';
import { versionGte } from './elements.js';

/** Adjuntos y aviso por correo necesitan Code.gs 2.9.0. */
export const assignFilesOn = () => versionGte(state.serverVersion, '2.9.0');

// Mismos límites que el servidor (Code.gs: ATTACH_*). El total se limita para que quepa en un correo (25 MB).
export const ATTACH = { n: 5, max: 10 * 1024 * 1024, total: 20 * 1024 * 1024, types: ['application/pdf', 'image/jpeg', 'image/png'] };
const MB = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
const mimeOf = (f) => f.type || ({ pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }[String(f.name).split('.').pop().toLowerCase()] || '');

/**
 * Selector de archivos. existing: adjuntos ya guardados [{ id, name, size }].
 * Devuelve { el, added() → [{ name, mime, blob }], removed() → [ids], names() → nombres que quedarán }.
 */
export function filesBox(existing = []) {
  const keep = [...existing];
  const added = [];
  const removed = [];
  const list = h('div', { class: 'att-list' });
  const input = h('input', { type: 'file', accept: ATTACH.types.join(','), multiple: true, hidden: true, onchange: () => { take([...input.files]); input.value = ''; } });
  function take(files) {
    for (const f of files) {
      const mime = mimeOf(f);
      if (!ATTACH.types.includes(mime)) { toast(`Solo PDF o fotos (JPG, PNG): ${f.name}`); continue; }
      if (!f.size) { toast(`Archivo vacío: ${f.name}`); continue; }
      if (f.size > ATTACH.max) { toast(`Cada archivo puede tener como máximo 10 MB: ${f.name}`); continue; }
      if (keep.length + added.length >= ATTACH.n) { toast(`Máximo ${ATTACH.n} archivos por trabajo`); break; }
      if ([...keep, ...added].reduce((s, x) => s + (x.size || x.blob?.size || 0), 0) + f.size > ATTACH.total) { toast('Entre todos los archivos, como máximo 20 MB'); break; }
      added.push({ name: f.name, mime, blob: f, size: f.size });
    }
    draw();
  }
  const row = (f, drop) => h('div', { class: 'att' }, icon('file', { size: 16 }), h('span', { class: 'att-name', 'data-nt': '' }, f.name),
    h('span', { class: 'muted small att-size', 'data-nt': '' }, MB(f.size || f.blob?.size || 0)),
    h('button', { type: 'button', class: 'icon-btn', title: 'Quitar', 'aria-label': 'Quitar', onclick: drop }, icon('x', { size: 16 })));
  function draw() {
    list.replaceChildren(
      ...keep.map((f, i) => row(f, () => { removed.push(f.id); keep.splice(i, 1); draw(); })),
      ...added.map((f, i) => row(f, () => { added.splice(i, 1); draw(); })));
  }
  draw();
  const el = h('div', { class: 'att-box' }, list, input,
    h('button', { type: 'button', class: 'btn small', onclick: () => input.click() }, icon('file', { size: 16 }), 'Adjuntar PDF o foto'),
    h('div', { class: 'muted small' }, `PDF, JPG o PNG · hasta ${ATTACH.n} archivos de 10 MB (20 MB en total).`));
  return { el, added: () => added, removed: () => removed, names: () => [...keep, ...added].map((f) => f.name) };
}

/** Para mandarlos al servidor (assignJob / updateAssignment). */
export const filesPayload = (files) => Promise.all(files.map(async (f) => ({ name: f.name, mime: f.mime, base64: bytesToB64(new Uint8Array(await f.blob.arrayBuffer())) })));

/** Un adjunto guardado como Blob: del almacén local si ya se bajó (sirve sin conexión) o del servidor. */
export async function fileBlob(reportId, f) {
  const key = `att:${f.id}`;
  const have = await kv.get(key).catch(() => null);
  if (have instanceof Blob) return have;
  if (!navigator.onLine) throw new Error('Sin conexión: este archivo aún no está en este dispositivo');
  const res = await api('getFile', { reportId, fileId: f.id }, { timeout: 120000 });
  const bin = atob(res.base64); const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const blob = new Blob([u8], { type: res.mime || f.mime || 'application/octet-stream' });
  kv.set(key, blob).catch(() => {});
  return blob;
}

/** Lista de adjuntos del banner del editor, con descarga. */
export function filesList(r) {
  const files = r.data?.assignment?.files || [];
  if (!files.length) return null;
  return h('div', { class: 'att-list mt' }, files.map((f) => h('button', { type: 'button', class: 'att att-dl', onclick: async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { downloadBlob(await fileBlob(r.id, f), f.name); } catch (ex) { toast(ex.message); } finally { b.disabled = false; }
  } }, icon('download', { size: 16 }), h('span', { class: 'att-name', 'data-nt': '' }, f.name), h('span', { class: 'muted small att-size', 'data-nt': '' }, MB(f.size || 0)))));
}

/** Casilla «Avisar por email» (marcada por defecto). */
export function notifyBox(checked = true) {
  const input = h('input', { type: 'checkbox', checked });
  return { el: h('label', { class: 'checkbox' }, input, 'Avisar por email (en inglés, con los archivos adjuntos)'), get on() { return input.checked; } };
}

const clientOf = (d) => (d.client === '__other' ? d.client_other : OPT.clients.find((c) => c.v === d.client)?.v || d.client || '');

/**
 * Manda el aviso a las personas asignadas (desde la cuenta de quien asigna si está el servicio de correo personal).
 * report: el informe que devuelve el servidor; assignees: [{ name, email }]; files: [{ name, mime, blob }].
 * Devuelve el texto para el aviso en pantalla. Nunca dice «enviado» si no lo confirmó Gmail o el servidor.
 */
export async function notifyAssignees({ report, assignees, files }) {
  const to = assignees.filter((p) => /\S+@\S+\.\S+/.test(p.email));
  const noMail = assignees.filter((p) => !to.includes(p)).map((p) => p.name);
  if (!to.length) return `No se ha enviado el aviso: ${noMail.join(', ')} no tiene correo en la app.`;
  const d = report.data || {};
  const a = d.assignment || {};
  const link = `${location.origin}${location.pathname}#/r/${encodeURIComponent(report.id)}`;
  const { subject, body } = assignEmail({
    title: docTitle(report.type, d), modality: report.type === 'installation' ? MODALITIES[d.modality] : '',
    client: clientOf(d), site: d.site_name, date: d.date, due: a.due, caseNo: d.ns_case, number: report.number,
    assignees: assignees.map((p) => p.name), by: state.user?.name, instructions: a.instructions,
    files: files.map((f) => f.name), link,
  });
  const who = to.map((p) => p.name).join(', ');
  // con la cuenta de la empresa no se pregunta (la casilla ya era la confirmación); desde Gmail hace falta un clic
  const res = await sendMail({ reportId: report.id, to: to.map((p) => p.email).join(', '), subject, body, files, channel: 'assign', confirm: [`Aviso del trabajo para ${who}.`], ask: false });
  if (!res) return 'No se ha enviado el aviso.';
  // frases enteras (no trozos) para que se traduzcan bien en la interfaz en inglés o portugués
  const miss = noMail.join(', ');
  if (res.via === 'gmail') return miss ? `Aviso enviado a ${who} desde tu Gmail (${res.from}). Sin correo en la app: ${miss}.` : `Aviso enviado a ${who} desde tu Gmail (${res.from}).`;
  return miss ? `Aviso enviado a ${who} desde la cuenta de la empresa. Sin correo en la app: ${miss}.` : `Aviso enviado a ${who} desde la cuenta de la empresa.`;
}

