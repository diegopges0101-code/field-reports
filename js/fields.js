import { icon } from './svg.js';
// Dibuja los campos del formulario a partir de las plantillas (templates.js)
import { h, uid, toast, confirmBox, confirmDelete, modal } from './ui.js';
import { normVal, sameVal, customOf, customPatch, oneValue, bandsOf, bandPatch, addUnique } from './multi.js';
import { photosField } from './photos.js';
import { photosBehind } from './photo-gate.js';
import { OPT, jobType, modality } from './templates.js';
import { photoSectionTitle } from './photo-sections.js';
import { forClient, setForClient } from './photo-client.js';
import { hasSatSvc, antennaSystem } from './systems.js';
import { photoElements, elementName, PHOTO_EQUIPMENT, PHOTO_SERIAL, versionGte } from './elements.js';
import { listPhotos, deletePhoto, updatePhoto, photoLinksOnServer, state, sync, saveLocal } from './store.js';
import { sendMail } from './mailer.js';
import { readSerial } from './serial.js';
import { api } from './api.js';
import { reverseGeocode, parseCoords, GEO_KEYS } from './geo.js';
import { aiFieldButton } from './ai.js';
import { richText } from './richtext.js';
import { speechLang, tr, locale } from './i18n.js';
import { signatureField } from './signature.js';
import { fieldUnits, unitValues, unitData, unitFilled } from './units.js';
import { manages } from './teams.js';
import { tasksField } from './tasks.js';
import { LOG_KIND, logPeople, logTotals, logWarnings, sortedLog, entryHasContent, nextLogDate, hoursOf, fmtHours, entryEditable, entryAuthor, initials, dayParts, partEditable, dailyMail, untranslated, teamEmails, dailyRecipients, emailList, badEmail, DAILY_SERVER } from './worklog.js';

/**
 * ctx = { data, set(key, value, rerender), people, catalog, readOnly, report }
 */
export function renderField(f, ctx) {
  if (f.showIf && !f.showIf(ctx.data)) return null;
  // «fallback»: lo que vale un campo que el informe no tiene (p. ej. informes anteriores a la v2.13)
  const v0 = ctx.data[f.key];
  const v = f.fallback !== undefined && (v0 === undefined || v0 === '') ? f.fallback : v0;
  const ro = ctx.readOnly;
  const set = (val, re = false) => ctx.set(f.key, val, re);
  const label = h('label', { class: 'label' }, f.labelFor ? f.labelFor(ctx.data) : f.label, (f.required || f.requiredIf?.(ctx.data)) ? h('span', { class: 'req' }, ' *') : null, f.unit ? h('span', { class: 'muted' }, ` (${f.unit})`) : null);
  const help = f.help ? h('div', { class: 'help' }, f.help) : null;
  // v2.26: data-key = el campo (para el trabajo en directo: dónde escribe cada uno y qué volver a dibujar)
  const wrap = (...c) => h('div', { class: `field ${f.half ? 'half' : 'full'}`, 'data-key': f.key }, label, ...c, help);
  // Contexto del aviso de eliminación: informe, sección (paso) y campo
  const dc = (extra = {}) => ({ report: ctx.reportLabel, section: ctx.section, field: f.label, ...extra });

  switch (f.type) {
    case 'info': return h('div', { class: 'field full info-box' }, f.label);
    case 'text':
    case 'email':
      return wrap(h('input', { type: f.type === 'email' ? 'email' : 'text', value: v ?? '', placeholder: f.placeholder || '', disabled: ro, oninput: (e) => set(e.target.value) }));
    case 'textarea': {
      const ta = h('textarea', { rows: 3, placeholder: f.placeholder || 'Puedes escribir o dictar en español; se traducirá al inglés', disabled: ro, oninput: (e) => set(e.target.value) }, v ?? '');
      const mic = ro ? null : micButton(ta, (txt) => set(txt));
      return wrap(richText(ta, h('div', { class: 'with-mic' }, ta, mic, ro || f.noAi ? null : aiFieldButton(ctx, f), mic?._live)));
    }
    case 'number':
      return wrap(h('input', { type: 'number', inputmode: 'decimal', step: 'any', value: v ?? '', disabled: ro, oninput: (e) => set(e.target.value === '' ? '' : Number(e.target.value)) }));
    case 'date':
    case 'time':
      return wrap(h('input', { type: f.type, value: v ?? '', disabled: ro, onchange: (e) => set(e.target.value) }));
    case 'gps':
      return wrap(gpsInput(v ?? '', (val) => set(val), ro, ctx));
    case 'toggle': {
      // v2.28.1: si al apagarlo se dejan de ver fotos de su sección, se pregunta: sí → se borran y se apaga; no → todo se queda
      const toggle = async (next) => {
        if (f.gatesPhotos && ctx.report) {
          const gone = photosBehind(f, v, next, await listPhotos(ctx.report.id, { cachedFirst: true }));
          if (gone.length && !(await confirmDelete(dc({ field: f.gatesLabel || f.label, value: null,
            dependents: [`${gone.length} foto(s) de esta sección`],
            consequence: 'las fotos se borrarán de este informe y de la nube al sincronizar. Si cancelas, se mantienen y el interruptor sigue en «Sí».' })))) return;
          for (const p of gone) await deletePhoto(p);
        }
        set(next, true);
      };
      return wrap(h('div', { class: 'seg' },
        h('button', { type: 'button', class: v === true ? 'on' : '', disabled: ro, onclick: () => toggle(v === true ? null : true) }, 'Sí'),
        h('button', { type: 'button', class: v === false ? 'on' : '', disabled: ro, onclick: () => toggle(v === false ? null : false) }, 'No')));
    }
    case 'select':
      return wrap(optionSelect(f.options || [], v ?? '', f.allowOther, ctx.data[`${f.key}_other`] ?? '', ro,
        (val) => set(val, true), (other) => ctx.set(`${f.key}_other`, other, false), f.noEmpty));
    case 'customFields': // v2.25: campos añadidos a mano en «Equipment details» y «+ Añadir campo»
      return customFields(f, ctx, ro);
    case 'perAntenna': // v2.22: las mismas opciones, una tarjeta por antena
      return h('div', { class: 'field full', 'data-key': f.key }, label, perAntenna(f, ctx, ro), help);
    case 'signature': // v2.21
      return h('div', { class: 'field full', 'data-key': f.key }, label, signatureField(f, ctx, v, ro, set, { people: ctx.people || [], locale: locale() }), help);
    case 'worklog':
      return wrap(workLog(ctx, v || [], ro, (val, re) => set(val, re), dc));
    case 'catalogSelect': {
      const items = ctx.catalog.filter((c) => c.kind === f.catalogKind && (c.active || c.name === v));
      return wrap(optionSelect(items.map((c) => ({ v: c.name, es: c.name })), v ?? '', true, ctx.data[`${f.key}_other`] ?? '', ro,
        (val) => set(val, true), (other) => ctx.set(`${f.key}_other`, other, false)));
    }
    case 'chips':
      return wrap(chips(f.options || [], v || { values: [], other: '' }, f.allowOther, ro, (val, re) => set(val, re), dc));
    case 'people':
      return wrap(peoplePicker(ctx.people, v || { ids: [], other: '' }, f.allowOther, ro, (val, re) => set(val, re)));
    case 'antennaMount':
      return wrap(antennaMount(ctx.catalog, v || {}, ro, (val, re) => set(val, re), (x = {}) => dc({ equipment: `Antena 1 · ${oneValue(v || {}, 'system') || 'Starlink'}`, ...x })));
    case 'equipment':
      return wrap(equipmentEditor(ctx.catalog, v || [], ro, (val, re) => set(val, re), dc, ctx, f.key));
    case 'segments':
      return wrap(segmentsEditor(v || [], ro, (val, re) => set(val, re), dc));
    case 'antennaTests':
      return wrap(antennaTests(ctx, ro));
    case 'existingAntennas':
      return wrap(existingEditor(ctx.catalog, v || [], ro, (val, re) => set(val, re), dc, ctx, f.key));
    case 'antennaList':
      return wrap(antennaList(ctx, v || [], ro, (val, re) => set(val, re), dc));
    case 'materialList':
      return wrap(materialList(ctx.catalog, v || [], f.mode, ro, (val, re) => set(val, re), dc));
    case 'photos':
      return wrap(f.pdfTitle ? photoTitleLine(f, ctx, ro) : null, photosField(ctx.report, f.photoCategory, ro, dc, photoOpts(ctx)));
    case 'photoElements':
      return wrap(photoElementsField(ctx, ro, dc));
    case 'repeat':
      return wrap(repeatGroup(f, v || [], ro, (val, re) => set(val, re), dc));
    case 'tasks':
      return wrap(tasksField(ctx, v || [], ro, (val, re) => set(val, re)));
  }
  return null;
}

// ---------------------------------------------------------------------
export function optionSelect(options, value, allowOther, other, ro, onChange, onOther, noEmpty = false) {
  const sel = h('select', { disabled: ro, onchange: (e) => onChange(e.target.value) },
    noEmpty ? null : h('option', { value: '' }, '— Elegir —'),
    options.map((o) => h('option', { value: o.v, selected: o.v === value }, o.es)),
    allowOther ? h('option', { value: '__other', selected: value === '__other' }, 'Otro…') : null);
  return h('div', {}, sel,
    value === '__other' ? h('input', { class: 'mt', placeholder: 'Escribe cuál', value: other, disabled: ro, oninput: (e) => onOther(e.target.value) }) : null);
}

function chips(options, value0, allowOther, ro, onChange0, dc) {
  let value = value0;
  const onChange = (nv, re) => { value = nv; onChange0(nv, re); };
  const vals = value.values || [];
  const showOther = !!value.other || value._open;
  return h('div', {},
    h('div', { class: 'chips' },
      options.map((o) => h('button', {
        type: 'button', class: `chip ${vals.includes(o.v) ? 'on' : ''}`, disabled: ro,
        onclick: () => { const cv = value.values || []; onChange({ ...value, values: cv.includes(o.v) ? cv.filter((x) => x !== o.v) : [...cv, o.v] }, true); },
      }, vals.includes(o.v) ? '✓ ' : '', o.es)),
      allowOther ? h('button', { type: 'button', class: `chip ${showOther ? 'on' : ''}`, disabled: ro, onclick: async () => {
        // cerrar «Otro» borra lo escrito: se confirma si había texto
        if (showOther && (value.other || '').trim() && !(await confirmDelete({ ...(dc ? dc() : {}), value: value.other.trim(), consequence: 'se eliminará el texto escrito en «Otro»; las opciones marcadas se conservan.' }))) return;
        onChange({ ...value, _open: !showOther, other: showOther ? '' : value.other || '' }, true);
      } }, '+ Otro') : null),
    allowOther && showOther ? h('input', { class: 'mt', placeholder: 'Otro (separa varios con ;)', value: value.other || '', disabled: ro, oninput: (e) => onChange({ ...value, other: e.target.value }, false) }) : null);
}

function peoplePicker(people, value0, allowOther, ro, onChange0) {
  let value = value0;
  const onChange = (nv, re) => { value = nv; onChange0(nv, re); };
  const ids = value.ids || [];
  const list = people.filter((p) => p.active || ids.includes(p.id));
  return h('div', {},
    h('div', { class: 'chips' }, list.map((p) => h('button', {
      type: 'button', class: `chip ${ids.includes(p.id) ? 'on' : ''}`, disabled: ro,
      onclick: () => { const ci = value.ids || []; onChange({ ...value, ids: ci.includes(p.id) ? ci.filter((x) => x !== p.id) : [...ci, p.id] }, true); },
    }, ids.includes(p.id) ? '✓ ' : '', p.name, p.active ? '' : ' (inactivo)'))),
    allowOther ? h('input', { class: 'mt', placeholder: 'Otras personas (externos), separadas por comas', value: value.other || '', disabled: ro, oninput: (e) => onChange({ ...value, other: e.target.value }, false) }) : null);
}

/** Rellena dirección, región y país a partir de las coordenadas (solo lo que esté vacío, o todo si se confirma) */
async function fillAddress(ctx, lat, lon, { quiet = false } = {}) {
  if (!navigator.onLine) { if (!quiet) toast('Sin conexión: la dirección se rellenará al pulsar GPS con cobertura'); return; }
  let geo;
  try { geo = await reverseGeocode(lat, lon); } catch { if (!quiet) toast('No se pudo obtener la dirección; escríbela a mano'); return; }
  const d = ctx.data;
  const found = GEO_KEYS.filter((k) => geo[k]);
  const differs = found.filter((k) => String(d[k] ?? '').trim() && String(d[k]).trim() !== geo[k]);
  let keys = found.filter((k) => !String(d[k] ?? '').trim());
  if (differs.length && await confirmBox(`La dirección ya escrita no coincide con la del GPS:\n\n${geo.address ? geo.address + ', ' : ''}${geo.postcode} ${geo.city}, ${geo.country}\n\n¿Sustituirla?`, 'Sustituir')) keys = found;
  if (!keys.length) { if (!quiet) toast('La dirección ya estaba rellenada'); return; }
  keys.forEach((k, i) => ctx.set(k, geo[k], i === keys.length - 1));
  toast(`Dirección rellenada: ${[geo.city, geo.country_code].filter(Boolean).join(', ')}`);
}

