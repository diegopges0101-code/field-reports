// =====================================================================
//  Fotos por elemento (v2.14, fase 2)
//  Un «elemento» es algo del informe que puede tener sus propias fotos:
//   - Instalación / Mantenimiento / Desinstalación: cada fila de «Equipos».
//   - Survey: cada equipo de la «Instalación existente».
//  Cada foto puede llevar equipment_id (el id de la fila) y stage (antes / durante / después).
//  Sin dependencias del navegador: lo usan también english.js y las pruebas en Node.
// =====================================================================
import { OPT } from './templates.js';

/** Categorías de las fotos hechas desde la tarjeta del equipo. */
export const PHOTO_EQUIPMENT = 'EQUIPMENT';
export const PHOTO_SERIAL = 'SERIAL NUMBER';

/** Etapa de la foto (solo se ofrece en VSAT / TVRO). v = lo que sale en el informe (inglés). */
export const STAGES = [{ v: 'Before', es: 'Antes' }, { v: 'During', es: 'Durante' }, { v: 'After', es: 'Después' }];

const CARD_ES = { antenna: 'Antena', router: 'Router', cable: 'Cable', accessory: 'Accesorio', sim: 'Tarjeta SIM' };
const KIND_EN = { antenna: 'Antenna', router: 'Router', cable: 'Cable', accessory: 'Accessory', sim: 'SIM card' };
const EXISTING_ES = Object.fromEntries((OPT.existingKind || []).map((o) => [o.v, o.es]));

const modelOf = (e) => {
  const m = e.model === '__other' ? e.modelOther ?? '' : e.model || e.modelOther || '';
  return [e.brand && !String(m).toLowerCase().startsWith(String(e.brand).toLowerCase()) ? e.brand : '', m].filter(Boolean).join(' ');
};

/**
 * Elementos del informe, en orden: [{ id, es, sub, en }]
 *  es  = nombre en la pantalla («Antena Starlink 1»), igual que el título de su tarjeta;
 *        en pantalla se usa tr(esKind) + esNum para que salga traducido («Antenna Starlink 1»)
 *  sub = modelo y S/N para reconocerlo
 *  en  = título en inglés para el PDF («Antenna 1 – Starlink Mini – S/N 2DWC…»)
 */
export function photoElements(type, d = {}) {
  if (type === 'survey') {
    const n = {};
    return (d.existing ?? []).map((e) => {
      const k = e.kind || 'Other';
      n[k] = (n[k] || 0) + 1;
      const sub = [e.model, e.serial && `S/N ${e.serial}`].filter(Boolean).join(' · ');
      const enHead = `Existing ${k.toLowerCase()} ${n[k]}`, enSub = [e.model, e.serial && `S/N ${e.serial}`].filter(Boolean).join(' – ');
      return { id: e.id, es: `${EXISTING_ES[k] || k} ${n[k]} (existente)`, esKind: EXISTING_ES[k] || k, esNum: String(n[k]), existing: true,
        sub, enHead, enSub, en: [enHead, enSub].filter(Boolean).join(' – ') };
    });
  }
  const nEs = {}, nEn = {};
  return (d.equipment ?? []).map((e) => {
    const man = e.manufacturer === 'Other' ? e.manufacturerOther || '' : e.manufacturer || '';
    const keyEs = ['router', 'antenna'].includes(e.kind) ? `${man} ${e.kind}` : e.kind;
    nEs[keyEs] = (nEs[keyEs] || 0) + 1;
    nEn[e.kind] = (nEn[e.kind] || 0) + 1;
    const title = ['router', 'antenna'].includes(e.kind) ? [CARD_ES[e.kind], man].filter(Boolean).join(' ') : CARD_ES[e.kind] || 'Equipo';
    const model = modelOf(e);
    const serialTxt = e.serial ? `${e.kind === 'sim' ? 'ICCID' : 'S/N'} ${e.serial}` : '';
    const enHead = `${KIND_EN[e.kind] || 'Equipment'} ${nEn[e.kind]}`, enSub = [model, serialTxt].filter(Boolean).join(' – ');
    return { id: e.id, es: `${title} ${nEs[keyEs]}`, esKind: CARD_ES[e.kind] || 'Equipo', esNum: [['router', 'antenna'].includes(e.kind) ? man : '', nEs[keyEs]].filter(Boolean).join(' '),
      sub: [model, serialTxt].filter(Boolean).join(' · '), enHead, enSub, en: [enHead, enSub].filter(Boolean).join(' – ') };
  });
}

/** Orden de las fotos dentro de un elemento: equipo, luego nº de serie, luego el resto. */
export const elementPhotoRank = (p) => (p.category === PHOTO_EQUIPMENT ? 0 : p.category === PHOTO_SERIAL ? 1 : 2);

/** Comparación de versiones «2.5.0» ≥ «2.4.2». */
export function versionGte(a, b) {
  const pa = String(a || '0').split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return true;
}
/** Versión del Code.gs que guarda a qué equipo pertenece cada foto y su etapa. */
export const PHOTO_LINKS_SERVER = '2.5.0';

/** Nombre del elemento para la pantalla, con la palabra del tipo traducida (tr = función de i18n). */
export const elementName = (el, tr = (x) => x) => `${tr(el.esKind)} ${el.esNum}${el.existing ? ` (${tr('existente')})` : ''}`;

/**
 * Avisos de números de serie (v2.15): no bloquean ni cambian nada, el S/N se guarda tal cual.
 *  - antena o router sin S/N;
 *  - S/N con espacios o minúsculas (suelen ser errores al copiarlo).
 * Devuelve [{ name: elemento (en español, para tr), text }].
 */
export function serialWarnings(type, d = {}, tr = (x) => x) {
  if (type === 'survey') return [];
  const out = [];
  const odd = (s) => /\s/.test(String(s).trim()) || /[a-z]/.test(String(s));
  const els = photoElements(type, d);
  (d.equipment ?? []).forEach((e, i) => {
    const name = elementName(els[i], tr);
    if (['antenna', 'router'].includes(e.kind) && !String(e.serial ?? '').trim()) out.push({ name, text: 'sin nº de serie' });
    [['S/N', e.serial], ['Kit', e.kit]].forEach(([k, v]) => { if (v && e.kind !== 'sim' && odd(v)) out.push({ name, text: `${k} «${v}» con espacios o minúsculas` }); });
    (e.parts ?? []).forEach((p) => { if (p.serial && odd(p.serial)) out.push({ name, text: `S/N «${p.serial}» (${p.type || 'accesorio'}) con espacios o minúsculas` }); });
  });
  (d.mt_replaced ?? []).forEach((r, i) => [r.old_sn, r.new_sn].forEach((v) => { if (v && odd(v)) out.push({ name: `${tr('Pieza')} ${i + 1}`, text: `S/N «${v}» con espacios o minúsculas` }); }));
  return out;
}
