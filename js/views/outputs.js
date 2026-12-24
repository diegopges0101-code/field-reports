import { serialWarnings, photoElements, elementName, versionGte } from '../elements.js';
import { clientFilter, equipmentCounts } from '../photo-client.js';
import { icon } from '../svg.js';
import * as UI from '../ui.js';
// Este fichero funciona también sobre la v2.10 (sin confirmDelete): entonces usa el aviso simple de siempre.
const { h, toast, modal, copyText, downloadBlob, confirmBox, promptBox, blobToBase64 } = UI;
const confirmDelete = UI.confirmDelete || ((info) => confirmBox('¿Borrar este borrador y sus fotos? No se puede deshacer.', 'Borrar'));
import { api } from '../api.js';
import { idb } from '../db.js';
import { state, listPhotos, ensurePhotoData, sync, pendingCount, removeReport, saveLocal } from '../store.js';
import { TEMPLATES, missingRequired } from '../templates.js';
import { tr } from '../i18n.js';
import { buildDoc, emailSubject, emailBody, whatsappText, pdfFileName } from '../english.js';
import { teamsOnServer, leadsReport, reportPeople, dotParts } from '../teams.js';
import { reviewContacts, notifiedLines, REVIEW_MAIL_SERVER } from '../review-notify.js';
import { can } from '../perms.js';
import { userMailOn, sendMail, draftMail } from '../mailer.js';
import { buildPdf } from '../pdf.js';

// v2.25: los colores del PDF los decide el informe (blanco, negro y grises; azul solo si es de gobierno: «Servicio»)
import { renderAnnotated } from '../annot.js';

function peopleFor(r) {
  const src = r.status === 'issued' && r.snapshot?.people ? r.snapshot.people : state.people;
  return src.map((p) => ({ id: p.id, full_name: p.name }));
}
/** «Survey · SV-2026-014 · CODE – Sitio»: identifica el informe en los avisos. */
export function reportLabel(r) {
  if (!r) return '';
  const site = [r.data?.site_code, r.data?.site_name].filter(Boolean).join(' – ');
  return [r.type === 'survey' ? 'Survey Report' : 'Installation Report', r.number || 'nº pendiente', site].filter(Boolean).join(' · ');
}
function configFor(r) { return r.status === 'issued' && r.snapshot?.config ? r.snapshot.config : state.config; }

/** Foto para el PDF: con sus marcas (textos con tr) y como mucho de 1800 px de lado largo, también sin marcas. */
export const pdfPhoto = (p, tr) => renderAnnotated(p.dataUrl, p.annots, { maxSide: 1800, quality: 0.86, tr });

async function makeModel(r, audience = 'client', pdf) {
  const photos = await listPhotos(r.id, { cachedFirst: true });
  return { model: buildDoc({ report: r, photos, people: peopleFor(r), audience, pdf }), photos };
}

/**
 * audience: 'client' (por defecto: el PDF de siempre, el que se archiva al emitir) o 'internal'.
 * pdf (v2.33): { kind: 'full' } (por defecto), { kind: 'photos' } o { kind: 'equipment', equipmentId }.
 */
export async function generatePdf(r, onProgress, audience = 'client', pdf = { kind: 'full' }) {
  const { model, photos: all } = await makeModel(r, audience, pdf);
  // solo las fotos que salen en este PDF (la versión del cliente y los PDF de fotos llevan menos)
  const need = new Set(model.photoGroups.flatMap((g) => g.photos.map((x) => x.id)));
  const photos = all.filter((p) => need.has(p.id));
  if (photos.some((p) => !p.dataUrl)) {
    if (!navigator.onLine) throw new Error('Faltan fotos que no están en este dispositivo y no hay conexión');
    await ensurePhotoData(photos, (a, b) => onProgress?.(`Descargando fotos ${a}/${b}…`));
  }
  onProgress?.('Creando PDF…');
  // Las marcas se dibujan sobre la foto con sus textos en inglés
  const en = r.english || {};
  const photoData = {};
  for (const p of photos.filter((x) => x.dataUrl)) {
    const tr = (a) => { const e = en[`photo.${p.id}.a.${a.id}`]; return e && e.src === (a.text || '').trim() && e.en?.trim() ? e.en.trim() : a.text; };
    photoData[p.id] = await pdfPhoto(p, tr);
  }
  const cfg = configFor(r);
  // Esquina superior de la portada: solo el email del usuario que genera/descarga el PDF (no la línea de contacto de la empresa)
  const me = state.user || {};
  const myEmail = (me.email || (state.people || []).find((p) => p.id === me.id)?.email || '').trim();
  const bytes = await buildPdf(model, { companyName: cfg.company_name, footer: cfg.footer_text, contactLine: myEmail, logo: state.logo, photoData, palette: model.palette || 'gris' });
  return { blob: new Blob([bytes], { type: 'application/pdf' }), model };
}

