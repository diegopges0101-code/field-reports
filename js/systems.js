// =====================================================================
//  v2.25: tipo de cada antena y servicios del informe según los equipos añadidos.
//  Puro y sin imports (lo usan templates.js, units.js, fields.js, english.js y las pruebas en Node).
//  - Las pestañas de Starlink salen con la modalidad Starlink o con una antena Starlink / un router Peplink.
//  - Las de VSAT / TVRO / OneWeb, con la modalidad VSAT o con cualquier otra antena o accesorios VSAT.
// =====================================================================

const SAT_MAN = ['OneWeb', 'VSAT', 'TVRO'];
const SYSTEMS = ['Starlink', 'OneWeb', 'VSAT', 'TVRO'];
const ASSETS = ['VSAT', 'TVRO', 'VSAT + TVRO'];

/** Tipo de una antena de «Equipos»: el sistema elegido como fabricante (Starlink, OneWeb, VSAT, TVRO u «Other»). */
export const antennaSystem = (row) => (SYSTEMS.includes(row?.manufacturer) ? row.manufacturer : 'Other');

const antennas = (d) => (d?.equipment ?? []).filter((e) => e.kind === 'antenna');
const isVsatModality = (d) => d?.modality === 'vsat';

/** ¿El informe lleva Starlink? (modalidad, una antena Starlink o un router Peplink) */
export const hasStarlinkSvc = (d) => !isVsatModality(d)
  || (d?.equipment ?? []).some((e) => (e.kind === 'antenna' && e.manufacturer === 'Starlink') || (e.kind === 'router' && e.manufacturer === 'Peplink'));

/** ¿El informe lleva VSAT / TVRO / OneWeb? (modalidad, una antena que no es Starlink o accesorios VSAT) */
export const hasSatSvc = (d) => isVsatModality(d)
  || antennas(d).some((e) => antennaSystem(e) !== 'Starlink')
  || (d?.equipment ?? []).some((e) => e.kind === 'accessory' && SAT_MAN.includes(e.manufacturer));

/**
 * Tipo de la antena de una tarjeta (datos de la tarjeta + __unit):
 * el «Tipo de sistema» si un informe ya lo tenía escrito; si no, el de «Equipos»; la tarjeta general, según la modalidad.
 */
export function unitSystem(ud) {
  const asset = String(ud?.vs_asset ?? '');
  if (ASSETS.includes(asset)) return asset;
  const row = (ud?.equipment ?? []).find((e) => e.id === ud?.__unit && e.kind === 'antenna');
  if (row) return antennaSystem(row);
  return isVsatModality(ud) ? 'VSAT + TVRO' : 'Starlink';
}

/** ¿Un tipo de tarjeta es uno de estos? «VSAT + TVRO» cuenta como los dos. */
export const systemIn = (sys, list) => list === 'all' || list.includes(sys) || (sys === 'VSAT + TVRO' && (list.includes('VSAT') || list.includes('TVRO')));

/** ¿Esta antena es de las que lista un paso «solo Starlink» / «solo satélite»? */
export const unitMatches = (only, row) => (only === 'starlink' ? antennaSystem(row) === 'Starlink' : antennaSystem(row) !== 'Starlink');

const has = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
/** ¿Hay algo escrito en estos valores? (v2.22 unitFilled) */
export const filledValues = (values) => Object.values(values || {}).some((v) => has(v) && v !== false && !(typeof v === 'object' && !Array.isArray(v) && !(v.values?.length || v.other)));