function gpsInput(value, onChange, ro, ctx) {
  const inp = h('input', { value, disabled: ro, placeholder: `43°44'09.03"N – 7°17'35.20"E`, oninput: (e) => onChange(e.target.value),
    // Coordenadas escritas o pegadas a mano: si la dirección está vacía, se busca sola
    onchange: (e) => { const c = parseCoords(e.target.value); if (c && ctx && !GEO_KEYS.some((k) => String(ctx.data[k] ?? '').trim())) fillAddress(ctx, c.lat, c.lon, { quiet: true }); } });
  const dms = (dec, pos, neg) => {
    const a = Math.abs(dec); const d = Math.floor(a); const m = Math.floor((a - d) * 60);
    const s = ((a - d - m / 60) * 3600).toFixed(2);
    return `${d}°${String(m).padStart(2, '0')}'${s.padStart(5, '0')}"${dec >= 0 ? pos : neg}`;
  };
  const idle = () => btn.replaceChildren(icon('pin'), 'GPS');
  const btn = h('button', {
    type: 'button', class: 'btn small', disabled: ro, title: 'Usar mi posición y rellenar la dirección',
    onclick: () => {
      if (!navigator.geolocation) return toast('Este dispositivo no permite GPS');
      btn.disabled = true; btn.replaceChildren('Buscando…');
      navigator.geolocation.getCurrentPosition(async (p) => {
        const { latitude: lat, longitude: lon, accuracy } = p.coords;
        inp.value = `${dms(lat, 'N', 'S')} – ${dms(lon, 'E', 'W')}`;
        onChange(inp.value);
        toast(`Ubicación obtenida (±${Math.round(accuracy)} m). Buscando dirección…`);
        btn.replaceChildren('Dirección…');
        if (ctx) await fillAddress(ctx, lat, lon);
        btn.disabled = false; idle();
      }, (e) => { btn.disabled = false; idle(); toast(e.code === 1 ? 'Permite la ubicación al navegador para usar el GPS' : 'No se pudo obtener la ubicación: ' + e.message); },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
    },
  }, icon('pin'), 'GPS');
  return h('div', { class: 'row' }, inp, btn);
}

// Dictado por voz (Chrome Android/PC, Edge y Safari iOS). Si no hay, queda el dictado del teclado.
// Rápido: el texto aparece mientras hablas (resultados parciales) y sigue escuchando hasta pulsar parar.
// (El modo "en el dispositivo" de Chrome se probó y se descartó: en algunas versiones cuelga la pestaña.)
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const IS_ANDROID = /Android/i.test(navigator.userAgent);
function cap(t, prev) {
  t = t.trim();
  if (!t) return '';
  return (!prev.trim() || /[.!?]\s*$/.test(prev)) ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

function micButton(ta, onText) {
  if (!SR) return null;
  let rec = null, active = false, base = '', finals = '';
  const live = h('div', { class: 'interim', 'aria-live': 'polite' });
  const write = (interim) => {
    const txt = [base.trimEnd(), finals.trim()].filter(Boolean).join(' ');
    ta.value = interim ? [txt, interim.trim()].filter(Boolean).join(' ') : txt;
    live.textContent = interim ? 'Escuchando…' : '';
  };
  const commit = () => { onText(ta.value); };
  const stop = () => { active = false; try { rec && rec.stop(); } catch { /* */ } };

  function begin() {
    rec = new SR();
    rec.lang = speechLang(); // se dicta en el idioma elegido en la app
    rec.interimResults = true;       // texto al instante mientras hablas
    rec.maxAlternatives = 1;
    // En Android el modo continuo repite frases: se usan tramos cortos que se encadenan solos
    rec.continuous = !IS_ANDROID;
    let segFinal = '';
    rec.onresult = (e) => {
      let interim = '';
      segFinal = '';
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) segFinal += t; else interim += t;
      }
      if (!rec.continuous) {
        write(cap(interim || segFinal, [base, finals].join(' ')));
        if (segFinal && !interim) { finals = [finals, cap(segFinal, [base, finals].join(' '))].filter(Boolean).join(' '); segFinal = ''; write(''); commit(); }
      } else {
        // Continuo: e.results contiene toda la sesión
        let all = '';
        for (let i = 0; i < e.results.length; i++) if (e.results[i].isFinal) all += e.results[i][0].transcript;
        finals = cap(all, base);
        write(interim ? cap(interim, [base, finals].join(' ')) : '');
        if (!interim) commit();
      }
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      active = false;
      toast(e.error === 'not-allowed' ? 'Permite el micrófono para dictar' : e.error === 'network' ? 'Dictado: sin conexión' : 'Dictado: ' + e.error);
    };
    rec.onend = () => {
      // Sigue escuchando hasta que se pulse parar (el navegador corta solo tras un silencio o en cada frase en Android)
      if (active) { base = ta.value; finals = ''; begin(); return; }
      rec = null; write(''); commit();
      btn.classList.remove('on'); btn.replaceChildren(icon('mic', { size: 18 })); btn.title = 'Dictar';
    };
    try { rec.start(); } catch { /* ya iniciado */ }
  }

  const btn = h('button', {
    type: 'button', class: 'mic', title: 'Dictar', 'aria-label': 'Dictar',
    onclick: () => {
      if (active) { stop(); return; }
      active = true; base = ta.value; finals = '';
      btn.classList.add('on'); btn.replaceChildren(icon('stop', { size: 16 })); btn.title = 'Parar';
      begin();
    },
  }, icon('mic', { size: 18 }));
  btn._live = live;
  return btn;
}

// ---------------------------------------------------------------------
// Antena Starlink + montura filtrada
// ---------------------------------------------------------------------
export function mountsFor(catalog, antennaName) {
  const fam = catalog.find((c) => c.kind === 'antenna' && c.name === antennaName)?.family;
  return catalog.filter((c) => c.kind === 'mount' && c.active && (!fam || c.compat.includes(fam)));
}

// ---------------------------------------------------------------------
// Antenas fuera de Starlink/Peplink (Intellian, Cobham SeaTel, KVH…):
// el catálogo es enorme, así que el técnico escribe marca, modelo, diámetro,
// banda y tipo, y lista los accesorios/dispositivos que usa con ella.
// ---------------------------------------------------------------------
const ANT_BRANDS = ['Intellian', 'Cobham SeaTel', 'Cobham Sailor', 'KVH', 'Kymeta', 'Hughes', 'Gilat', 'Viasat', 'ThinKom', 'Hanwha Phasor', 'Prodelin', 'Skyware', 'Channel Master', 'Jonsa', 'Orbit', 'Avl', 'Gigasat', 'Norsat', 'Eutelsat OneWeb'];
const PART_BRANDS = ['iDirect', 'Comtech', 'Newtec', 'Hughes', 'Gilat', 'Intellian', 'Cobham SeaTel', 'KVH', 'Norsat', 'Actox', 'SMW', 'Kratos', 'NJRC', 'Agilis', 'Peplink', 'Cisco', 'Ubiquiti', 'MikroTik', 'Times Microwave', 'Belden', 'Phihong'];
let dlSeq = 0;
const datalist = (items) => { const id = `dl${++dlSeq}`; return [id, h('datalist', { id }, items.map((x) => h('option', { value: x })))]; };
const sub = (label, ...kids) => h('div', {}, h('div', { class: 'sublabel' }, label), ...kids);
const optSel = (list, value, ro, onPick) => h('select', { disabled: ro, onchange: (e) => onPick(e.target.value) },
  h('option', { value: '' }, '— Elegir —'), list.map((x) => h('option', { value: x.v, selected: x.v === value }, x.es)));

// ---------------------------------------------------------------------
// v2.11 — «Otro» con varios valores personalizados (Requerimiento 01, mejora 2)
// ---------------------------------------------------------------------
/**
 * Lista de valores personalizados: cada valor se edita o se quita por separado y se añaden con «+ Añadir otro».
 * Se redibuja a sí misma (sin redibujar el paso) para no perder el foco mientras se escribe.
 * delInfo(valor) → contexto del aviso de eliminación.
 */
export function customListEditor({ list: list0, ro, predefined = [], onChange, delInfo, placeholder = 'Escribe el valor' }) {
  let list = [...list0];
  const box = h('div', { class: 'mo-list' });
  const save = () => onChange([...list]);
  const tryAdd = (inp, quiet) => {
    if (!inp?.isConnected) return; // el campo ya se redibujó (p. ej. «change» tras Intro)
    if (!normVal(inp.value)) { if (!quiet) inp.focus(); return; }
    const res = addUnique(list, inp.value, predefined);
    if (res.error) { toast(res.error); return; }
    inp.value = ''; // vacío antes de redibujar: un «change» tardío no lo vuelve a añadir
    list = res.list; save(); draw(); box.querySelector('.mo-add input')?.focus();
  };
  function draw() {
    box.replaceChildren(
      ...list.map((v, i) => h('div', { class: 'mo-item' },
        h('input', { value: v, disabled: ro, autocomplete: 'off', 'aria-label': `Valor personalizado ${i + 1}`,
          onchange: (e) => {
            const nv = normVal(e.target.value);
            const others = list.filter((_, j) => j !== i);
            if (!nv) { toast('El valor no puede quedar vacío: usa la papelera para quitarlo'); e.target.value = list[i]; return; }
            if (others.some((x) => sameVal(x, nv))) { toast(`«${nv}» ya está en la lista`); e.target.value = list[i]; return; }
            list[i] = nv; e.target.value = nv; save();
          } }),
        ro ? null : h('button', { type: 'button', class: 'btn small danger', title: 'Quitar', 'aria-label': `Quitar ${v}`,
          onclick: async () => {
            if (!(await confirmDelete({ ...(delInfo ? delInfo(v) : {}), value: v, consequence: 'se eliminará este valor personalizado; el resto de valores se conserva.' }))) return;
            list = list.filter((x) => x !== v); save(); draw();
          } }, icon('trash', { size: 16 })))),
      ro ? null : h('div', { class: 'mo-add' },
        h('input', { placeholder, autocomplete: 'off',
          onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); tryAdd(e.target); } },
          // al salir del campo con texto escrito se añade solo: no se pierde lo tecleado
          onchange: (e) => tryAdd(e.target, true) }),
        h('button', { type: 'button', class: 'btn small', onclick: (e) => tryAdd(e.currentTarget.previousSibling) }, icon('plus', { size: 16 }), 'Añadir otro')));
  }
  draw();
  return box;
}

/**
 * Desplegable de una opción con «Otro…»: al elegirlo aparece la lista de valores personalizados.
 * Guarda { [key]: otherValue, [key+'Custom']: [...], [key+'Other']: 'A / B' } (ver multi.js).
 */
export function otherSelect({ obj, key, options, ro, onPatch, delInfo, otherValue = '__other', empty = true, placeholder, disabled }) {
  const value = obj?.[key] ?? '';
  const sel = h('select', { disabled: ro || disabled, onchange: (e) => onPatch({ [key]: e.target.value }, true) },
    empty ? h('option', { value: '' }, '— Elegir —') : null,
    options.map((o) => h('option', { value: o.v, selected: o.v === value }, o.es)),
    h('option', { value: otherValue, selected: value === otherValue }, 'Otro…'));
  return h('div', {}, sel,
    value === otherValue ? customListEditor({ list: customOf(obj, key), ro, predefined: options, placeholder,
      onChange: (list) => onPatch(customPatch(key, list), false), delInfo }) : null);
}

const openBands = new Set(); // tarjetas con «+ Otro» abierto en Banda (solo pantalla)
/** Banda de frecuencia multivalor: opciones (Ku, Ka…) combinables con valores personalizados. */
export function bandPicker({ obj, ro, onPatch, delInfo, uiKey }) {
  const { values, custom } = bandsOf(obj);
  const open = custom.length > 0 || openBands.has(uiKey);
  const toggle = (v) => onPatch(bandPatch(values.includes(v) ? values.filter((x) => x !== v) : [...values, v], custom), true);
  // valores de informes antiguos que no son opciones de la lista se muestran también
  const extra = values.filter((v) => !OPT.antBand.some((o) => o.v === v)).map((v) => ({ v, es: v }));
  return h('div', {},
    h('div', { class: 'chips mo-chips' },
      [...OPT.antBand, ...extra].map((o) => h('button', { type: 'button', class: `chip ${values.includes(o.v) ? 'on' : ''}`, disabled: ro, onclick: () => toggle(o.v) },
        values.includes(o.v) ? '✓ ' : '', o.es)),
      ro ? null : h('button', { type: 'button', class: `chip ${open ? 'on' : ''}`, disabled: ro || custom.length > 0,
        title: custom.length ? 'Quita los valores personalizados para cerrar' : '',
        onclick: () => { if (open) openBands.delete(uiKey); else openBands.add(uiKey); onPatch({}, true); } }, '+ Otro')),
    open ? customListEditor({ list: custom, ro, predefined: OPT.antBand, placeholder: 'Ej. X-Band',
      onChange: (list) => onPatch(bandPatch(values, list), false), delInfo }) : null);
}

