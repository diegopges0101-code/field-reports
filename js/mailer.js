// Una sola forma de enviar correo desde la app (correo al cliente, NetSuite, aviso de asignación).
//  · v2.20: con el «servicio de correo personal» configurado (Empresa → Correo de cada usuario): desde la cuenta de
//    Google de quien usa la app. Es un Apps Script aparte (Mailer.gs) que se ejecuta con la cuenta de cada persona:
//    no hace falta Google Cloud. La app monta el correo (MIME, con los adjuntos), pide un vale de un solo uso al
//    servidor y lo manda al servicio en una pestaña nueva; el servicio envía o crea el borrador y se lo cuenta al
//    servidor; la app pregunta al servidor cómo ha ido. Nunca da por enviado algo que no ha confirmado el servicio.
//  · Sin él: desde la cuenta de Google de la empresa (Apps Script), como siempre.
import { api } from './api.js';
import { state } from './store.js';
import { h, modal, confirmBox } from './ui.js';
import { buildMime, bytesToB64 } from './mime.js';
import { versionGte } from './elements.js';

const MAILER_RE = /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/;
const mailerUrl = () => { const u = String(state.config?.mailer_url || '').trim(); return MAILER_RE.test(u) ? u : ''; };
/** ¿Salen los correos desde la cuenta de cada usuario? */
export const userMailOn = () => !!mailerUrl() && versionGte(state.serverVersion, '2.10.0');
/** Dirección con la que salen sus correos ('' si aún no ha conectado): su cuenta de Google o un alias «Enviar como» de ella. */
export const mailAccount = () => String(state.user?.mail_from || '');
export const isMailerUrl = (u) => MAILER_RE.test(String(u || '').trim());

/** Desde qué cuenta sale el correo, en frases enteras (cada una se traduce por separado en la interfaz). */
export function fromText() {
  if (!userMailOn()) return ['Sale desde la cuenta de Google de la empresa.'];
  const acc = mailAccount();
  if (!acc) return ['Sale desde tu cuenta de Google.'];
  const mine = String(state.user?.email || '').toLowerCase();
  return [`Sale desde tu Gmail (${acc}).`, mine && acc.toLowerCase() !== mine ? `Ojo: en la app eres ${state.user.email}.` : ''].filter(Boolean);
}

/*
 * v2.24.1: elegir con qué cuenta de Google se abre el servicio de correo (en este dispositivo).
 * Con varias cuentas abiertas, Google abre el servicio con la primera (u/0). Se puede pedir otra:
 *  · «d:dominio» → https://script.google.com/a/macros/<dominio>/s/<id>/exec (la cuenta de ese dominio de Google Workspace)
 *  · «u:N»       → https://script.google.com/macros/u/<N>/s/<id>/exec (la cuenta n.º N+1 del navegador)
 *  · ''          → la dirección tal cual está configurada (como hasta ahora)
 */
