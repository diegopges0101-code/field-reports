// v2.30: apartados de fotos del PDF. Orden de los apartados y título de cada uno según el tipo de trabajo;
// un informe puede poner otro título a un apartado (data.photo_titles), que se traduce como un pie de foto.

/** Orden de los apartados en el PDF (las fotos ligadas a un equipo van antes). Los equipos dejados, al final. */
export const PHOTO_ORDER = ['EXISTING', 'EXTERIOR BEFORE', 'INTERIOR BEFORE', 'EXTERIOR', 'INTERIOR', 'GENERAL', 'SKY VIEW', 'SPEED TESTS', 'MATERIAL LEFT ON SITE'];

// v2.33: nombre corto del apartado en inglés, para el pie de cada foto del PDF de un equipo
const SECTION_EN = { EXISTING: 'Existing', 'EXTERIOR BEFORE': 'Exterior (before)', 'INTERIOR BEFORE': 'Interior (before)', EXTERIOR: 'Exterior', INTERIOR: 'Interior',
  GENERAL: 'General', 'SKY VIEW': 'Sky view', 'SPEED TESTS': 'Speed tests', 'MATERIAL LEFT ON SITE': 'Material left on site' };
/** «Exterior (before)»; las fotos del equipo y del nº de serie (y cualquier otra) no llevan apartado. */
export const sectionName = (category) => SECTION_EN[category] || '';

const BEFORE = { installation: 'BEFORE INSTALLATION', maintenance: 'AS FOUND, BEFORE REPAIR', decommission: 'BEFORE REMOVAL' };
const AFTER = { maintenance: 'AFTER REPAIR', decommission: 'AFTER REMOVAL' };

/**
 * Título de siempre de un apartado: { light, bold } (light, en letra normal, termina en espacio si sigue la negrita).
 * job: 'installation' | 'maintenance' | 'decommission'; la visita previa (survey) o sin tipo, como instalación.
 */
export function photoSectionTitle(category, { job = '', modality = '', survey = false } = {}) {
  const j = survey || !BEFORE[job] ? 'installation' : job;
  const [place, before] = category.endsWith(' BEFORE') ? [category.slice(0, -7), true] : [category, false];
  if (place === 'EXTERIOR' || place === 'INTERIOR') {
    if (before) return { light: `${place} IMAGES `, bold: BEFORE[j] };
    return AFTER[j] ? { light: `${place} IMAGES `, bold: AFTER[j] } : { light: `${place} `, bold: 'INSTALLATION IMAGES' };
  }
  if (category === 'SPEED TESTS') return modality === 'vsat' ? { light: 'SCREENSHOTS AND ', bold: 'TESTS' } : { light: '', bold: 'SPEED TESTS' };
  if (category === 'SKY VIEW') return { light: 'SKY VIEW ', bold: 'CHECK' };
  if (category === 'GENERAL' || category === 'MATERIAL LEFT ON SITE') return { light: `${category} `, bold: 'IMAGES' };
  return { light: `${category} `, bold: 'INSTALLATION IMAGES' }; // EXISTING y cualquier otra
}

/** Título escrito a mano: en mayúsculas, la primera palabra normal y el resto en negrita (una sola palabra: negrita). */
export function customTitle(text) {
  const words = String(text ?? '').trim().toUpperCase().split(/\s+/).filter(Boolean);
  return words.length > 1 ? { light: `${words[0]} `, bold: words.slice(1).join(' ') } : { light: '', bold: words[0] ?? '' };
}

/** Mayor tamaño de letra (entero, hasta max) con el que el título cabe en room; nunca menos de min. */
export function titleSize(widthAt, max = 28, room = 890, min = 16) {
  for (let s = max; s > min; s--) if (widthAt(s) <= room) return s;
  return min;
}