export function outputsStep(r, { onChanged }) {
  const box = h('div', { class: 'stack' });
  const tpl = TEMPLATES[r.type];
  const cfg = configFor(r);
  const u = state.user;
  const signature = [u.name, u.job_title, cfg.signature || cfg.company_name].filter(Boolean).join('\n');

  (async () => {
    const models = { client: (await makeModel(r, 'client')).model, internal: (await makeModel(r, 'internal')).model };
    const missing = missingRequired(tpl, r.data);
    const busy = (btn, txt) => { const old = btn.textContent; btn.disabled = true; btn.textContent = txt; return () => { btn.disabled = false; btn.textContent = old; }; };

    if (missing.length) box.appendChild(h('div', { class: 'warn' }, h('strong', {}, 'Faltan campos obligatorios:'), h('ul', {}, missing.map((m) => h('li', {}, `${tr(m.step)}: ${tr(m.label)}`)))));
    // v2.15: números de serie que conviene revisar (no bloquea; el S/N se deja tal cual)
    const snWarn = serialWarnings(r.type, r.data, tr);
    if (snWarn.length) box.appendChild(h('div', { class: 'warn' }, h('strong', {}, 'Revisa los números de serie:'), h('ul', {}, snWarn.map((w) => h('li', { 'data-nt': '' }, `${w.name}: ${tr(w.text)}`)))));

    // v2.33: tipo de PDF (completo, solo fotos o las de un equipo); se mantiene al cambiar entre cliente e interna
    const survey = r.type === 'survey';
    const allPhotos = await listPhotos(r.id, { cachedFirst: true });
    const els = survey ? [] : photoElements(r.type, r.data);
    let pdfKind = 'full', eqId = null;

    // v2.13: versión para el cliente (la de siempre) o interna (+ diario, horas y notas internas)
    let audience = 'client';
    const audBox = h('div', { class: 'seg seg-wrap' });
    const outBox = h('div', { class: 'stack' });
    const drawAud = () => {
      audBox.replaceChildren(
        h('button', { type: 'button', class: audience === 'client' ? 'on' : '', onclick: () => { audience = 'client'; drawAud(); } }, 'Para el cliente'),
        h('button', { type: 'button', class: audience === 'internal' ? 'on' : '', onclick: () => { audience = 'internal'; drawAud(); } }, 'Interna'));
      drawOutputs(audience);
    };
    box.appendChild(h('div', { class: 'card' }, h('h4', {}, 'Versión'), audBox,
      h('div', { class: 'muted small mt' }, 'La versión interna lleva además el diario con las horas, las incidencias de cada día y las notas internas. No la envíes al cliente.')));
    box.appendChild(outBox);

    function drawOutputs(aud) {
    const model = models[aud];
    const internal = aud === 'internal';
    const mailCh = internal ? 'email-internal' : 'email'; // así el historial distingue qué versión se copió o abrió
    outBox.replaceChildren();
    const box = outBox;
    if (internal) box.appendChild(h('div', { class: 'warn' }, h('strong', {}, 'Versión interna'), ': lleva el diario, las horas y las notas internas. No la envíes al cliente.'));
    if (model.warnings.length) box.appendChild(h('div', { class: 'warn' }, h('strong', {}, 'Textos sin traducir'), ' (saldrán en el idioma original; ve a "Revisar inglés"):', h('ul', {}, model.warnings.map((w) => h('li', {}, w.replace('Sin traducir: ', ''))))));

    // ---------- PDF ----------
    const status = h('div', { class: 'muted small' }, `Archivo: ${model.fileName}`);
    // v2.33: fotos de esta versión (la del cliente, solo las de «Para el cliente») y cuántas tiene cada equipo
    const shown = clientFilter(r.type, r.data, allPhotos, aud);
    const counts = equipmentCounts(shown, els);
    const pdfNow = () => (pdfKind === 'equipment' ? { kind: 'equipment', equipmentId: eqId } : { kind: pdfKind });
    const noEq = () => pdfKind === 'equipment' && !eqId;
    const withPdf = async (btn, fn, pdf = pdfNow()) => {
      if (pdf.kind === 'equipment' && !pdf.equipmentId) return toast('Ningún equipo tiene fotos en esta versión.');
      const done = busy(btn, 'Generando…');
      let res = null;
      try { res = await generatePdf(r, (t) => { status.textContent = t; }, aud, pdf); status.textContent = `Archivo: ${res.model.fileName}`; }
      catch (e) { toast('Error con el PDF: ' + e.message); status.textContent = e.message; }
      // v2.19: los errores de después (Gmail, servidor…) se muestran tal cual, no como «error con el PDF»
      if (res) try { await fn(res); } catch (e) { toast(e.message, 8000); }
      done();
    };
    const sharePdf = (btn) => withPdf(btn, async ({ blob, model: m }) => {
      const file = new File([blob], m.fileName, { type: 'application/pdf' });
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: m.fileName }); api('logComm', { reportId: r.id, channel: internal ? 'share-internal' : 'share', what: 'opened' }).catch(() => {}); toast('Menú de compartir abierto. El envío lo confirmas tú.'); }
        catch (e) { if (e.name !== 'AbortError') toast(e.message); }
      } else { downloadBlob(blob, m.fileName); toast('Este dispositivo no comparte archivos: se ha descargado el PDF.'); }
    });
    const pdfBtns = [
      h('button', { class: 'btn primary', onclick: (e) => sharePdf(e.target) }, 'Compartir PDF'),
      h('button', { class: 'btn', onclick: (e) => withPdf(e.target, ({ blob, model: m }) => downloadBlob(blob, m.fileName)) }, 'Descargar'),
      h('button', { class: 'btn', onclick: (e) => withPdf(e.target, ({ blob }) => {
        const url = URL.createObjectURL(blob);
        const m = modal('Vista previa', h('iframe', { class: 'pdf-frame', src: url, title: 'PDF' }));
        m.el.classList.add('wide');
      }) }, 'Vista previa')];
    // v2.33: «Tipo de PDF» (no en la Visita previa). Solo se redibuja esta parte: lo escrito en el correo no se pierde.
    const kindBox = h('div', { class: 'stack' });
    const drawKind = () => {
      if (survey) return;
      // equipo elegido: el que había si aún tiene fotos en esta versión; si no, el primero que tenga
      if (!counts.get(eqId)) eqId = els.find((el) => counts.get(el.id) > 0)?.id || null;
      const seg = h('div', { class: 'seg seg-wrap pdf-kind' }, [['full', 'Completo'], ['photos', 'Solo fotos'], ['equipment', 'Fotos de un equipo']]
        .map(([k, label]) => h('button', { type: 'button', class: pdfKind === k ? 'on' : '', onclick: () => { pdfKind = k; drawKind(); } }, label)));
      const eqSel = pdfKind !== 'equipment' ? null
        : h('select', { class: 'pdf-eq', 'aria-label': 'Equipo', onchange: (e) => { eqId = e.target.value; drawKind(); } },
          els.map((el) => h('option', { value: el.id, selected: el.id === eqId, disabled: !counts.get(el.id), 'data-nt': '' },
            `${elementName(el, tr)} · ${tr(`${counts.get(el.id) || 0} foto(s)`)}`)));
      // replaceChildren escribiría «null» como texto: solo lo que hay
      kindBox.replaceChildren(...[h('div', { class: 'label' }, 'Tipo de PDF'), seg, eqSel,
        noEq() ? h('div', { class: 'muted small' }, 'Ningún equipo tiene fotos en esta versión.') : null].filter(Boolean));
      pdfBtns.forEach((b) => { b.disabled = noEq(); });
      status.textContent = `Archivo: ${noEq() ? model.fileName : buildDoc({ report: r, photos: allPhotos, people: peopleFor(r), audience: aud, pdf: pdfNow() }).fileName}`;
    };
    drawKind();
    box.appendChild(h('div', { class: 'card' }, h('h4', { class: 'h-ico' }, icon('file'), 'PDF'),
      // v2.33: cuántas fotos van al cliente (se eligen con «Para el cliente» en cada foto)
      !survey && !internal ? h('div', { class: 'muted small' }, `Fotos para el cliente: ${shown.length} de ${allPhotos.length}`) : null,
      !survey && !internal && !shown.length && allPhotos.length ? h('div', { class: 'warn' }, 'Ninguna foto está marcada «Para el cliente»: el PDF para el cliente saldrá sin fotos.') : null,
      survey ? null : kindBox,
      h('div', { class: 'row wrap mt' }, pdfBtns),
      status));

    // ---------- NetSuite (v2.16, fase 4): correo interno + PDF completo a la dirección del Case ----------
    if (!internal) box.appendChild(h('div', { class: 'muted small' }, 'NetSuite: el envío al Case está en la versión «Interna».'));
    else {
      const editable = !['issued', 'archived'].includes(r.status);
      const nsCase = h('input', { value: r.data.ns_case || '', placeholder: '3465', autocomplete: 'off' });
      const nsMail = h('input', { type: 'email', value: r.data.ns_email || '', autocomplete: 'off' });
      // lo escrito aquí se guarda en el informe (si aún se puede editar), igual que en «Servicio»
      const keep = () => {
        if (!editable) return;
        const c = nsCase.value.trim(), m = nsMail.value.trim();
        if (c !== (r.data.ns_case || '') || m !== (r.data.ns_email || '')) { r.data = { ...r.data, ns_case: c, ns_email: m }; saveLocal(r); }
      };
      nsCase.addEventListener('change', keep); nsMail.addEventListener('change', keep);
      // cada dato en su propio nodo de texto (se traducen por separado)
      const lastSent = (l = (r.data.ns_sent || []).slice(-1)[0]) => (l ? dotParts([`Último envío: ${new Date(l.at).toLocaleString()}`, l.to, l.case ? `Case ${l.case}` : '', l.from ? `Enviado desde ${l.from}` : '']) : []);
      const lastEl = h('div', { class: 'muted small mt' }, lastSent());
      const sendNs = (btn) => withPdf(btn, async ({ blob, model: m }) => {
          keep();
          const mail = nsMail.value.trim(), caseNo = nsCase.value.trim();
          if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(mail)) return toast('Escribe el correo del Case de NetSuite');
          const mb = blob.size / 1048576;
          const big = mb > 10 ? `El PDF pesa ${mb.toFixed(1)} MB: si no aparece en el Case, puede ser por el tamaño.` : '';
          await sync().catch(() => {}); // el servidor solo envía (y registra) informes que ya tiene
          // el asunto ya lleva [Case …] si el informe tiene nº de Case (emailSubject); si se escribió aquí, también
          const mm = caseNo && caseNo !== m.caseNo ? { ...m, caseNo } : m;
          // el PDF lleva en el nombre el nº de Case (también el escrito aquí, si es otro)
          const res = await sendMail({ reportId: r.id, to: mail, subject: emailSubject(mm), body: emailBody(mm, { signature, pdfAttached: true }), files: [{ name: pdfFileName({ ...mm, kind: mm.kind, internal: true }), mime: 'application/pdf', blob }], channel: 'netsuite',
            confirm: [caseNo ? `Se enviará a NetSuite (Case ${caseNo}) el correo interno y el PDF completo, a ${mail}.` : `Se enviará a NetSuite el correo interno y el PDF completo, a ${mail}.`, big], okText: 'Enviar a NetSuite' });
          if (!res) return;
          if (editable) { r.data = { ...r.data, ns_sent: [...(r.data.ns_sent || []), { at: new Date().toISOString(), to: mail, case: caseNo, by: u.name, from: res.from || '' }].slice(-10) }; saveLocal(r); }
          lastEl.replaceChildren(...(editable ? lastSent() : lastSent({ at: new Date().toISOString(), to: mail, case: caseNo, from: res.from })));
          // «Enviado/aceptado» = ha salido; que quede en el Case solo se ve en NetSuite
          toast(res.via === 'gmail'
            ? [`Enviado desde tu Gmail (${res.from}).`, caseNo ? `Comprueba en NetSuite que el mensaje y el PDF aparecen en el Case ${caseNo}.` : 'Comprueba en NetSuite que el mensaje y el PDF aparecen en el Case.']
            : [`Correo aceptado por Google (quedan ${res.remaining} hoy).`, caseNo ? `Comprueba en NetSuite que el mensaje y el PDF aparecen en el Case ${caseNo}.` : 'Comprueba en NetSuite que el mensaje y el PDF aparecen en el Case.'], 9000);
        }, { kind: 'full' }); // v2.33: a NetSuite siempre el PDF completo
      box.appendChild(h('div', { class: 'card ns-card' }, h('h4', { class: 'h-ico' }, icon('mail'), 'Enviar a NetSuite'),
        h('div', { class: 'form-grid' },
          h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Nº de Case'), nsCase),
          h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Correo del Case'), nsMail)),
        h('div', { class: 'row wrap mt' }, h('button', { class: 'btn primary', onclick: (e) => sendNs(e.target) }, 'Enviar a NetSuite')),
        h('div', { class: 'muted small mt' }, 'Envía este correo interno con el PDF completo adjunto a la dirección del Case. NetSuite lo guarda en el Case; compruébalo allí.'),
        lastEl));
    }

    // ---------- Correo ----------
    // La versión interna nunca se rellena con el correo del cliente
    const to = h('input', { type: 'email', value: internal ? '' : r.data.recipient_email || '', placeholder: internal ? 'Correo interno (oficina, NetSuite…)' : '' });
    const cc = h('input', { value: cfg.default_cc || '' });
    const bcc = h('input', { value: '' });
    const subject = h('input', { value: emailSubject(model) });
    const body = h('textarea', { rows: 12 }, emailBody(model, { signature, pdfAttached: true }));
    const copy = async (txt, what, ch) => { if (await copyText(txt)) { toast(`${what} copiado`); api('logComm', { reportId: r.id, channel: ch, what: 'copied' }).catch(() => {}); } else toast('No se pudo copiar'); };
    // Correos del cliente que aparecen en el informe: si se usan con la versión interna, se avisa
    const clientMails = [r.data.recipient_email, ...String(r.data.client_contact || '').match(/[^\s,;<>]+@[^\s,;<>]+/g) || []]
      .map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
    const okInternal = async () => {
      if (!internal) return true;
      const used = [to.value, cc.value, bcc.value].join(',').toLowerCase();
      const hit = clientMails.filter((x) => used.includes(x));
      return !hit.length || confirmBox(`Vas a enviar la versión INTERNA a ${hit.join(', ')}, que es un correo del cliente en este informe. ¿Seguro?`, 'Enviar igualmente');
    };
    // v2.16: «Abrir en mi correo» no hacía nada con informes largos. Un enlace mailto de más de ~1.800 caracteres
    // lo ignoran Windows y muchos programas de correo, y antes se cortaba a 8.000 a mitad de un carácter (enlace roto).
    // Ahora: si cabe, va todo; si no, el cuerpo se copia al portapapeles y se abre el correo con destinatario y asunto.
    const MAILTO_MAX = 1800, GMAIL_MAX = 7000;
    const openMail = async (kind) => {
      if (internal && !(await okInternal())) return;
      const enc = encodeURIComponent;
      const make = (withBody) => (kind === 'gmail'
        ? `https://mail.google.com/mail/?view=cm&fs=1&to=${enc(to.value)}${cc.value ? `&cc=${enc(cc.value)}` : ''}${bcc.value ? `&bcc=${enc(bcc.value)}` : ''}&su=${enc(subject.value)}${withBody ? `&body=${enc(body.value)}` : ''}`
        : `mailto:${enc(to.value)}?${cc.value ? `cc=${enc(cc.value)}&` : ''}${bcc.value ? `bcc=${enc(bcc.value)}&` : ''}subject=${enc(subject.value)}${withBody ? `&body=${enc(body.value)}` : ''}`);
      let url = make(true);
      const long = url.length > (kind === 'gmail' ? GMAIL_MAX : MAILTO_MAX);
      // la copia se lanza antes de abrir (gesto del usuario), pero se espera después: así el iPhone no bloquea la apertura
      const copying = long ? copyText(body.value) : null;
      if (long) url = make(false);
      api('logComm', { reportId: r.id, channel: mailCh, what: kind === 'gmail' ? 'opened-gmail' : 'opened' }).catch(() => {});
      if (kind === 'gmail') window.open(url, '_blank', 'noopener');
      else {
        // un enlace pulsado funciona mejor que location.href (iPhone con la app instalada, Android)
        const a = h('a', { href: url, style: { display: 'none' } });
        document.body.appendChild(a); a.click(); a.remove();
      }
      if (long) toast((await copying) ? 'El texto es largo: lo he copiado. Pégalo en el cuerpo del correo y adjunta el PDF.' : 'El texto es largo y no se pudo copiar: usa «Copiar cuerpo» y pégalo en el correo.', 8000);
      else toast(kind === 'gmail' ? 'Gmail abierto en otra pestaña. Adjunta el PDF y envíalo tú.' : 'Si no se abre nada, este dispositivo no tiene una app de correo configurada: usa «Gmail (web)» o «Copiar todo».', 7000);
    };
    // enviar desde la cuenta de Google de quien usa la app (servicio de correo personal) o, sin él, desde la de la empresa
    const send = (btn) => withPdf(btn, async ({ blob, model: m }) => {
      if (!to.value.trim()) return toast('Falta el destinatario');
      if (!(await okInternal())) return;
      await sync().catch(() => {}); // el servidor solo envía (y registra) informes que ya tiene
      const res = await sendMail({ reportId: r.id, to: to.value, cc: cc.value, bcc: bcc.value, subject: subject.value, body: body.value, files: [{ name: m.fileName, mime: 'application/pdf', blob }], channel: mailCh,
        confirm: [`¿Enviar ahora a ${to.value} con el PDF adjunto?`] });
      if (!res) return;
      toast(res.via === 'gmail' ? [`Enviado desde tu Gmail (${res.from}).`, 'Lo tienes en «Enviados».'] : [`Correo aceptado por Google (quedan ${res.remaining} hoy).`, '"Aceptado" no garantiza que se haya entregado.'], 7000);
    });
    // borrador en el Gmail del usuario con el PDF ya adjunto (Gmail web no permite adjuntar desde un enlace)
    const draftBox = h('div', { class: 'draft-ready', hidden: true });
    const draft = (btn) => withPdf(btn, async ({ blob, model: m }) => {
      if (!(await okInternal())) return;
      await sync().catch(() => {});
      const d = await draftMail({ reportId: r.id, to: to.value, cc: cc.value, bcc: bcc.value, subject: subject.value, body: body.value, files: [{ name: m.fileName, mime: 'application/pdf', blob }], channel: mailCh });
      if (!d) return;
      draftBox.replaceChildren(h('span', {}, `Borrador creado en tu Gmail (${d.from}) con el PDF adjunto.`),
        d.url ? h('a', { class: 'btn primary small', href: d.url, target: '_blank', rel: 'noopener' }, 'Abrir el borrador en Gmail') : null);
      draftBox.hidden = false;
    });
    box.appendChild(h('div', { class: 'card mail-card' }, h('h4', { class: 'h-ico' }, icon('mail'), internal ? 'Correo interno (en inglés)' : 'Correo (en inglés)'),
      h('div', { class: 'form-grid' },
        h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Para'), to),
        h('div', { class: 'field half' }, h('label', { class: 'label' }, 'CC'), cc),
        h('div', { class: 'field half' }, h('label', { class: 'label' }, 'CCO'), bcc),
        h('div', { class: 'field full' }, h('label', { class: 'label' }, 'Asunto'), subject),
        h('div', { class: 'field full' }, h('label', { class: 'label' }, 'Cuerpo'), body)),
      h('div', { class: 'row wrap mt' },
        h('button', { class: 'btn', onclick: () => copy(subject.value, 'Asunto', mailCh) }, 'Copiar asunto'),
        h('button', { class: 'btn', onclick: () => copy(body.value, 'Cuerpo', mailCh) }, 'Copiar cuerpo'),
        h('button', { class: 'btn', onclick: () => copy(`${subject.value}\n\n${body.value}`, 'Asunto y cuerpo', mailCh) }, 'Copiar todo'),
        h('button', { class: 'btn', onclick: () => openMail('mailto') }, 'Abrir en mi correo'),
        userMailOn()
          ? h('button', { class: 'btn', title: 'Crea el correo en tu Gmail con el PDF adjunto, para revisarlo y enviarlo tú', onclick: (e) => draft(e.currentTarget) }, 'Borrador en Gmail con PDF')
          : h('button', { class: 'btn', title: 'Abrir el correo en Gmail (navegador)', onclick: () => openMail('gmail') }, 'Gmail (web)'),
        h('button', { class: 'btn primary', onclick: (e) => send(e.currentTarget) }, userMailOn() ? 'Enviar con PDF desde mi Gmail' : 'Enviar con PDF desde la app')),
      draftBox,
      h('div', { class: 'muted small mt' }, userMailOn()
        ? 'Los correos salen de tu cuenta de Google y quedan en tus «Enviados». La primera vez Google te pedirá permiso.'
        : '«Enviar desde la app» usa la cuenta de Google de la empresa; las respuestas te llegan a ti. Para que salga desde la cuenta de cada uno, el administrador puede activarlo en Empresa.')));

    // ---------- WhatsApp (solo la versión del cliente) ----------
    if (internal) return;
    const phone = h('input', { inputmode: 'tel', placeholder: 'Opcional, con prefijo: 34600123456' });
    const wa = h('textarea', { rows: 10 }, whatsappText(model));
    box.appendChild(h('div', { class: 'card' }, h('h4', { class: 'h-ico' }, icon('chat'), 'WhatsApp (en inglés)'),
      h('div', { class: 'form-grid' }, h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Teléfono'), phone), h('div', { class: 'field full' }, wa)),
      h('div', { class: 'row wrap mt' },
        h('button', { class: 'btn', onclick: () => copy(wa.value, 'Mensaje', 'whatsapp') }, 'Copiar mensaje'),
        h('button', { class: 'btn primary', onclick: () => { api('logComm', { reportId: r.id, channel: 'whatsapp', what: 'opened' }).catch(() => {}); window.open(`https://wa.me/${phone.value.replace(/\D/g, '')}?text=${encodeURIComponent(wa.value)}`, '_blank'); } }, 'Abrir WhatsApp con el texto'),
        h('button', { class: 'btn', onclick: (e) => sharePdf(e.target) }, 'Compartir PDF')),
      h('div', { class: 'muted small mt' }, 'Abrir WhatsApp no envía nada: confirma tú el envío allí y adjunta el PDF.')));
    }
    drawAud();

    // ---------- Estado ----------
    // v2.17: el jefe de equipo aprueba lo de su gente; puede pasarlo al supervisor, que es quien resuelve lo que le llega
    const boss = u.role === 'admin' || u.role === 'supervisor';
    const teams = teamsOnServer();
    const lead = !boss && teams && leadsReport(r);
    const manager = boss || lead;
    const review = r.status === 'ready_for_review', atSup = r.status === 'supervisor_review';
    const needApproval = String(cfg.require_approval) === 'true';
    const change = async (btn, to, extra = {}) => {
      const done = busy(btn, '…');
      try {
        await sync();
        const pend = await pendingCount();
        const cur = await idb.get('reports', r.id);
        if (cur?.dirty || cur?.isNew) throw new Error('Hay cambios sin subir. Necesitas conexión para cambiar el estado.');
        const { notified, ...res } = await api('setStatus', { id: r.id, status: to, ...extra });
        await idb.put('reports', { ...res, dirty: false, base: { data: res.data, english: res.english } });
        if (to === 'issued') {
          const { blob, model: m } = await generatePdf(res);
          await api('savePdf', { reportId: r.id, base64: await blobToBase64(blob), fileName: m.fileName }, { timeout: 120000 });
          downloadBlob(blob, m.fileName);
          toast('Informe emitido y PDF archivado en Drive. Emitir no significa enviarlo.', 6000);
        } else toast('Estado actualizado');
        void pend;
        await onChanged();
        const told = notifiedLines(notified); // v2.36: a quién se ha avisado (la página se recarga al cerrar la ventana)
        if (told.length) await new Promise((ok) => { const m = modal('Enviado a revisión', h('div', { class: 'stack' }, told.map((x) => h('p', {}, x))), [h('button', { class: 'btn primary', onclick: () => m.close() }, 'Aceptar')], { onClose: ok }); });
        location.reload();
      } catch (e) { toast(e.message); }
      done();
    };
    /** v2.36: antes de enviarlo a revisión, a quién se avisa por correo: los jefes de equipo, siempre; los supervisores, si se marcan. */
    const askReview = (btn) => {
      if (!versionGte(state.serverVersion, REVIEW_MAIL_SERVER)) return change(btn, 'ready_for_review');
      const c = reviewContacts(reportPeople(r), { people: state.people, teams: state.teams || [], me: u.id, reportBosses: r.data?.supervisor?.ids || [] });
      const boxes = c.bosses.map((p) => ({ id: p.id, name: p.name, input: h('input', { type: 'checkbox', checked: c.checked.has(p.id) }) }));
      const m = modal('Enviar a revisión', h('div', { class: 'review-to' },
        c.leads.length
          ? [h('div', { class: 'label' }, 'Se avisará por correo a'), c.leads.map((p) => h('div', { class: 'to-fixed' }, icon('check', { size: 18 }), h('strong', { 'data-nt': '' }, p.name), h('span', { class: 'muted small' }, 'Jefe de equipo')))]
          : h('p', { class: 'muted' }, 'Este informe no tiene otro jefe de equipo a quien avisar.'),
        boxes.length ? [h('div', { class: 'label' }, c.leads.length ? 'Avisar también a (opcional)' : 'Avisar por correo a'), boxes.map((b) => h('label', { class: 'checkbox' }, b.input, h('span', { 'data-nt': '' }, b.name)))] : null),
        [h('button', { class: 'btn', onclick: () => m.close() }, 'Cancelar'),
          h('button', { class: 'btn primary', onclick: () => { m.close(); change(btn, 'ready_for_review', { notify: boxes.filter((b) => b.input.checked).map((b) => b.id) }); } }, 'Enviar a revisión')]);
    };
    const actions = [];
    // con equipos (servidor 2.6.0) siempre se puede enviar a revisión: así cuenta como «Terminado»
    if ((teams ? ['assigned', 'draft', 'changes_requested'] : needApproval ? ['draft', 'changes_requested'] : []).includes(r.status))
      actions.push(h('button', { class: 'btn', onclick: (e) => askReview(e.currentTarget) }, 'Enviar a revisión'));
    if ((boss && (review || atSup)) || (lead && review)) {
      actions.push(h('button', { class: 'btn', onclick: (e) => change(e.target, 'approved') }, 'Aprobar'));
      actions.push(h('button', { class: 'btn', onclick: async (e) => { const c = await promptBox('Pedir correcciones', '¿Qué hay que corregir?'); if (c) change(e.target, 'changes_requested', { comment: c }); } }, 'Pedir correcciones'));
    }
    if (lead && review) actions.push(h('button', { class: 'btn', onclick: async (e) => {
      const c = await promptBox('Pasar al supervisor', 'Nota para el supervisor (opcional)');
      if (c !== null) change(e.target, 'supervisor_review', { comment: c.trim() });
    } }, 'Pasar al supervisor'));
    const canIssue = boss ? r.status !== 'archived' && r.status !== 'issued'
      : r.status === 'approved' || (!needApproval && ['draft', 'ready_for_review', 'changes_requested'].includes(r.status));
    if (canIssue) actions.push(h('button', { class: 'btn primary', onclick: async (e) => {
      if (missing.length) return toast('Faltan campos obligatorios');
      if (await confirmBox('Al emitir, el informe queda bloqueado y se archiva el PDF en Drive. Emitir NO significa enviarlo. ¿Continuar?', 'Emitir')) change(e.target, 'issued');
    } }, 'Emitir informe'));
    if (manager && r.status === 'issued') actions.push(h('button', { class: 'btn', onclick: (e) => change(e.target, 'draft') }, 'Reabrir'));
    if (manager && r.status !== 'archived') actions.push(h('button', { class: 'btn', onclick: (e) => change(e.target, 'archived') }, 'Archivar'));
    if (manager && r.status === 'archived') actions.push(h('button', { class: 'btn', onclick: (e) => change(e.target, 'draft') }, 'Desarchivar'));
    if (['draft', 'assigned'].includes(r.status) && (can('reports.deleteAny') || r.created_by === u.id)) actions.push(h('button', { class: 'btn danger', onclick: async () => {
      let nPh = 0;
      try { nPh = (await listPhotos(r.id, { cachedFirst: true })).length; } catch { /* sin datos de fotos */ }
      const site = [r.data?.site_code, r.data?.site_name].filter(Boolean).join(' – ');
      if (!(await confirmDelete({ report: reportLabel(r), section: 'Estado del informe', field: 'Informe completo (borrador)',
        value: [site || '(sin sitio)', r.data?.client === '__other' ? r.data?.client_other : r.data?.client, r.data?.date].filter(Boolean).join(' · '),
        dependents: [nPh ? `${nPh} foto(s) con sus marcas` : null, 'Todos los datos, equipos y textos del informe', 'Las traducciones al inglés'],
        consequence: 'el borrador se borrará del servidor y de este dispositivo. No se puede deshacer.' }))) return;
      try { await removeReport(r); toast('Borrado'); location.hash = '#/'; } catch (e) { toast(e.message); }
    } }, 'Borrar borrador'));
    const stHint = atSup && !boss ? 'Está en el supervisor: él lo aprueba o pide correcciones.' : review && !manager ? 'Enviado a revisión: lo revisa tu jefe de equipo o el supervisor.' : '';
    box.appendChild(h('div', { class: 'card' }, h('h4', {}, 'Estado del informe'), stHint ? h('p', { class: 'muted small' }, stHint) : null,
      actions.length ? h('div', { class: 'row wrap' }, actions) : h('p', { class: 'muted' }, 'No hay acciones disponibles en este estado.')));
  })().catch((e) => box.appendChild(h('div', { class: 'error' }, e.message)));
  return box;
}