/** Marca, modelo, diámetro, banda y tipo de una antena "libre". `mk` = clave donde se guarda el modelo. */
function satAntennaFields(v, mk, catalogModels, ro, set, dc = () => ({}), uiKey = '') {
  const [bId, bList] = datalist(ANT_BRANDS);
  const [mId, mList] = datalist(catalogModels);
  return h('div', { class: 'sat-ant' },
    h('div', { class: 'grid3' },
      sub('Marca', h('input', { list: bId, placeholder: 'Ej. Intellian, Cobham SeaTel…', value: v.brand || '', disabled: ro, autocomplete: 'off', oninput: (e) => set({ brand: e.target.value }, false) }), bList),
      sub('Modelo', h('input', { list: mId, placeholder: 'Ej. v240MT, 4009…', value: v[mk] || '', disabled: ro, autocomplete: 'off', oninput: (e) => set({ [mk]: e.target.value }, false) }), mList),
      sub('Diámetro', h('div', { class: 'row nowrap' },
        h('input', { type: 'text', inputmode: 'decimal', placeholder: 'Ej. 1,2', value: v.diameter || '', disabled: ro, style: 'flex:1;min-width:0', oninput: (e) => set({ diameter: e.target.value }, false) }),
        h('select', { disabled: ro, style: 'width:auto', onchange: (e) => set({ dunit: e.target.value }, false) },
          OPT.antUnit.map((x) => h('option', { value: x.v, selected: x.v === (v.dunit || 'm') }, x.es)))))),
    h('div', { class: 'grid2 mt' },
      sub('Banda', bandPicker({ obj: v, ro, onPatch: set, uiKey, delInfo: () => dc({ field: 'Banda de frecuencia' }) })),
      sub('Tipo de antena', otherSelect({ obj: v, key: 'antType', options: OPT.antType, ro, onPatch: set, placeholder: 'Ej. Antena de seguimiento', delInfo: () => dc({ field: 'Tipo de antena' }) }))));
}

/** Lista "Accesorios y dispositivos usados": módem, BUC, LNB, cables, piezas… aunque no estén en el catálogo. */
function partsEditor(parts0, ro, onChange0, opts = {}) {
  let parts = parts0 || [];
  const onChange = (nv, re) => { parts = nv; onChange0(nv, re); };
  const setP = (id, patch, re) => onChange(parts.map((p) => (p.id === id ? { ...p, ...patch } : p)), re);
  const [bId, bList] = datalist(PART_BRANDS);
  const label = (t) => OPT.partType.find((x) => x.v === t)?.es || t;
  return h('div', { class: 'parts' },
    opts.noTitle ? null : h('div', { class: 'parts-head' }, h('b', {}, 'Accesorios y dispositivos usados'),
      h('span', { class: 'muted small' }, opts.hint || 'Todo lo que se usa con esta antena, aunque no esté en el catálogo')),
    bList,
    parts0.map((p, i) => h('div', { class: 'part' },
      h('div', { class: 'part-head' },
        h('select', { class: 'part-type', disabled: ro, onchange: (e) => setP(p.id, { type: e.target.value }, true) },
          OPT.partType.map((x) => h('option', { value: x.v, selected: x.v === p.type }, x.es))),
        p.type === 'Other' ? h('input', { class: 'part-what', placeholder: '¿Qué es?', value: p.typeOther || '', disabled: ro, oninput: (e) => setP(p.id, { typeOther: e.target.value }, false) }) : h('span', { class: 'grow' }),
        ro ? null : h('button', { type: 'button', class: 'btn small danger', title: 'Quitar', onclick: async () => {
          const cur = parts.find((x) => x.id === p.id) || p;
          if (!(await confirmDelete({ ...(opts.dc ? opts.dc() : {}), field: 'Accesorios y dispositivos usados', value: [label(cur.type === 'Other' ? (cur.typeOther || 'Other') : cur.type), cur.brand, cur.model, cur.serial && `S/N ${cur.serial}`].filter(Boolean).join(' · '),
            consequence: 'se eliminará este accesorio de la antena; los demás accesorios se conservan.' }))) return;
          onChange(parts.filter((x) => x.id !== p.id), true);
        } }, icon('trash', { size: 16 }))),
      h('div', { class: 'grid4' },
        sub('Marca', h('input', { list: bId, value: p.brand || '', disabled: ro, autocomplete: 'off', placeholder: 'Ej. iDirect', oninput: (e) => setP(p.id, { brand: e.target.value }, false) })),
        sub('Modelo', h('input', { value: p.model || '', disabled: ro, autocomplete: 'off', placeholder: 'Ej. X7', oninput: (e) => setP(p.id, { model: e.target.value }, false) })),
        sub('Nº de serie (S/N)', h('input', { value: p.serial || '', disabled: ro, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', oninput: (e) => setP(p.id, { serial: e.target.value }, false) })),
        sub('Cantidad', h('input', { type: 'number', min: 1, inputmode: 'numeric', value: p.qty || 1, disabled: ro, oninput: (e) => setP(p.id, { qty: Number(e.target.value) || 1 }, false) }))),
      h('input', { class: 'mt', placeholder: 'Notas (opcional)', value: p.notes || '', disabled: ro, oninput: (e) => setP(p.id, { notes: e.target.value }, false) }))),
    ro ? null : h('div', { class: 'chips' },
      OPT.partType.map((x) => h('button', { type: 'button', class: 'chip add', onclick: () => onChange([...parts, { id: uid(), type: x.v, qty: 1 }], true) }, `+ ${x.es}`))));
}

// Sistemas de antena admitidos (además de Starlink). '__other' = el técnico lo escribe a mano.
export const SYSTEMS = ['Starlink', 'OneWeb', 'VSAT', 'TVRO'];
export const systemName = (v) => (v?.system === '__other' ? (v.systemOther || '').trim() : v?.system || 'Starlink');

function antennaMount(catalog, value0, ro, onChange0, dc = () => ({})) {
  let value = value0;
  const onChange = (nv, re) => { value = nv; onChange0(nv, re); };
  const system = value.system || 'Starlink';
  const starlink = system === 'Starlink';
  const uiKey = value.id || 'main';
  // Cambiar de sistema reinicia montura (y el modelo si se entra o sale de Starlink); los valores personalizados del sistema se conservan
  const sysSel = h('div', {}, h('div', { class: 'sublabel' }, 'Sistema'),
    otherSelect({ obj: value, key: 'system', options: SYSTEMS.map((x) => ({ v: x, es: x })), empty: false, ro, placeholder: 'Escribe qué sistema o tecnología es',
      delInfo: () => dc({ field: 'Sistema' }),
      onPatch: (p, re) => onChange('system' in p ? { ...value, ...p, antenna: p.system === 'Starlink' || system === 'Starlink' ? '' : value.antenna, mount: '', mountOther: '', mountCustom: [] } : { ...value, ...p }, re) }));
  if (starlink) {
    const antennas = catalog.filter((c) => c.kind === 'antenna' && c.manufacturer === 'Starlink' && (c.active || c.name === value.antenna));
    const mounts = mountsFor(catalog, value.antenna === '__other' ? '' : value.antenna || '');
    return h('div', { class: 'grid3' }, sysSel,
      h('div', {}, h('div', { class: 'sublabel' }, 'Modelo de antena'),
        otherSelect({ obj: value, key: 'antenna', options: antennas.map((a) => ({ v: a.name, es: a.name })), ro, placeholder: 'Modelo que no está en la lista',
          delInfo: () => dc({ field: 'Modelo de antena' }),
          onPatch: (p, re) => onChange('antenna' in p ? { ...value, ...p, system: 'Starlink', mount: '' } : { ...value, ...p }, re) })),
      h('div', {}, h('div', { class: 'sublabel' }, 'Montura'),
        otherSelect({ obj: value, key: 'mount', options: mounts.map((m) => ({ v: m.name, es: m.name })), ro, disabled: !value.antenna, placeholder: 'Montura o soporte',
          delInfo: () => dc({ field: 'Montura' }), onPatch: (p, re) => onChange({ ...value, ...p }, re) })));
  }
  // OneWeb, VSAT, TVRO u otro: el técnico escribe marca, modelo, diámetro… (el catálogo solo sugiere)
  const models = catalog.filter((c) => c.kind === 'antenna' && c.manufacturer === system && c.active).map((c) => c.name);
  const patch = (p, re) => onChange({ ...value, ...p }, re);
  return h('div', { class: 'stack' },
    h('div', { class: 'grid3' }, sysSel,
      sub('Montura', h('input', { placeholder: 'Tipo de montura o soporte', value: value.mountOther || '', disabled: ro, oninput: (e) => patch({ mount: e.target.value ? '__other' : '', mountOther: e.target.value }, false) }))),
    satAntennaFields(value, 'antenna', models, ro, patch, dc, uiKey),
    partsEditor(value.parts || [], ro, (parts, re) => patch({ parts }, re), { dc }));
}

// ---------------------------------------------------------------------
// Equipos: Fabricante → Tipo → Modelo → Nº serie (+ montura si es antena)
// ---------------------------------------------------------------------
const KIND_LABEL = { antenna: 'Antena', router: 'Router / módem', cable: 'Cable', accessory: 'Accesorio', sim: 'Tarjeta SIM' };
const ALLK = ['antenna', 'router', 'cable', 'accessory'];
const KINDS_BY_MAN = { Starlink: ALLK, Peplink: ['router', 'accessory'], OneWeb: ALLK, VSAT: ALLK, TVRO: ALLK, SIM: ['sim'], Other: ALLK };
const FREE_MAN = ['OneWeb', 'VSAT', 'TVRO', 'Other'];

const CARD_TITLE = { antenna: 'Antena', router: 'Router', cable: 'Cable', accessory: 'Accesorio', sim: 'Tarjeta SIM' };

function equipmentEditor(catalog, rows0, ro, onChange0, dc = () => ({}), ctx = null, fkey = 'equipment') {
  let rows = rows0;
  const onChange = (nv, re) => { rows = nv; onChange0(nv, re); };
  const setRow = (id, patch, re) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)), re);
  const add = (manufacturer, kind) => onChange([...rows, { id: uid(), manufacturer, kind, model: '' }], true);
  // "Otra igual": mismo modelo y montura, sin números de serie (para 2ª, 3ª antena…)
  const clone = (r) => {
    const i = rows.findIndex((x) => x.id === r.id);
    const copy = { id: uid(), manufacturer: r.manufacturer, manufacturerOther: r.manufacturerOther, manufacturerCustom: r.manufacturerCustom, kind: r.kind, model: r.model, modelOther: r.modelOther, modelCustom: r.modelCustom,
      mount: r.mount, mountOther: r.mountOther, mountCustom: r.mountCustom,
      brand: r.brand, diameter: r.diameter, dunit: r.dunit, band: r.band, bands: r.bands, bandCustom: r.bandCustom, bandOther: r.bandOther,
      antType: r.antType, antTypeOther: r.antTypeOther, antTypeCustom: r.antTypeCustom,
      parts: r.parts ? r.parts.map((p) => ({ ...p, id: uid(), serial: '' })) : undefined };
    onChange([...rows.slice(0, i + 1), copy, ...rows.slice(i + 1)], true);
  };
  const countBy = {};
  const serialInput = (r, label, key, placeholder, mode) => h('div', {}, h('div', { class: 'sublabel' }, label),
    h('input', { value: r[key] || '', disabled: ro, inputmode: mode, placeholder, autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false',
      oninput: (e) => setRow(r.id, { [key]: e.target.value }, false) }));
  return h('div', { class: 'stack' },
    rows0.map((r) => {
      const models = catalog.filter((c) => c.kind === r.kind && ((r.manufacturer === 'Other' && r.kind !== 'antenna') || c.manufacturer === r.manufacturer) && (c.active || c.name === r.model));
      const starlinkAnt = r.kind === 'antenna' && r.manufacturer === 'Starlink';
      const mounts = starlinkAnt ? mountsFor(catalog, r.model) : [];
      const manName = r.manufacturer === 'Other' ? (r.manufacturerOther || '') : r.manufacturer;
      const tKey = ['router', 'antenna'].includes(r.kind) ? `${manName} ${r.kind}` : r.kind;
      countBy[tKey] = (countBy[tKey] || 0) + 1;
      const title = ['router', 'antenna'].includes(r.kind) ? [CARD_TITLE[r.kind], manName].filter(Boolean) : [CARD_TITLE[r.kind] || 'Equipo'];
      // Fuera de Starlink/Peplink: antena escrita a mano + accesorios/dispositivos usados
      const freeAnt = r.kind === 'antenna' && FREE_MAN.includes(r.manufacturer);
      const freeAcc = r.kind === 'accessory' && FREE_MAN.includes(r.manufacturer);
      const freeSet = (p, re) => setRow(r.id, 'modelOther' in p ? { ...p, model: p.modelOther ? '__other' : '' } : p, re);
      const eqLabel = `${title[0]}${title[1] ? ` ${title[1]}` : ''} ${countBy[tKey]}`;
      const dcE = (x = {}) => dc({ equipment: eqLabel, ...x });
      const partsBox = (hint) => partsEditor(r.parts || [], ro, (parts, re) => setRow(r.id, { parts }, re), { hint, dc: dcE });
      const removeRow = async () => {
        const cur = rows.find((x) => x.id === r.id) || r;
        const model = oneValue(cur, 'model') || (cur.modelOther ?? '');
        const deps = [];
        if (cur.parts?.length) deps.push(`${cur.parts.length} accesorio(s) o dispositivo(s) de este equipo`);
        const tests = ctx?.data?.sl_tests?.[cur.id];
        if (cur.kind === 'antenna' && tests && Object.values(tests).some((x) => x !== '' && x != null)) deps.push('Los resultados de pruebas de esta antena');
        const ph = await elementPhotoDeps(ctx, cur.id);
        deps.push(...ph.text);
        if (!(await confirmDelete({ ...dcE(), value: [model, cur.serial && `S/N ${cur.serial}`, cur.kit && `Kit ${cur.kit}`].filter(Boolean).join(' · ') || eqLabel,
          dependents: deps, consequence: 'se eliminará este equipo con toda su configuración; el resto de equipos se conserva.' }))) return;
        await releaseElementPhotos(ph);
        onChange(rows.filter((x) => x.id !== r.id), true);
        if (deps.length && tests && ctx) { const t = { ...ctx.data.sl_tests }; delete t[cur.id]; ctx.set('sl_tests', t, false); }
      };
      return h('div', { class: 'card eq' },
        h('div', { class: 'eq-head' }, h('span', {}, title[0], title[1] ? ` ${title[1]}` : '', ` ${countBy[tKey]}`),
          ro ? null : h('div', { class: 'row' },
            ['antenna', 'router', 'sim'].includes(r.kind) ? h('button', { type: 'button', class: 'btn small', title: 'Añadir otro igual', onclick: () => clone(r) }, icon('plus', { size: 16 }), 'Otra igual') : null,
            h('button', { type: 'button', class: 'btn small danger', title: 'Quitar', onclick: removeRow }, icon('trash', { size: 16 })))),
        h('div', { class: 'grid3' },
          h('div', {}, h('div', { class: 'sublabel' }, 'Fabricante'),
            otherSelect({ obj: r, key: 'manufacturer', otherValue: 'Other', empty: false, ro, placeholder: 'Marca o sistema',
              options: Object.keys(KINDS_BY_MAN).filter((m) => m !== 'Other').map((m) => ({ v: m, es: m })),
              delInfo: () => dcE({ field: 'Fabricante' }),
              onPatch: (p, re) => setRow(r.id, 'manufacturer' in p ? { ...p, kind: KINDS_BY_MAN[p.manufacturer][0], model: '' } : p, re) })),
          h('div', {}, h('div', { class: 'sublabel' }, 'Tipo'),
            h('select', { disabled: ro, onchange: (e) => setRow(r.id, { kind: e.target.value, model: '' }, true) },
              KINDS_BY_MAN[r.manufacturer].map((k) => h('option', { value: k, selected: k === r.kind }, KIND_LABEL[k])))),
          freeAnt || freeAcc ? null : h('div', {}, h('div', { class: 'sublabel' }, 'Modelo'),
            // sin modelos en el catálogo (OneWeb, VSAT, TVRO, otro…): se escribe a mano
            models.length || !FREE_MAN.includes(r.manufacturer)
              ? otherSelect({ obj: r, key: 'model', options: models.map((m) => ({ v: m.name, es: m.name })), ro, placeholder: 'Modelo que no está en la lista',
                delInfo: () => dcE({ field: 'Modelo' }),
                onPatch: (p, re) => setRow(r.id, 'model' in p ? { ...p, mount: '' } : p, re) })
              : h('input', { placeholder: 'Marca y modelo', value: r.modelOther || '', disabled: ro, oninput: (e) => setRow(r.id, { model: e.target.value ? '__other' : '', modelOther: e.target.value }, false) }))),
        freeAnt ? satAntennaFields(r, 'modelOther', models.map((m) => m.name), ro, freeSet, dcE, r.id) : null,
        freeAcc ? partsBox('Módems, BUC, LNB, cables, piezas… aunque no estén en el catálogo') : r.kind === 'antenna'
          ? h('div', { class: 'grid3 mt' },
            serialInput(r, 'Nº de serie (S/N)', 'serial', 'Ej. 2DWC…', 'text'),
            starlinkAnt ? serialInput(r, 'Nº de kit', 'kit', 'Ej. KIT4051…', 'text')
              : h('div', {}, h('div', { class: 'sublabel' }, 'Cantidad'), h('input', { type: 'number', min: 1, inputmode: 'numeric', value: r.qty || 1, disabled: ro, oninput: (e) => setRow(r.id, { qty: Number(e.target.value) || 1 }, false) })),
            h('div', {}, h('div', { class: 'sublabel' }, 'Montura'),
              starlinkAnt ? otherSelect({ obj: r, key: 'mount', options: mounts.map((m) => ({ v: m.name, es: m.name })), ro, disabled: !r.model, placeholder: 'Montura o soporte',
                delInfo: () => dcE({ field: 'Montura' }), onPatch: (p, re) => setRow(r.id, p, re) })
                : h('input', { placeholder: 'Tipo de montura o soporte', value: r.mountOther || '', disabled: ro, oninput: (e) => setRow(r.id, { mount: e.target.value ? '__other' : '', mountOther: e.target.value }, false) })))
          : h('div', { class: 'grid2 mt' },
            r.kind === 'sim' ? serialInput(r, 'ICCID', 'serial', '8934…', 'numeric') : serialInput(r, 'Nº de serie (S/N)', 'serial', 'Ej. 1936-…', 'text'),
            h('div', {}, h('div', { class: 'sublabel' }, 'Cantidad'),
              h('input', { type: 'number', min: 1, inputmode: 'numeric', value: r.qty || 1, disabled: ro, oninput: (e) => setRow(r.id, { qty: Number(e.target.value) || 1 }, false) }))),
        h('input', { class: 'mt', placeholder: 'Notas (opcional)', value: r.notes || '', disabled: ro, oninput: (e) => setRow(r.id, { notes: e.target.value }, false) }),
        freeAnt ? partsBox() : null,
        elementPhotos(ctx, r.id, ro, dcE, fkey));
    }),
    ro ? null : h('div', { class: 'chips' },
      h('button', { type: 'button', class: 'chip add', onclick: () => add('Starlink', 'antenna') }, '+ Antena Starlink'),
      h('button', { type: 'button', class: 'chip add', onclick: () => add('VSAT', 'antenna') }, '+ Antena VSAT'),
      h('button', { type: 'button', class: 'chip add', onclick: () => add('TVRO', 'antenna') }, '+ Antena TVRO'),
      h('button', { type: 'button', class: 'chip add', onclick: () => add('OneWeb', 'antenna') }, '+ Antena OneWeb'),
      h('button', { type: 'button', class: 'chip add', onclick: () => add('VSAT', 'accessory') }, '+ Accesorios / dispositivos (módem, BUC, LNB…)'),
      h('button', { type: 'button', class: 'chip add', onclick: () => add('Peplink', 'router') }, '+ Router Peplink'),
      h('button', { type: 'button', class: 'chip add', onclick: () => add('SIM', 'sim') }, '+ SIM'),
      h('button', { type: 'button', class: 'chip add', onclick: () => add('Starlink', 'cable') }, '+ Cable'),
      h('button', { type: 'button', class: 'chip add', onclick: () => add('Starlink', 'accessory') }, '+ Accesorio')));
}