const LS = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } } };
const ACC_KEY = 'fr_mailer_acc', GACC_KEY = 'fr_mailer_gacc';
const CONSUMER = /^(gmail|googlemail)\.com$/i;
const domainOf = (e) => (String(e || '').toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})$/) || [])[1] || '';
/** Dominios de empresa que se ofrecen: el de la cuenta de Google que se conectó, el de la dirección configurada y los de la app. */
function workDomains() {
  const conf = (mailerUrl().match(/\/a\/macros\/([^/]+)\//) || [])[1] || '';
  const list = [domainOf(LS.get(GACC_KEY)), conf.toLowerCase(), domainOf(state.user?.mail_from), domainOf(state.user?.email)];
  return [...new Set(list.filter((d) => d && !CONSUMER.test(d)))];
}
/** Dirección del servicio con la cuenta elegida en este dispositivo. */
function targetUrl(url) {
  const id = (url.match(/\/s\/([\w-]+)\/exec$/) || [])[1];
  const c = LS.get(ACC_KEY);
  if (!id || !c) return url;
  if (c.startsWith('d:') && /^[a-z0-9.-]+$/.test(c.slice(2))) return `https://script.google.com/a/macros/${c.slice(2)}/s/${id}/exec`;
  if (/^u:[0-9]$/.test(c)) return `https://script.google.com/macros/u/${c.slice(2)}/s/${id}/exec`;
  return url;
}
/** Selector «Cuenta de Google» (se guarda en este dispositivo y vale para la próxima vez). */
function accountPicker() {
  const cur = LS.get(ACC_KEY);
  const opts = [['', 'La primera del navegador (como hasta ahora)'],
    ...workDomains().map((d) => [`d:${d}`, `La del trabajo (@${d})`]),
    ...[0, 1, 2, 3].map((n) => [`u:${n}`, `La cuenta n.º ${n + 1} del navegador`])];
  if (cur && !opts.some(([v]) => v === cur)) opts.push([cur, cur.startsWith('d:') ? `La del trabajo (@${cur.slice(2)})` : cur]);
  const sel = h('select', { onchange: (e) => LS.set(ACC_KEY, e.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: v === cur }, t)));
  return h('label', { class: 'stack acc-pick' }, h('span', { class: 'small' }, 'Cuenta de Google con la que abrir'), sel,
    h('span', { class: 'muted small' }, 'Si tienes varias cuentas (la personal y la del trabajo) y Google da error o abre la que no es, elige aquí la del trabajo y pulsa otra vez.'));
}

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
const toB64 = async (blob) => bytesToB64(await bytesOf(blob));
const sentences = (lines) => (lines || []).filter(Boolean).flatMap((x, i) => (i ? [' ', String(x)] : [String(x)]));

/**
 * v2.23: qué hacer cuando Google no deja usar la cuenta del trabajo. Es un fallo de Google con los servicios de
 * Apps Script que se ejecutan con la cuenta de quien los abre: con varias cuentas abiertas en el navegador, solo
 * funciona la primera (la de «u/0»). Se explica para el dispositivo que se está usando.
 */
export function accountHelp() {
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  // iPhone: la app de la pantalla de inicio tiene sus propias sesiones de Google (no las de Safari; Safari solo se las
  // copia al añadir el icono), y Google se abre en una hoja dentro de la app. Por eso se arregla desde aquí, con el botón,
  // que abre la cuenta de Google en esa misma hoja.
  const steps = ios ? [
    'En el iPhone, la app tiene sus propias sesiones de Google, distintas de las de Safari: hay que hacerlo desde aquí.',
    'Pulsa «Abrir mi cuenta de Google».',
    'Toca tu foto (arriba a la derecha) → «Cerrar sesión en todas las cuentas».',
    'Inicia sesión solo con la cuenta del trabajo y cierra esa ventana (X).',
    'Vuelve aquí y pulsa «Abrir otra vez».',
  ] : android ? [
    'Lo más sencillo: usa la app en otro navegador (por ejemplo Firefox, Edge o Samsung Internet) e inicia sesión en Google solo con la cuenta del trabajo.',
    'Abre en ese navegador la dirección de la app e instálala desde su menú («Añadir a pantalla de inicio»).',
    'Usa siempre ese icono para la app y vuelve a conectar tu Gmail desde ahí.',
  ] : [
    'Lo más sencillo: crea un perfil del navegador solo para el trabajo (en Chrome o Edge: tu foto, arriba a la derecha → «Añadir»).',
    'Entra en ese perfil solo con la cuenta del trabajo y abre allí la app.',
    'O bien: pulsa «Abrir mi cuenta de Google», «Cerrar sesión en todas las cuentas» y entra primero con la del trabajo (las demás puedes añadirlas después).',
    'Después, vuelve aquí y pulsa «Abrir otra vez».',
  ];
  return h('details', { class: 'acc-help' },
    h('summary', {}, '¿Google da error o no te deja usar la cuenta del trabajo?'),
    h('p', { class: 'small' }, sentences(['Es un fallo de Google: si el navegador tiene abiertas varias cuentas de Google, el servicio de correo solo funciona con la primera.',
      'Si dice que la aplicación «no es segura» o «no está verificada», estás entrando con otra cuenta (por ejemplo, la personal).'])),
    h('p', { class: 'small' }, 'Lo primero: elige arriba, en «Cuenta de Google con la que abrir», la del trabajo (o prueba con la n.º 2, la n.º 3…) y pulsa «Abrir otra vez».'),
    h('p', { class: 'small' }, 'Si aun así no va: que la cuenta del trabajo sea la única, o la primera, en el navegador con el que usas la app.'),
    h('ol', { class: 'small' }, steps.map((x) => h('li', {}, x))),
    // se abre igual que el servicio de correo: en el mismo navegador (o la misma hoja del iPhone) con sus mismas sesiones
    android ? null : h('button', { type: 'button', class: 'btn small', onclick: () => openNewTab('https://accounts.google.com/') }, 'Abrir mi cuenta de Google'));
}

/**
 * Ventana con un paso que el usuario tiene que dar en Google (dar permiso, enviar, crear el borrador).
 * open(): lo que hace el botón, SIN esperas (el navegador solo deja abrir pestañas dentro del clic).
 * Después pregunta al servidor por el vale hasta que el servicio responde o el usuario cierra la ventana.
 * El botón sigue activo: si Google pidió permiso por medio y se perdió el envío, se pulsa otra vez
 * (el vale es de un solo uso: nunca sale dos veces).
 */
function googleStep({ title, lines, button, open, ticket }) {
  return new Promise((resolve) => {
    const status = h('p', { class: 'muted small', hidden: true });
    const again = h('p', { class: 'muted small', hidden: true }, 'Si Google te pidió permiso y aquí no avanza, pulsa otra vez el botón.');
    const help = accountHelp(); help.hidden = true;
    let started = false, finished = false, helpTimer = 0;
    const finish = (r) => { if (finished) return; finished = true; clearTimeout(helpTimer); m.close(); resolve(r); };
    const go = h('button', { class: 'btn primary', onclick: () => {
      open(); // primero, dentro del clic
      if (started) return;
      started = true; go.textContent = 'Abrir otra vez'; go.classList.remove('primary');
      status.textContent = 'Esperando a Google… Termina en la pestaña que se ha abierto.'; status.hidden = false; again.hidden = false;
      help.hidden = false;
      helpTimer = setTimeout(() => { if (!finished) help.open = true; }, 25000); // si tarda, lo más probable es el fallo de las cuentas
      poll();
    } }, button);
    const m = modal(title, h('div', { class: 'stack' }, h('p', {}, sentences(lines)), accountPicker(), status, again, help),
      [h('button', { class: 'btn', onclick: () => finish({ status: started ? 'unknown' : 'cancelled' }) }, 'Cerrar'), go]);
    const t0 = Date.now();
    async function poll() {
      while (!finished) {
        await new Promise((r) => setTimeout(r, 2500));
        if (finished) return;
        if (!m.el.isConnected) return finish({ status: 'unknown' }); // cerrada con la X o tocando fuera
        if (Date.now() - t0 > 10 * 60000) return finish({ status: 'unknown' });
        try {
          const st = await api('mailTicketStatus', { ticket }, { timeout: 20000 });
          if (st.status === 'done' && st.account) LS.set(GACC_KEY, st.account); // para ofrecer su dominio la próxima vez
          if (st.status === 'done' || st.status === 'failed') return finish(st);
        } catch (e) { if (/caducado|no existe/.test(e.message)) return finish({ status: 'unknown' }); }
      }
    }
  });
}

/** Envía un formulario a una pestaña nueva (navegación de nivel superior: Google pide la sesión y el permiso). */
function postNewTab(url, fields) {
  const f = h('form', { method: 'POST', action: url, target: '_blank', style: { display: 'none' } },
    Object.entries(fields).map(([k, v]) => h('input', { type: 'hidden', name: k, value: v })));
  document.body.appendChild(f); f.submit(); f.remove();
}
function openNewTab(url) {
  const a = h('a', { href: url, target: '_blank', rel: 'noopener', style: { display: 'none' } });
  document.body.appendChild(a); a.click(); a.remove();
}

/** Conectar la cuenta de Google de este usuario al servicio (la primera vez; Google pide permiso). true si queda conectada. */
export async function connectMailer() {
  const { ticket, url } = await api('mailTicket', { kind: 'hello' });
  const st = await googleStep({ ticket, title: 'Conectar tu Gmail',
    lines: ['Solo la primera vez: se abrirá Google para que permitas a la app enviar correos y crear borradores desde tu cuenta.', 'La app no lee tu correo.'],
    button: 'Abrir Google', open: () => openNewTab(`${targetUrl(url)}?t=${encodeURIComponent(ticket)}`) });
  if (st.status === 'done') { state.user.mail_from = st.from || st.account; return true; }
  if (st.status === 'failed') throw new Error(st.error);
  return false;
}
export async function forgetMailer() { await api('forgetMailer', {}); state.user.mail_from = ''; }

async function viaMailer(kind, { reportId, to, cc, bcc, subject, body, files, channel, title, lines, button }) {
  if (!mailAccount() && !(await connectMailer())) return null;
  const attachments = await Promise.all(files.map(async (f) => ({ name: f.name, mime: f.mime || f.blob.type || 'application/octet-stream', bytes: await bytesOf(f.blob) })));
  // sin From: lo pone el servicio, con la dirección de la app si la cuenta puede enviar como ella (alias «Enviar como»)
  const mime = btoa(buildMime({ to, cc, bcc, subject, body, attachments }));
  const { ticket, url } = await api('mailTicket', { kind, reportId, channel, to });
  const st = await googleStep({ ticket, title, lines: [...(lines || []), ...fromText()], button, open: () => postNewTab(targetUrl(url), { t: ticket, mime }) });
  if (st.status === 'cancelled') return null;
  if (st.status === 'failed') throw new Error(st.error || 'Google no lo ha enviado');
  if (st.status !== 'done') throw new Error('No hemos podido confirmar el envío. Mira la pestaña de Google que se abrió, o tus «Enviados», antes de repetirlo.');
  const from = st.from || st.account || mailAccount();
  if (from) state.user.mail_from = from;
  return { via: 'gmail', from, draftUrl: st.draftUrl || '' };
}

/**
 * Envía el correo. files: [{ name, mime, blob }]. reportId: informe al que se apunta el envío (registro).
 * confirm: frases de la confirmación (con la cuenta de la empresa, solo se pregunta si ask no es false).
 * Devuelve { via: 'gmail', from } o { via: 'company', remaining }, o null si el usuario lo cancela.
 */
export async function sendMail({ reportId, to, cc = '', bcc = '', subject, body, files = [], channel = 'email', confirm = [], ask = true, okText = 'Enviar' }) {
  if (userMailOn()) return viaMailer('send', { reportId, to, cc, bcc, subject, body, files, channel, title: 'Enviar desde tu Gmail', lines: confirm, button: 'Enviar desde mi Gmail' });
  if (ask && confirm.length && !(await confirmBox([...confirm, ...fromText()], okText))) return null;
  const attachments = await Promise.all(files.map(async (f) => ({ name: f.name, mime: f.mime || 'application/pdf', base64: await toB64(f.blob) })));
  // Code.gs anterior a 2.9.0 solo entiende un PDF (pdfBase64 + fileName): así la app nueva con el servidor viejo sigue mandando el PDF
  const legacy = !versionGte(state.serverVersion, '2.9.0');
  if (legacy && attachments.length > 1) throw new Error('Para mandar varios archivos hay que actualizar Code.gs a la versión 2.9.0');
  const files_ = legacy ? (attachments[0] ? { pdfBase64: attachments[0].base64, fileName: attachments[0].name } : {}) : { attachments };
  const res = await api('sendEmail', { reportId, to, cc, bcc, subject, body, channel, ...files_ }, { timeout: 120000 });
  api('logComm', { reportId, channel, what: 'sent' }).catch(() => {});
  return { via: 'company', remaining: res.remaining };
}

/** Crea un borrador con los adjuntos en el Gmail del usuario. Devuelve { url, from } (o null si se cancela). */
export function draftMail({ reportId, to, cc = '', bcc = '', subject, body, files = [], channel = 'email' }) {
  return viaMailer('draft', { reportId, to, cc, bcc, subject, body, files, channel, title: 'Borrador en tu Gmail',
    lines: ['Se creará el correo en tu Gmail con el PDF adjunto, para que lo revises y lo envíes tú.'], button: 'Crear el borrador' })
    .then((r) => (r ? { url: r.draftUrl, from: r.from } : null));
}
