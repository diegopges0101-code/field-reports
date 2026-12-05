// =====================================================================
//  v2.22: opciones «por antena». Algunos pasos (sistema VSAT/TVRO, puesta en marcha, red e instalación Starlink,
//  recorrido del cable del Survey) describen UNA antena, pero en un sitio puede haber varias.
//  Un campo de tipo «perAntenna» guarda un mapa { idDeLaAntena: { …los mismos campos de antes… } }.
//  · Instalación: las antenas son las filas de «Equipos» de tipo antena (sin antenas: una sola tarjeta «_»).
//  · Survey: las antenas 2, 3… de «Más antenas en este sitio» (la antena 1 sigue con los campos de siempre).
//  · Informes de antes: sus valores sueltos (vs_asset, ip_type…) cuentan como los de la antena 1 hasta que se
//    toque esa tarjeta; entonces se copian dentro del mapa. Así un informe antiguo sale igual que siempre.
//  Puro (sin pantalla): lo usan fields.js, english.js y las pruebas en Node.
// =====================================================================
import { photoElements } from './elements.js';
import { unitMatches, filledValues } from './systems.js';

/** Las antenas de las que cuelgan las opciones: [{ id, idx, el? }] (el = elemento con nombres, si es de «Equipos»). */
export function antennaUnits(type, d = {}, source = 'equipment') {
  if (source === 'surveyExtra') return (d.antennas_more ?? []).map((a, i) => ({ id: a.id, idx: i, n: i + 2, row: a }));
  const els = photoElements(type, d);
  const ants = (d.equipment ?? []).map((e, i) => ({ e, el: els[i] })).filter((x) => x.e.kind === 'antenna');
  return ants.length ? ants.map((x, i) => ({ id: x.e.id, idx: i, n: i + 1, el: x.el, row: x.e })) : [{ id: '_', idx: 0, n: 1, general: true }];
}

const has = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
/** ¿El informe tiene valores sueltos de antes para estos campos? */
export const legacyValues = (f, d) => Object.fromEntries((f.legacy || []).filter((k) => has(d[k])).map((k) => [k, d[k]]));

/**
 * Valores de una antena y de dónde salen.
 *  - del mapa (lo normal);
 *  - para la PRIMERA antena, si el mapa no la tiene todavía: los valores sueltos de antes (legacy = true).
 */
export function unitValues(f, d, u) {
  const map = d[f.key];
  if (map && typeof map === 'object' && map[u.id]) return { values: map[u.id], legacy: false };
  if (u.idx === 0 && f.legacy?.length) {
    const lv = legacyValues(f, d);
    if (Object.keys(lv).length) return { values: lv, legacy: true };
  }
  return { values: {}, legacy: false };
}

/** Datos para evaluar showIf / requiredIf de los campos de una antena: los del informe + los de la antena. */
export function unitData(f, d, values, u) {
  const base = { ...d };
  for (const k of f.legacy || []) delete base[k];
  for (const sf of f.fields) delete base[sf.key];
  return Object.assign(base, values, { __unit: u.id, __unitIdx: u.idx });
}

/** Ruta (para las traducciones) de un campo de una antena. Los valores de antes conservan su ruta de siempre. */
export const unitPath = (f, u, legacy, key) => (legacy ? key : `${f.key}.${u.id}.${key}`);

/** ¿Hay algo escrito en esta antena? */
export const unitFilled = filledValues;

/**
 * v2.25: las antenas de un campo «por antena». Con f.only ('starlink' | 'sat') solo las de ese tipo,
 * más las que ya tienen algo escrito en este campo (nunca se esconde lo escrito). Sin ninguna: la tarjeta general.
 */
export function fieldUnits(type, d, f) {
  const all = antennaUnits(type, d, f.units);
  if (!f.only || f.units === 'surveyExtra' || all[0]?.general) return all;
  const map = d[f.key] || {};
  const us = all.filter((u) => unitMatches(f.only, u.row) || filledValues(map[u.id])).map((u, idx) => ({ ...u, idx }));
  return us.length ? us : [{ id: '_', idx: 0, n: 1, general: true }];
}