// ---------------------------------------------------------------------
// Pruebas Starlink: un bloque por cada antena añadida en "Equipos"
// ---------------------------------------------------------------------
function antennaTests(ctx, ro) {
  // v2.25: solo las antenas Starlink (y cualquier otra que ya tenga pruebas escritas)
  const els = photoElements('installation', ctx.data);
  const named = (ctx.data.equipment || []).map((e, i) => ({ e, el: els[i] })).filter((x) => x.e.kind === 'antenna');
  const testsOf = (id) => ctx.data.sl_tests?.[id];
  const keep = named.filter((x) => antennaSystem(x.e) === 'Starlink' || (testsOf(x.e.id) && Object.values(testsOf(x.e.id)).some((v) => v !== '' && v != null)));
  const antennas = keep.map((x) => x.e);
  const all = { ...(ctx.data.sl_tests || {}) };
  // Informes antiguos: los campos sueltos pasan a la primera antena
  if (!ctx.data.sl_tests && ['sl_status', 'sl_down', 'sl_up', 'sl_latency', 'sl_obstructions', 'sl_notes'].some((k) => ctx.data[k] != null && ctx.data[k] !== '')) {
    const key = antennas[0]?.id || '_';
    all[key] = { status: ctx.data.sl_status, obstructions: ctx.data.sl_obstructions, down: ctx.data.sl_down, up: ctx.data.sl_up, latency: ctx.data.sl_latency, notes: ctx.data.sl_notes };
  }
  const blocks = antennas.length ? antennas.map((a, i) => ({ key: a.id, title: keep.length > 1 ? elementName(keep[i].el, tr) : `${tr('Antena')} ${i + 1}`, sub: [a.model === '__other' ? a.modelOther : a.model, a.serial && `S/N ${a.serial}`, a.kit && `Kit ${a.kit}`].filter(Boolean).join(' · ') })) : [{ key: '_', title: 'Starlink', sub: 'Añade las antenas en el paso "Equipos" para tener una prueba por antena' }];
  const set = (key, patch, re) => { all[key] = { ...(all[key] || {}), ...patch }; ctx.set('sl_tests', { ...all }, re); };
  const sel = (key, k, opts) => h('select', { disabled: ro, onchange: (e) => set(key, { [k]: e.target.value }, false) },
    h('option', { value: '' }, '— Elegir —'), opts.map((o) => h('option', { value: o.v, selected: (all[key] || {})[k] === o.v }, o.es)));
  const numIn = (key, k, unit) => h('div', {}, h('div', { class: 'sublabel' }, unit),
    h('input', { type: 'number', inputmode: 'decimal', step: 'any', value: (all[key] || {})[k] ?? '', disabled: ro, oninput: (e) => set(key, { [k]: e.target.value === '' ? '' : Number(e.target.value) }, false) }));
  return h('div', { class: 'stack' }, blocks.map((b) => h('div', { class: 'card eq' },
    h('div', { class: 'eq-head' }, h('span', {}, b.title), h('span', { class: 'muted small', style: { fontWeight: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, b.sub)),
    h('div', { class: 'grid2' },
      h('div', {}, h('div', { class: 'sublabel' }, 'Estado'), sel(b.key, 'status', OPT.starlinkStatus)),
      h('div', {}, h('div', { class: 'sublabel' }, 'Obstrucciones'), sel(b.key, 'obstructions', OPT.obstructions))),
    h('div', { class: 'grid3 mt' }, numIn(b.key, 'down', 'Descarga (Mbps)'), numIn(b.key, 'up', 'Subida (Mbps)'), numIn(b.key, 'latency', 'Latencia (ms)')),
    h('div', { class: 'mt' }, richText(h('textarea', { rows: 2, placeholder: 'Notas de esta antena (opcional)', disabled: ro, oninput: (e) => set(b.key, { notes: e.target.value }, false) }, (all[b.key] || {}).notes || ''))))));
}

function segmentsEditor(rows, ro, onChange, dc = () => ({})) {
  const total = rows.reduce((a, s) => a + (Number(s.length) || 0), 0);
  const totalEl = h('strong', {}, `Total: ${total} m`);
  const setRow = (id, patch, re) => {
    const next = rows.map((r) => (r.id === id ? { ...r, ...patch } : r));
    rows = next;
    totalEl.textContent = `Total: ${next.reduce((a, s) => a + (Number(s.length) || 0), 0)} m`;
    onChange(next, re);
  };
  return h('div', { class: 'stack' },
    rows.map((s) => h('div', { class: 'row' },
      h('input', { style: { flex: 3 }, placeholder: 'Tramo (ej. parte superior / tejado)', value: s.desc || '', disabled: ro, oninput: (e) => setRow(s.id, { desc: e.target.value }, false) }),
      h('input', { style: { flex: 1, minWidth: '80px' }, type: 'number', inputmode: 'decimal', placeholder: 'm', value: s.length ?? '', disabled: ro, oninput: (e) => setRow(s.id, { length: e.target.value === '' ? undefined : Number(e.target.value) }, false) }),
      ro ? null : h('button', { type: 'button', class: 'btn danger small', title: 'Quitar', onclick: async () => {
        const cur = rows.find((x) => x.id === s.id) || s;
        const i = rows.findIndex((x) => x.id === s.id);
        if (!(await confirmDelete({ ...dc({ equipmentLabel: 'Tramo', equipment: `Tramo ${i + 1}` }), value: [cur.desc, cur.length != null && cur.length !== '' ? `${cur.length} m` : ''].filter(Boolean).join(' – ') || `Tramo ${i + 1}`,
          consequence: 'se eliminará este tramo y la longitud total se recalculará.' }))) return;
        onChange(rows.filter((x) => x.id !== s.id), true);
      } }, '✕'))),
    h('div', { class: 'row between' },
      ro ? h('span') : h('button', { type: 'button', class: 'chip add', onclick: () => onChange([...rows, { id: uid(), desc: '' }], true) }, '+ Añadir tramo'),
      totalEl));
}

// ---------------------------------------------------------------------
// SURVEY v2.10 — instalación existente, más antenas propuestas y material
// ---------------------------------------------------------------------
const optName = (list, v) => list.find((x) => x.v === v)?.es || v;
const numIn = (value, ro, onNum, attrs = {}) => h('input', { type: 'number', min: 0, inputmode: 'decimal', step: 'any', value: value ?? '', disabled: ro, ...attrs,
  oninput: (e) => onNum(e.target.value === '' ? '' : Number(e.target.value)) });
// Lista editable genérica: tarjetas + "Otra igual" + quitar. `rows` se mantiene al día sin redibujar al escribir.
function listState(rows0, onChange0) {
  const st = { rows: rows0 };
  st.change = (nv, re) => { st.rows = nv; onChange0(nv, re); };
  st.patch = (id, p, re) => st.change(st.rows.map((r) => (r.id === id ? { ...r, ...p } : r)), re);
  st.replace = (id, nv, re) => st.change(st.rows.map((r) => (r.id === id ? nv : r)), re);
  // Quitar una tarjeta pide confirmación con lo que se elimina (info o función que la calcula con la fila actual)
  st.remove = async (id, info) => {
    const cur = st.rows.find((r) => r.id === id);
    if (!cur) return;
    if (info && !(await confirmDelete(typeof info === 'function' ? info(cur) : info))) return false;
    st.change(st.rows.filter((r) => r.id !== id), true);
    return true;
  };
  st.cloneAfter = (r, copy) => { const i = st.rows.findIndex((x) => x.id === r.id); st.change([...st.rows.slice(0, i + 1), copy, ...st.rows.slice(i + 1)], true); };
  return st;
}
const cardHead = (title, ro, onClone, onRemove) => h('div', { class: 'eq-head' }, h('span', {}, ...title),
  ro ? null : h('div', { class: 'row' },
    onClone ? h('button', { type: 'button', class: 'btn small', title: 'Añadir otro igual', onclick: onClone }, icon('plus', { size: 16 }), 'Otra igual') : null,
    h('button', { type: 'button', class: 'btn small danger', title: 'Quitar', onclick: onRemove }, icon('trash', { size: 16 }))));
const REMOVED = ['To be replaced', 'To be replaced – existing mount reused', 'To be replaced – existing mount and cable reused', 'To be removed (no replacement)'];

/** Instalación existente: qué hay (antena, montura, módem…), en qué estado y qué se hará con cada cosa. */
function existingEditor(catalog, rows0, ro, onChange0, dc = () => ({}), ctx = null, fkey = 'existing') {
  const st = listState(rows0, onChange0);
  const [mId, mList] = datalist([...new Set(catalog.filter((c) => c.kind === 'antenna' || c.kind === 'router').map((c) => c.name))]);
  const countBy = {};
  const add = (kind) => st.change([...st.rows, { id: uid(), kind, system: kind === 'Antenna' ? 'Starlink' : '', qty: 1 }], true);
  return h('div', { class: 'stack' }, mList,
    rows0.map((r) => {
      countBy[r.kind] = (countBy[r.kind] || 0) + 1;
      const set = (p, re = false) => st.patch(r.id, p, re);
      const ant = r.kind === 'Antenna';
      const exLabel = `${optName(OPT.existingKind, r.kind || 'Other')} ${countBy[r.kind]} (existente)`;
      const dcX = (x = {}) => dc({ equipment: exLabel, ...x });
      return h('div', { class: 'card eq existing' },
        cardHead([optName(OPT.existingKind, r.kind || 'Other'), ` ${countBy[r.kind]}`, h('span', { class: 'muted small tag' }, 'existente')], ro,
          () => st.cloneAfter(r, { ...r, id: uid(), serial: '' }), async () => {
            const ph = await elementPhotoDeps(ctx, r.id);
            const gone = await st.remove(r.id, (cur) => {
              const reps = (ctx?.data?.antennas_more || []).map((a, i) => (a.replaces === cur.id ? `La antena ${i + 2} dejará de indicar que sustituye a este equipo` : null)).filter(Boolean);
              return { ...dcX(), value: [oneValue(cur, 'system'), cur.model, cur.serial && `S/N ${cur.serial}`].filter(Boolean).join(' · ') || exLabel,
                dependents: [...reps, ...ph.text], consequence: 'se eliminará este equipo de la instalación existente con su estado, acción prevista y notas.' };
            });
            if (gone) await releaseElementPhotos(ph);
          }),
        h('div', { class: 'grid3' },
          sub('Tipo', optSel(OPT.existingKind, r.kind || '', ro, (k) => set({ kind: k }, true))),
          sub('Sistema', otherSelect({ obj: r, key: 'system', options: SYSTEMS.map((x) => ({ v: x, es: x })), ro, placeholder: 'Escribe qué sistema o tecnología es',
            delInfo: () => dcX({ field: 'Sistema' }), onPatch: (p, re) => set(p, re) })),
          sub('Marca y modelo', h('input', { list: mId, placeholder: 'Ej. Hughes HT2000, Starlink V4…', value: r.model || '', disabled: ro, autocomplete: 'off', oninput: (e) => set({ model: e.target.value }) }))),
        h('div', { class: 'grid3 mt' },
          sub('Estado actual', optSel(OPT.existingCond, r.cond || '', ro, (c) => set({ cond: c }))),
          sub('Ubicación', optSel(OPT.location, r.location || '', ro, (l) => set({ location: l }))),
          ant ? sub('Montura actual', h('input', { placeholder: 'Tipo de montura o soporte', value: r.mount || '', disabled: ro, oninput: (e) => set({ mount: e.target.value }) }))
            : sub('Cantidad', numIn(r.qty || 1, ro, (n) => set({ qty: n || 1 }), { min: 1 }))),
        h('div', { class: 'grid2 mt' },
          sub('Qué se hará', optSel(OPT.existingAction, r.action || '', ro, (a) => set({ action: a }, true))),
          REMOVED.includes(r.action) ? sub('Destino del equipo retirado', optSel(OPT.removedDest, r.dest || '', ro, (x) => set({ dest: x }))) : h('span')),
        h('div', { class: 'grid2 mt' },
          sub('Nº de serie (S/N, opcional)', h('input', { value: r.serial || '', disabled: ro, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', oninput: (e) => set({ serial: e.target.value }) })),
          sub('Notas', h('input', { placeholder: 'Opcional', value: r.notes || '', disabled: ro, oninput: (e) => set({ notes: e.target.value }) }))),
        elementPhotos(ctx, r.id, ro, dcX, fkey));
    }),
    ro ? null : h('div', { class: 'chips' },
      h('button', { type: 'button', class: 'chip add', onclick: () => add('Antenna') }, '+ Antena existente'),
      h('button', { type: 'button', class: 'chip add', onclick: () => add('Mount / support') }, '+ Montura existente'),
      h('button', { type: 'button', class: 'chip add', onclick: () => add('Modem / router') }, '+ Módem / router existente'),
      h('button', { type: 'button', class: 'chip add', onclick: () => add('Other') }, '+ Otro equipo existente')));
}

/** Antenas 2, 3… del mismo sitio, cada una con su emplazamiento, montura y función. */
function antennaList(ctx, rows0, ro, onChange0, dc = () => ({})) {
  const st = listState(rows0, onChange0);
  const existingAnts = (ctx.data.existing || []).filter((e) => e.kind === 'Antenna');
  const exLabel = (e, i) => [`${tr('Existente')} ${i + 1}`, e.model].filter(Boolean).join(': ');
  const main = ctx.data.antenna || {};
  const add = (base) => st.change([...st.rows, { id: uid(), system: 'Starlink', qty: 1, ...base }], true);
  const fromMain = () => add({ system: main.system || 'Starlink', systemOther: main.systemOther, systemCustom: main.systemCustom, antenna: main.antenna, antennaOther: main.antennaOther, antennaCustom: main.antennaCustom,
    mount: main.mount, mountOther: main.mountOther, mountCustom: main.mountCustom,
    brand: main.brand, diameter: main.diameter, dunit: main.dunit, band: main.band, bands: main.bands, bandCustom: main.bandCustom, bandOther: main.bandOther,
    antType: main.antType, antTypeOther: main.antTypeOther, antTypeCustom: main.antTypeCustom,
    parts: main.parts ? main.parts.map((p) => ({ ...p, id: uid(), serial: '' })) : undefined, surface: ctx.data.surface !== '__other' ? ctx.data.surface : '' });
  return h('div', { class: 'stack' },
    rows0.map((r, i) => {
      const set = (p, re = false) => st.patch(r.id, p, re);
      const sysName = oneValue(r, 'system') || 'Starlink';
      const dcA = (x = {}) => dc({ equipment: `Antena ${i + 2} · ${sysName}`, ...x });
      const pick = (key, label, options, ph) => otherSelect({ obj: r, key, options, ro, placeholder: ph, delInfo: () => dcA({ field: label }), onPatch: (p, re) => set(p, re) });
      return h('div', { class: 'card eq ant-more' },
        cardHead(['Antena', ` ${i + 2}`, r.qty > 1 ? ` (x${r.qty})` : ''], ro,
          () => st.cloneAfter(r, { ...r, id: uid(), parts: r.parts ? r.parts.map((p) => ({ ...p, id: uid(), serial: '' })) : undefined }),
          () => st.remove(r.id, (cur) => ({ ...dcA(), value: [oneValue(cur, 'system') || 'Starlink', oneValue(cur, 'antenna') || [cur.brand, cur.antenna].filter(Boolean).join(' '), oneValue(cur, 'location')].filter(Boolean).join(' · ') || `Antena ${i + 2}`,
            dependents: cur.parts?.length ? [`${cur.parts.length} accesorio(s) o dispositivo(s) de esta antena`] : [],
            consequence: 'se eliminará esta antena con toda su configuración; las demás antenas se renumerarán.' }))),
        antennaMount(ctx.catalog, r, ro, (nv, re) => st.replace(r.id, nv, re), dcA),
        h('div', { class: 'grid3 mt' },
          sub('Función', pick('role', 'Función', OPT.antRole, 'Ej. Enlace de gestión')),
          existingAnts.length ? sub('Sustituye a', h('select', { disabled: ro, onchange: (e) => set({ replaces: e.target.value }) },
            h('option', { value: '' }, '— Ninguna —'), existingAnts.map((e, j) => h('option', { value: e.id, selected: e.id === r.replaces }, exLabel(e, j))))) : null,
          sub('Cantidad', numIn(r.qty || 1, ro, (n) => set({ qty: n || 1 }), { min: 1, inputmode: 'numeric', step: 1 }))),
        h('div', { class: 'grid3 mt' },
          sub('Emplazamiento', pick('location', 'Emplazamiento', OPT.location, 'Ej. Cubierta del almacén')),
          sub('Tipo de superficie', pick('surface', 'Tipo de superficie', OPT.surface, 'Ej. Panel sándwich')),
          sub('Vista del cielo', optSel(OPT.skyView, r.sky || '', ro, (x) => set({ sky: x })))),
        h('div', { class: 'grid2 mt' },
          sub('Cable estimado (m)', numIn(r.cable_m, ro, (n) => set({ cable_m: n }))),
          sub('Notas', h('input', { placeholder: 'Ubicación exacta, orientación…', value: r.notes || '', disabled: ro, oninput: (e) => set({ notes: e.target.value }) }))),
        // v2.22: como la antena 1
        h('div', { class: 'grid2 mt' }, sub('Sin perforación (preservar estanqueidad)', h('div', { class: 'seg' },
          h('button', { type: 'button', class: r.no_drilling === true ? 'on' : '', disabled: ro, onclick: () => set({ no_drilling: r.no_drilling === true ? null : true }, true) }, 'Sí'),
          h('button', { type: 'button', class: r.no_drilling === false ? 'on' : '', disabled: ro, onclick: () => set({ no_drilling: r.no_drilling === false ? null : false }, true) }, 'No')))));
    }),
    ro ? null : h('div', { class: 'chips' },
      (main.antenna || main.brand) ? h('button', { type: 'button', class: 'chip add', onclick: fromMain }, '+ Otra igual que la antena 1') : null,
      h('button', { type: 'button', class: 'chip add', onclick: () => add({}) }, '+ Añadir antena')));
}

// ---------------------------------------------------------------------
// v2.22: opciones por antena (ver js/units.js). Cada tarjeta pinta los campos de siempre (renderField) sobre los
// valores de su antena; lo que se escribe se guarda en d[f.key][idDeLaAntena].
// ---------------------------------------------------------------------
const cloneIds = (v) => (Array.isArray(v) ? v.map(cloneIds) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'id' ? uid() : cloneIds(x)])) : v);
function perAntenna(f, ctx, ro) {
  const type = ctx.report?.type || (f.units === 'surveyExtra' ? 'survey' : 'installation');
  const units = fieldUnits(type, ctx.data, f);
  let map = { ...(ctx.data[f.key] || {}) };
  const save = (re) => ctx.set(f.key, { ...map }, re);
  const title = (u) => {
    if (u.general) return [h('strong', {}, 'Sistema'), h('span', { class: 'muted small' }, ' · ', 'Añade las antenas en «Equipos» para rellenarlo por antena')];
    if (f.units === 'surveyExtra') {
      const a = u.row || {};
      const name = [oneValue(a, 'system') !== 'Starlink' ? oneValue(a, 'system') : '', oneValue(a, 'antenna') || [a.brand, a.antenna].filter(Boolean).join(' ')].filter(Boolean).join(' ');
      return [h('strong', {}, `${tr('Antena')} ${u.n}`), name ? h('span', { class: 'muted small', 'data-nt': '' }, ` · ${name}`) : null];
    }
    return [h('strong', {}, elementName(u.el, tr)), u.el.sub ? h('span', { class: 'muted small', 'data-nt': '' }, ` · ${u.el.sub}`) : null];
  };
  const cards = units.map((u) => {
    const cur = unitValues(f, ctx.data, u);
    // lo escrito en esta tarjeta; la primera vez que se toca una con valores de antes, se copian al mapa
    const values = { ...cur.values };
    const data = unitData(f, ctx.data, values, u);
    const sub = {
      ...ctx, data, section: `${ctx.section || ''} · ${u.general ? 'Sistema' : f.units === 'surveyExtra' ? `Antena ${u.n}` : elementName(u.el)}`,
      set: (k, val, re = false) => { values[k] = val; data[k] = val; map = { ...map, [u.id]: { ...values } }; save(re); },
    };
    const copy = u.idx > 0 && !ro ? h('button', { type: 'button', class: 'btn small', onclick: async () => {
      if (unitFilled(values) && !(await confirmBox('Se sustituirá lo que ya hay escrito en esta antena. ¿Copiar?', 'Copiar'))) return;
      const first = { ...unitValues(f, ctx.data, units[0]).values };
      delete first.ip; delete first.vs_ip; // la dirección IP es de cada equipo: no se copia
      map = { ...map, [u.id]: cloneIds(first) }; save(true);
    } }, icon('copy', { size: 15 }), `Copiar de ${units[0].general ? 'Sistema' : f.units === 'surveyExtra' ? `${tr('Antena')} ${units[0].n}` : elementName(units[0].el, tr)}`) : null;
    const filled = unitFilled(values);
    return h('details', { class: 'card eq unit-card', open: units.length < 3 || u.idx === 0 || !filled },
      h('summary', { class: 'unit-head' }, h('span', { class: 'unit-title' }, ...title(u)), filled ? h('span', { class: 'badge ok tiny' }, 'Con datos') : null),
      copy && !filled ? h('div', { class: 'row mt' }, copy) : null,
      h('div', { class: 'form-grid mt' }, f.fields.map((sf) => renderField(sf, sub))),
      copy && filled ? h('div', { class: 'row mt' }, copy) : null);
  });
  return h('div', { class: 'stack unit-list' }, cards);
}

/**
 * v2.25: «+ Añadir campo» de una tarjeta de «Equipment details».
 * Ofrece los campos de f.pool que no se ven (los quitados o los de otro tipo: se apuntan en f.moreKey)
 * y «Otro campo», con nombre y valor escritos por el técnico (filas { id, label, value } en f.key).
 */
function customFields(f, ctx, ro) {
  let rows = [...(ctx.data[f.key] || [])];
  const save = (re) => ctx.set(f.key, rows.map((r) => ({ ...r })), re);
  const hidden = f.pool.filter((sf) => sf.type !== 'customFields' && sf.showIf && !sf.showIf(ctx.data));
  const rowEl = (r) => h('div', { class: 'row custom-field' },
    h('input', { style: { flex: 2 }, placeholder: 'Nombre del campo', value: r.label || '', disabled: ro, oninput: (e) => { r.label = e.target.value; save(false); } }),
    h('input', { style: { flex: 3 }, placeholder: 'Valor', value: r.value || '', disabled: ro, oninput: (e) => { r.value = e.target.value; save(false); } }),
    ro ? null : h('button', { type: 'button', class: 'btn small danger', title: 'Quitar', onclick: async () => {
      if ((r.label || r.value) && !(await confirmBox('¿Quitar este campo?', 'Quitar'))) return;
      rows = rows.filter((x) => x.id !== r.id); save(true);
    } }, icon('trash', { size: 16 })));
  const add = ro ? null : h('select', { class: 'add-field', onchange: (e) => {
    const v = e.target.value; e.target.value = '';
    if (v === '__custom') { rows = [...rows, { id: uid(), label: '', value: '' }]; save(true); }
    else if (v) ctx.set(f.moreKey, [...new Set([...(ctx.data[f.moreKey] || []), v])], true);
  } },
  h('option', { value: '' }, '+ Añadir campo'),
  hidden.map((sf) => h('option', { value: sf.key }, sf.labelFor ? sf.labelFor(ctx.data) : sf.label)),
  h('option', { value: '__custom' }, 'Otro campo (escribe el nombre)'));
  if (ro && !rows.length) return null;
  return h('div', { class: 'field full', 'data-key': f.key }, rows.length ? h('label', { class: 'label' }, f.label) : null, h('div', { class: 'stack' }, rows.map(rowEl)), add);
}

/** Lista de material con cantidades: lo que se deja en el sitio (mode 'left') o lo que hay que aprovisionar ('supply'). */
const QUICK_MAT = ['Antenna', 'Mount / support', 'Ballast / blocks', 'Mast / pole', 'Router / modem', 'Cable', 'Conduit / trunking', 'Other'];
const MAT_CATALOG = { Antenna: ['antenna'], 'Mount / support': ['mount'], 'Router / modem': ['router'], Cable: ['cable'] };
function materialList(catalog, rows0, mode, ro, onChange0, dc = () => ({})) {
  const st = listState(rows0, onChange0);
  const left = mode === 'left';
  const lists = {};
  const listFor = (type) => {
    const kinds = MAT_CATALOG[type] || ['accessory'];
    const key = kinds.join();
    if (!lists[key]) lists[key] = datalist([...new Set(catalog.filter((c) => kinds.includes(c.kind) && c.active).map((c) => c.name))]);
    return lists[key][0];
  };
  const rowsEl = rows0.map((r) => {
    const set = (p, re = false) => st.patch(r.id, p, re);
    return h('div', { class: 'part mat' },
      h('div', { class: 'part-head' },
        h('select', { class: 'part-type', disabled: ro, onchange: (e) => set({ type: e.target.value }, true) },
          OPT.matType.map((x) => h('option', { value: x.v, selected: x.v === r.type }, x.es))),
        r.type === 'Other' ? h('input', { class: 'part-what', placeholder: '¿Qué es?', value: r.typeOther || '', disabled: ro, oninput: (e) => set({ typeOther: e.target.value }) }) : h('span', { class: 'grow' }),
        ro ? null : h('button', { type: 'button', class: 'btn small', title: 'Añadir otro igual', onclick: () => st.cloneAfter(r, { ...r, id: uid(), serial: '' }) }, icon('plus', { size: 16 })),
        ro ? null : h('button', { type: 'button', class: 'btn small danger', title: 'Quitar', onclick: () => st.remove(r.id, (cur) => {
          const i = st.rows.findIndex((x) => x.id === cur.id);
          const u = OPT.matUnit.find((x) => x.v === (cur.unit || 'pcs'))?.es || cur.unit;
          return { ...dc({ equipmentLabel: 'Línea', equipment: `Línea ${i + 1}` }), value: [cur.type === 'Other' ? (cur.typeOther || 'Otro') : optName(OPT.matType, cur.type), cur.desc, cur.qty != null && cur.qty !== '' ? `${cur.qty} ${u}` : ''].filter(Boolean).join(' · '),
            consequence: 'se eliminará esta línea de material con su cantidad; las demás líneas se conservan.' };
        }) }, icon('trash', { size: 16 }))),
      h('div', { class: 'grid4' },
        sub('Descripción / modelo', h('input', { list: listFor(r.type), placeholder: 'Marca, modelo o descripción', value: r.desc || '', disabled: ro, autocomplete: 'off', oninput: (e) => set({ desc: e.target.value }) })),
        left ? sub('Estado', optSel(OPT.matCond, r.cond || '', ro, (x) => set({ cond: x })))
          : sub('Notas', h('input', { placeholder: 'Opcional', value: r.notes || '', disabled: ro, oninput: (e) => set({ notes: e.target.value }) })),
        sub('Unidad', h('select', { disabled: ro, onchange: (e) => set({ unit: e.target.value }) },
          OPT.matUnit.map((x) => h('option', { value: x.v, selected: x.v === (r.unit || 'pcs') }, x.es)))),
        sub('Cantidad', numIn(r.qty ?? 1, ro, (n) => set({ qty: n }), { min: 0 }))),
      left ? h('div', { class: 'grid2 mt' },
        sub('Nº de serie (S/N, opcional)', h('input', { value: r.serial || '', disabled: ro, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', oninput: (e) => set({ serial: e.target.value }) })),
        sub('Notas', h('input', { placeholder: 'Opcional', value: r.notes || '', disabled: ro, oninput: (e) => set({ notes: e.target.value }) }))) : null);
  });
  return h('div', { class: 'parts mat-list' },
    Object.values(lists).map(([, el]) => el),
    rows0.length ? null : h('div', { class: 'muted small' }, left ? 'Pulsa lo que dejas: se añade una línea con su cantidad.' : 'Opcional: añade líneas con cantidades exactas.'),
    rowsEl,
    ro ? null : h('div', { class: 'chips' },
      // Botones rápidos para lo más habitual; el resto se elige en la lista "Tipo" de cada línea
      OPT.matType.filter((x) => QUICK_MAT.includes(x.v)).map((x) => h('button', { type: 'button', class: 'chip add', onclick: () => st.change([...st.rows, { id: uid(), type: x.v, qty: 1, unit: ['Cable', 'Conduit / trunking'].includes(x.v) ? 'm' : 'pcs' }], true) }, x.v === 'Other' ? '+ Otro…' : `+ ${x.es}`))));
}

// ---------------------------------------------------------------------
// Diario del trabajo (v2.13): un día por tarjeta, horas por persona. Solo interno.
// ---------------------------------------------------------------------
function workLog(ctx, rows0, roAll, onChange0, dc = () => ({})) {
  let rows = rows0;
  // v2.19: cada apunte es de quien lo escribió (los de antes, sin autor, son generales)
  const me = state.user?.id || '';
  const boss = !!(ctx.report && manages(ctx.report));
  const fmtAt = (iso) => { const t = new Date(iso); return Number.isNaN(+t) ? '' : t.toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const persons = logPeople(ctx.data, ctx.people);
  const nameOf = (key) => persons.find((p) => p.key === key)?.name || key;
  const kindEs = (v) => LOG_KIND.find((k) => k.v === v)?.es || v;
  const day = (iso) => {
    if (!iso) return 'Sin fecha';
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  };
  const totalsEl = h('div', {});
  // Totales y avisos: se recalculan al escribir horas sin redibujar el formulario
  const drawTotals = () => {
    const t = logTotals(rows);
    const warns = logWarnings(rows, persons.map((p) => p.key));
    // replaceChildren escribe «null» como texto: solo se pasan los bloques que existen
    totalsEl.replaceChildren(...[
      t.total ? h('div', { class: 'info-box' },
        h('strong', {}, `Total: ${fmtHours(t.total)} h`),
        h('div', { class: 'small mt' }, Object.entries(t.byPerson).map(([k, p]) => h('div', {},
          h('span', { 'data-nt': '' }, nameOf(k)), `: ${fmtHours(p.total)} h`,
          Object.keys(p.byKind).length > 1 ? ` (${Object.entries(p.byKind).map(([kk, n]) => `${tr(kindEs(kk))} ${fmtHours(n)} h`).join(' · ')})` : '')))) : null,
      warns.length ? h('div', { class: 'warn' }, h('strong', {}, 'Revisa el diario'), h('ul', {}, warns.slice(0, 12).map((w) => h('li', {},
        w.type === 'gap' ? `${day(w.date)}: ${nameOf(w.key)} no tiene horas y otra persona sí`
          : w.type === 'over' ? `${day(w.date)}: ${nameOf(w.key)} tiene más de 24 h`
            : 'Hay horas en un día sin fecha')))) : null].filter(Boolean));
  };
  const onChange = (nv, re) => { rows = nv; onChange0(nv, re); if (!re) drawTotals(); };
  const setRow = (id, patch, re) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)), re);
  const setHours = (id, key, value) => {
    const cur = rows.find((r) => r.id === id);
    const hours = { ...(cur?.hours || {}) };
    const n = hoursOf(value);
    if (n == null) delete hours[key]; else hours[key] = n;
    setRow(id, { hours }, false);
  };
  const addDay = (copyPrev) => {
    const last = sortedLog(rows).filter(entryHasContent).pop();
    const e = { id: uid(), date: nextLogDate(ctx.data), kind: copyPrev && last ? last.kind || 'Service' : 'Service', hours: copyPrev && last ? { ...(last.hours || {}) } : {}, desc: '', issues: '', internal: '', by: me, at: new Date().toISOString() };
    onChange([...rows, e], true);
  };
  // v2.34: «Qué hizo <persona>» se guarda en e.work[clave]; se lee la fila actual para no pisar lo de los demás
  const setWork = (id, key, txt) => {
    const work = { ...(rows.find((r) => r.id === id)?.work || {}) };
    if (String(txt ?? '').trim()) work[key] = txt; else delete work[key];
    setRow(id, { work }, false);
  };
  // part: clave de la persona (casilla «Qué hizo»); sin ella, el campo key del día
  const area = (e, key, label, placeholder, mic, ro, part) => {
    const put = (txt) => (part == null ? setRow(e.id, { [key]: txt }, false) : setWork(e.id, part, txt));
    const ta = h('textarea', { rows: 2, placeholder, disabled: ro, oninput: (ev) => put(ev.target.value) }, (part == null ? e[key] : e.work?.[part]) ?? '');
    const m = mic && !ro ? micButton(ta, put) : null;
    return h('div', { class: 'mt', 'data-part': part ?? (key === 'desc' ? '' : null) }, h('div', { class: 'sublabel' }, label), richText(ta, m ? h('div', { class: 'with-mic' }, ta, m, m._live) : ta));
  };
  const serverOk = versionGte(state.serverVersion, DAILY_SERVER);
  // «Qué hizo {0}» con el nombre sin traducir (en inglés el nombre va en medio)
  const didLabel = (name) => { const [a, b = ''] = tr('Qué hizo {0}').split('{0}'); return [a, h('span', { 'data-nt': '' }, name), b]; };
  const parts = (e) => dayParts(e, persons).map((p) => (p.general
    ? area(e, 'desc', persons.length ? 'General' : 'Qué se hizo', 'Trabajos del día, esperas, con quién se habló…', true, roAll || !entryEditable(e, me, boss))
    : area(e, 'work', didLabel(p.name), 'Trabajos del día, esperas, con quién se habló…', true, roAll || !partEditable(e, p.key, me, boss, serverOk), p.key)));
  // v2.34.1: lo que falte por traducir del día se traduce al abrir el correo (como «Traducir al inglés» de «Revisar inglés»)
  // y, si se puede editar el informe, se guarda en él: así también lo usa el PDF y se puede revisar allí.
  const translateDay = async (e) => {
    const rep = { ...ctx.report, data: ctx.data };
    const todo = untranslated(rep, e);
    if (!todo.length || !navigator.onLine) return rep;
    try {
      toast('Traduciendo al inglés…');
      const res = await api('translate', { texts: todo.map((x) => x.text) }, { timeout: 120000 });
      const en = { ...(ctx.report.english || {}) };
      todo.forEach((x, k) => { if (res[k]?.ok && String(res[k].text || '').trim()) en[x.path] = { src: x.text, en: res[k].text, status: 'auto' }; });
      if (!roAll) { ctx.report.english = en; await saveLocal(ctx.report); }
      return { ...rep, english: en };
    } catch { return rep; }
  };
  // v2.34: el día por correo, siempre en inglés (Para: los correos de equipo de las personas del informe)
  const mailDay = async (id, btn) => {
    const e0 = rows.find((r) => r.id === id);
    if (!e0) return;
    btn.disabled = true;
    let rep;
    try { rep = await translateDay(e0); } finally { btn.disabled = false; }
    const e = rows.find((r) => r.id === id) || e0;
    const mail = dailyMail({ report: rep, entry: e, persons });
    const left = untranslated(rep, e).length;
    // v2.34.2: el correo del equipo y el del Case de NetSuite (paso «Servicio»), si lo hay
    const def = dailyRecipients(rep, state.people, state.config);
    const noTeam = !teamEmails(rep, state.people, state.config);
    // v2.34.1: varias direcciones separadas como sea; al salir del cuadro quedan con comas
    const tidy = (ev) => { const l = emailList(ev.target.value); if (l.length) ev.target.value = l.join(', '); };
    const to = h('input', { inputmode: 'email', autocomplete: 'email', placeholder: 'nombre@empresa.com, otro@empresa.com', value: def, onchange: tidy });
    const cc = h('input', { inputmode: 'email', autocomplete: 'email', placeholder: 'nombre@empresa.com, otro@empresa.com', value: '', onchange: tidy });
    const subject = h('input', { value: mail.subject });
    const body = h('textarea', { rows: 12 }, mail.body);
    const send = async (btn) => {
      const toL = emailList(to.value), ccL = emailList(cc.value);
      if (!toL.length) return toast('Falta el destinatario');
      const bad = badEmail([...toL, ...ccL]);
      if (bad) return toast(`Correo no válido: ${bad}`);
      const dest = toL.join(', ');
      btn.disabled = true;
      try {
        await sync().catch(() => {}); // el servidor solo envía (y registra) informes que ya tiene
        const res = await sendMail({ reportId: ctx.report.id, to: dest, cc: ccL.join(', '), subject: subject.value, body: body.value, channel: 'daily',
          confirm: [`¿Enviar el diario del ${day(e.date)} a ${dest}?`] });
        if (!res) return;
        m.close();
        toast(res.via === 'gmail' ? [`Enviado desde tu Gmail (${res.from}).`, 'Lo tienes en «Enviados».'] : [`Correo aceptado por Google (quedan ${res.remaining} hoy).`, '"Aceptado" no garantiza que se haya entregado.'], 7000);
      } catch (err) { toast(err?.message || String(err), 6000); } finally { btn.disabled = false; }
    };
    const m = modal('Correo del día', h('div', { class: 'form-grid' },
      left ? h('div', { class: 'warn full' }, `${left} texto(s) no se han podido traducir al inglés y salen como se escribieron. Puedes corregirlos en el cuerpo antes de enviar.`) : null,
      h('div', { class: 'muted small full' }, 'El correo del día sale siempre en inglés.'),
      h('div', { class: 'field full' }, h('label', { class: 'label' }, 'Para'), to,
        noTeam ? h('div', { class: 'muted small' }, 'Pon el correo del equipo en «Equipos de trabajo» y saldrá aquí solo.') : null),
      h('div', { class: 'field full' }, h('label', { class: 'label' }, 'CC'), cc,
        h('div', { class: 'muted small' }, 'Para poner varios, sepáralos con una coma. Ejemplo: nombre@empresa.com, otro@empresa.com')),
      h('div', { class: 'field full' }, h('label', { class: 'label' }, 'Asunto'), subject),
      h('div', { class: 'field full' }, h('label', { class: 'label' }, 'Cuerpo'), body)), [
      h('button', { class: 'btn', onclick: () => m.close() }, 'Cancelar'),
      h('button', { class: 'btn primary', onclick: (ev) => send(ev.currentTarget) }, 'Enviar'),
    ]);
  };
  const cards = sortedLog(rows).map((e) => {
    const ro = roAll || !entryEditable(e, me, boss);
    const author = entryAuthor(e, ctx.people);
    const mine = e.by && String(e.by) === me;
    const who = e.by
      ? h('div', { class: `log-by${mine ? ' mine' : ''}` }, h('span', { class: 'avatar', 'aria-hidden': 'true', 'data-nt': '' }, initials(author)),
        h('span', {}, mine ? 'Escrito por ti' : h('span', {}, 'Escrito por ', h('strong', { 'data-nt': '' }, author)), e.at ? h('span', { class: 'muted', 'data-nt': '' }, ` · ${fmtAt(e.at)}`) : null),
        !roAll && ro ? h('span', { class: 'muted small' }, partEditable(e, me, me, boss, serverOk) && persons.some((p) => p.key === me) ? 'Solo tu casilla' : 'Solo lectura') : null)
      : h('div', { class: 'log-by general' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, '—'), h('span', {}, 'General (apunte anterior, sin autor)'));
    const allIn = h('input', { type: 'number', inputmode: 'decimal', step: '0.25', min: 0, max: 24, placeholder: 'h', style: { maxWidth: '90px' }, disabled: ro });
    return h('div', { class: 'card eq log-day' },
      h('div', { class: 'eq-head' }, h('span', {}, day(e.date), ' · ', tr(kindEs(e.kind || 'Service'))),
        ro ? null : h('button', { type: 'button', class: 'btn small danger', title: 'Quitar', onclick: async () => {
          const cur = rows.find((x) => x.id === e.id) || e;
          const th = Object.values(cur.hours || {}).reduce((a, n) => a + (hoursOf(n) || 0), 0);
          if (!(await confirmDelete({ ...dc({ equipmentLabel: 'Día', equipment: day(cur.date) }),
            value: [th ? `${fmtHours(th)} h` : '', (cur.desc || '').trim().slice(0, 120)].filter(Boolean).join(' · ') || day(cur.date),
            consequence: 'se eliminará este día del diario con sus horas y textos; el resto del diario se conserva.' }))) return;
          onChange(rows.filter((x) => x.id !== e.id), true);
        } }, icon('trash', { size: 16 }))),
      who,
      h('div', { class: 'grid2' },
        h('div', {}, h('div', { class: 'sublabel' }, 'Fecha'), h('input', { type: 'date', value: e.date || '', disabled: ro, onchange: (ev) => setRow(e.id, { date: ev.target.value }, true) })),
        h('div', {}, h('div', { class: 'sublabel' }, 'Tipo de jornada'),
          h('select', { disabled: ro, onchange: (ev) => setRow(e.id, { kind: ev.target.value }, true) },
            LOG_KIND.map((k) => h('option', { value: k.v, selected: (e.kind || 'Service') === k.v }, k.es))))),
      h('div', { class: 'mt' }, h('div', { class: 'sublabel' }, 'Horas de cada persona'),
        persons.length
          ? h('div', { class: 'stack log-hours' },
            persons.map((p) => h('label', { class: 'row' }, h('span', { class: 'grow', 'data-nt': '' }, p.name),
              h('input', { type: 'number', inputmode: 'decimal', step: '0.25', min: 0, max: 24, placeholder: 'h', style: { maxWidth: '90px' }, disabled: ro,
                value: e.hours?.[p.key] ?? '', oninput: (ev) => setHours(e.id, p.key, ev.target.value) }))),
            ro || persons.length < 2 ? null : h('div', { class: 'row' }, h('span', { class: 'grow muted small' }, 'Las mismas horas para todos'), allIn,
              h('button', { type: 'button', class: 'btn small', onclick: () => {
                const n = hoursOf(allIn.value);
                if (n == null) return toast('Escribe las horas');
                const hours = { ...(e.hours || {}) };
                persons.forEach((p) => { hours[p.key] = n; });
                setRow(e.id, { hours }, true);
              } }, 'Aplicar')))
          : h('div', { class: 'muted small' }, 'Añade los técnicos en el paso «Servicio» para apuntar sus horas.')),
      parts(e),
      area(e, 'issues', 'Incidencias del día (opcional)', 'Problemas encontrados, causa confirmada o hipótesis, qué se hizo', true, ro),
      area(e, 'internal', 'Nota interna (opcional)', 'Solo para la oficina', false, ro),
      h('div', { class: 'row mt' }, h('button', { type: 'button', class: 'btn small', onclick: (ev) => mailDay(e.id, ev.currentTarget) }, icon('mail', { size: 16 }), 'Enviar este día por correo')));
  });
  drawTotals();
  return h('div', { class: 'stack' }, totalsEl,
    cards.length ? cards : h('p', { class: 'muted' }, 'Sin días apuntados. El diario es opcional.'),
    !roAll && rows.some((e) => !entryEditable(e, me, boss)) ? h('div', { class: 'muted small' }, serverOk ? 'Los días de otras personas solo los cambia quien los escribió, menos la casilla con tu nombre. Puedes añadir tu propio apunte del mismo día.' : 'Los apuntes de otras personas solo los cambia quien los escribió. Puedes añadir tu propio apunte del mismo día.') : null,
    roAll ? null : h('div', { class: 'chips' },
      h('button', { type: 'button', class: 'chip add', onclick: () => addDay(false) }, '+ Añadir día'),
      rows.some(entryHasContent) ? h('button', { type: 'button', class: 'chip add', onclick: () => addDay(true) }, '+ Día siguiente con las mismas horas') : null));
}

// v2.30: «En el PDF: <título>» debajo de un apartado de fotos, con «Cambiar» para poner otro título solo en este informe
// (se guarda en data.photo_titles por categoría y se traduce en «Revisar inglés», como un pie de foto).
function photoTitleLine(f, ctx, ro) {
  const cat = f.photoCategory;
  const box = h('div', { class: 'ph-title small' });
  const own = () => String(ctx.data.photo_titles?.[cat] ?? '').trim();
  const save = (text) => {
    const all = { ...(ctx.data.photo_titles || {}) };
    if (text) all[cat] = text; else delete all[cat];
    ctx.set('photo_titles', all, false);
    draw(false);
  };
  const draw = (editing) => {
    const t = photoSectionTitle(cat, { job: jobType(ctx.data), modality: modality(ctx.data) });
    if (editing) {
      const inp = h('input', { type: 'text', value: own(), placeholder: `${t.light}${t.bold}`, maxlength: 120, 'aria-label': 'Título en el PDF (solo en este informe)' });
      box.replaceChildren(h('div', { class: 'sublabel' }, 'Título en el PDF (solo en este informe)'), inp,
        h('div', { class: 'row mt' },
          h('button', { type: 'button', class: 'btn small primary', onclick: () => save(inp.value.trim()) }, 'Guardar'),
          h('button', { type: 'button', class: 'btn small', onclick: () => draw(false) }, 'Cancelar'),
          own() ? h('button', { type: 'button', class: 'btn small', onclick: () => save('') }, 'Volver al de siempre') : null));
      inp.focus();
      return;
    }
    box.replaceChildren(...[h('span', { class: 'muted' }, 'En el PDF', ': '), h('strong', { 'data-nt': '' }, own() || `${t.light}${t.bold}`),
      ro ? null : h('button', { type: 'button', class: 'btn small', onclick: () => draw(true) }, icon('edit', { size: 14 }), 'Cambiar')].filter(Boolean));
  };
  draw(false);
  return box;
}

// ---------------------------------------------------------------------
// Fotos por equipo (v2.14, fase 2)
// ---------------------------------------------------------------------
/** Opciones comunes de las fotos de un informe: a qué equipos se pueden ligar y si hay etapa (VSAT / TVRO). */
function photoOpts(ctx) {
  return {
    elements: () => photoElements(ctx.report.type, ctx.data),
    stages: () => ctx.report.type === 'installation' && hasSatSvc(ctx.data),
    // v2.33: interruptor «Para el cliente» en cada foto (la Visita previa lleva todas sus fotos, como siempre)
    client: ctx.report.type === 'survey' ? null : {
      get: (p) => forClient(ctx.data, p.id),
      set: (p, on) => ctx.set('client_photos', setForClient(ctx.data, p.id, on), false),
    },
  };
}
const ELEMENT_ADD = [{ category: PHOTO_EQUIPMENT, label: 'Foto del equipo' }, { category: PHOTO_SERIAL, label: 'Foto del nº de serie' }];
const oldServerNote = () => (photoLinksOnServer() ? null
  : h('div', { class: 'warn small' }, 'El servidor (Code.gs) aún no guarda a qué equipo pertenece cada foto: en este dispositivo se ve bien, pero en otro las fotos salen sin equipo. Actualiza Code.gs a la versión 2.5.0.'));

/** Fotos dentro de la tarjeta de un equipo: «Foto del equipo» y «Foto del nº de serie». */
function elementPhotos(ctx, id, ro, dc, fkey) {
  if (!ctx?.report) return null;
  return h('div', { class: 'eq-photos mt' }, h('div', { class: 'sublabel' }, 'Fotos de este equipo'),
    photosField(ctx.report, PHOTO_EQUIPMENT, ro, dc, { ...photoOpts(ctx), equipmentId: id, add: ELEMENT_ADD, compact: true,
      onSerialPhoto: fkey && !ro ? (p) => autoSerial(ctx, fkey, id, p.dataUrl) : null }));
}

/**
 * v2.18: al hacer la foto del nº de serie, la app intenta leerlo (código de barras en el móvil; si no, el texto con el servidor).
 * Si está claro y el campo está vacío, lo escribe; si hay varios posibles, pregunta; si ya había otro, pregunta antes de cambiarlo.
 */
async function autoSerial(ctx, fkey, rowId, dataUrl) {
  const server = versionGte(state.serverVersion, '2.8.0') && navigator.onLine
    ? (d) => api('readText', { base64: d.split(',')[1], mime: 'image/jpeg' }, { timeout: 90000 }).then((r) => r.text) : null;
  toast('Leyendo el número de serie de la foto…', 4000);
  const res = await readSerial(dataUrl, server);
  const rowNow = () => (ctx.data[fkey] || []).find((x) => x.id === rowId);
  if (!rowNow()) return;
  const norm = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const choose = (list, title) => new Promise((done) => {
    const m = modal(title, h('div', { class: 'stack' }, h('p', { class: 'muted small' }, 'Toca el que pone en la etiqueta. Si no está, escríbelo a mano.'),
      list.map((c) => h('button', { type: 'button', class: 'btn sn-pick', 'data-nt': '', onclick: () => { m.close(); done(c.value); } }, c.value))),
    [h('button', { class: 'btn', onclick: () => { m.close(); done(null); } }, 'Ninguno')]);
  });
  const patch = {};
  const ser = res.candidates.filter((c) => c.kind === 'serial');
  if (ser.length) {
    const strong = ser.filter((c) => c.score >= 7);
    const pick = strong.length === 1 ? strong[0].value : await choose(ser.slice(0, 6), '¿Cuál es el número de serie?');
    const cur = rowNow()?.serial;
    if (pick && !cur) patch.serial = pick;
    else if (pick && norm(cur) !== pick && (await confirmBox(`En la foto pone ${pick}. ¿Cambiar el S/N ${cur} por este?`, 'Cambiar'))) patch.serial = pick;
  }
  const row = rowNow();
  const kit = res.candidates.find((c) => c.kind === 'kit' && c.score >= 7);
  if (kit && row && fkey !== 'existing' && row.kind === 'antenna' && row.manufacturer === 'Starlink' && !row.kit) patch.kit = kit.value;
  if (Object.keys(patch).length) {
    ctx.set(fkey, (ctx.data[fkey] || []).map((x) => (x.id === rowId ? { ...x, ...patch } : x)), true);
    toast(`Leído de la foto: ${[patch.serial && `S/N ${patch.serial}`, patch.kit && `kit ${patch.kit}`].filter(Boolean).join(' · ')}. Compruébalo con la etiqueta.`, 7000);
  } else if (!res.candidates.length) {
    toast(res.error?.code === 'ocr_off' ? 'No se pudo leer el número: la lectura de fotos no está activada en el servidor. Escríbelo a mano.'
      : res.error ? 'No se pudo leer el número (sin conexión o error). Escríbelo a mano.'
        : !server && !res.source ? 'Sin conexión no se puede leer el texto de la foto. Escríbelo a mano.'
          : 'No se ha encontrado el número en la foto. Escríbelo a mano o haz otra foto más cerca.', 7000);
  }
}

/** Antes de quitar un equipo: qué fotos tiene (para avisar) y, después, qué se hace con ellas. */
async function elementPhotoDeps(ctx, id) {
  if (!ctx?.report) return { own: [], linked: [], text: [] };
  const all = (await listPhotos(ctx.report.id, { cachedFirst: true })).filter((p) => p.equipment_id === id);
  const own = all.filter((p) => p.category === PHOTO_EQUIPMENT || p.category === PHOTO_SERIAL);
  const linked = all.filter((p) => !own.includes(p));
  const text = [own.length ? `${own.length} foto(s) del equipo o de su nº de serie (se borrarán)` : null,
    linked.length ? `${linked.length} foto(s) de otros apartados ligada(s) a este equipo (se quedan, sin equipo)` : null].filter(Boolean);
  return { own, linked, text };
}
async function releaseElementPhotos(deps) {
  for (const p of deps.own) await deletePhoto(p);
  for (const p of deps.linked) await updatePhoto(p, { equipment_id: '' });
}

/** Paso «Fotos»: un grupo por equipo con todas sus fotos (las de la tarjeta y las ligadas desde Exterior, Interior…). */
function photoElementsField(ctx, ro, dc) {
  const els = photoElements(ctx.report.type, ctx.data);
  if (!els.length) {
    return h('div', { class: 'muted small' }, ctx.report.type === 'survey'
      ? 'Las fotos por equipo aparecen al añadir equipos en «Instalación existente».'
      : 'Añade los equipos en el paso «Equipos» para tener sus fotos agrupadas aquí.');
  }
  const counts = new Map();
  const box = h('div', { class: 'stack' }, oldServerNote(),
    els.map((el) => {
      const badge = h('span', { class: 'badge tiny' }, '…');
      counts.set(el.id, badge);
      return h('details', { class: 'card eq el-group' },
        h('summary', { class: 'eq-head' }, h('span', { 'data-nt': '' }, elementName(el, tr), el.sub ? h('span', { class: 'muted small el-sub', 'data-nt': '' }, ` · ${el.sub}`) : null), badge),
        photosField(ctx.report, PHOTO_EQUIPMENT, ro, dc, { ...photoOpts(ctx), equipmentId: el.id, add: ELEMENT_ADD }));
    }));
  // Nº de fotos de cada equipo en su cabecera (se actualiza al añadir, ligar o borrar)
  const count = async () => {
    if (box.dataset.drawn && !box.isConnected) { window.removeEventListener('photos-changed', count); return; } // el paso ya no está en pantalla
    if (box.isConnected) box.dataset.drawn = '1';
    const all = await listPhotos(ctx.report.id, { cachedFirst: true });
    counts.forEach((badge, id) => { const n = all.filter((p) => p.equipment_id === id).length; badge.textContent = `${n} foto(s)`; badge.classList.toggle('warn', !n); });
  };
  window.addEventListener('photos-changed', count);
  count();
  return box;
}

// ---------------------------------------------------------------------
// Grupo repetible (v2.15, fase 3): una tarjeta por fila con las columnas que declara la plantilla.
// Tipos de columna: text, textarea, number, date, tel, email, serial, select (con otherValue → texto libre), check.
// ---------------------------------------------------------------------
function repeatGroup(f, rows0, ro, onChange0, dc = () => ({})) {
  const st = listState(rows0, onChange0);
  const optLabel = (c, v) => c.options?.find((x) => x.v === v)?.es || v;
  const brief = (r) => f.columns.filter((c) => c.type !== 'check').map((c) => (c.type === 'select' ? (r[c.key] === c.otherValue ? r[`${c.key}Other`] : optLabel(c, r[c.key])) : r[c.key]))
    .filter((x) => x != null && String(x).trim() !== '').slice(0, 3).join(' · ');
  const input = (r, c) => {
    const set = (val, re = false) => st.patch(r.id, { [c.key]: val }, re);
    const v = r[c.key];
    switch (c.type) {
      case 'textarea': {
        const ta = h('textarea', { rows: 2, placeholder: c.placeholder || '', disabled: ro, oninput: (e) => set(e.target.value) }, v ?? '');
        const m = ro ? null : micButton(ta, (txt) => set(txt));
        return richText(ta, m ? h('div', { class: 'with-mic' }, ta, m, m._live) : ta);
      }
      case 'number':
        return numIn(v, ro, (n) => set(n), { min: undefined });
      case 'select': {
        const sel = optSel(c.options, v || '', ro, (x) => set(x, true));
        return c.otherValue && v === c.otherValue
          ? h('div', { class: 'stack' }, sel, h('input', { placeholder: 'Escribe cuál', value: r[`${c.key}Other`] || '', disabled: ro, oninput: (e) => st.patch(r.id, { [`${c.key}Other`]: e.target.value }, false) }))
          : sel;
      }
      case 'check':
        return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!v, disabled: ro, onchange: (e) => set(e.target.checked, true) }), ' ', c.label);
      case 'serial':
        return h('input', { value: v ?? '', disabled: ro, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', oninput: (e) => set(e.target.value) });
      default:
        return h('input', { type: c.type === 'date' ? 'date' : c.type === 'email' ? 'email' : c.type === 'tel' ? 'tel' : 'text',
          inputmode: c.type === 'tel' ? 'tel' : undefined, placeholder: c.placeholder || '', value: v ?? '', disabled: ro,
          oninput: c.type === 'date' ? undefined : (e) => set(e.target.value), onchange: c.type === 'date' ? (e) => set(e.target.value) : undefined });
    }
  };
  return h('div', { class: 'stack' },
    rows0.map((r, i) => {
      const label = `${tr(f.itemLabel)} ${i + 1}`;
      return h('div', { class: 'card eq rep-card' },
        cardHead([label], ro, null, () => st.remove(r.id, (cur) => ({ ...dc({ equipmentLabel: f.itemLabel, equipment: label }), value: brief(cur) || label,
          consequence: 'se eliminará esta tarjeta con todo lo escrito; el resto se conserva.' }))),
        h('div', { class: 'grid2 rep-grid' }, f.columns.filter((c) => !c.showIf || c.showIf(r)).map((c) =>
          c.type === 'check' ? h('div', { class: 'rep-wide' }, input(r, c))
            : h('div', { class: c.wide || c.type === 'textarea' ? 'rep-wide' : '' }, h('div', { class: 'sublabel' }, c.label), input(r, c)))));
    }),
    rows0.length ? null : h('p', { class: 'muted small' }, 'Ninguno todavía.'),
    ro ? null : h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip add', onclick: () => st.change([...st.rows, { id: uid() }], true) }, `+ ${tr(f.addLabel)}`)));
}
