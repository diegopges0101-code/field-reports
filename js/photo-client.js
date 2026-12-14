// v2.33: qué fotos van al cliente (interruptor «Para el cliente» de cada foto). Reglas puras, sin pantalla.
// La elección se guarda en el informe: data.client_photos = { idFoto: true | false }.
// Los informes creados desde 2.33 llevan data.client_pick = true: sus fotos empiezan apagadas.
// Los de antes no lo llevan: sus fotos siguen yendo todas al cliente, como siempre.

/** ¿Esta foto va en la versión para el cliente? */
export function forClient(d, id) {
  const v = d?.client_photos?.[id];
  return typeof v === 'boolean' ? v : !d?.client_pick;
}

/** Mapa nuevo con la foto encendida o apagada (no cambia el de antes). */
export const setForClient = (d, id, on) => ({ ...(d?.client_photos || {}), [id]: !!on });

/** Fotos de la versión elegida: la Visita previa y la interna llevan todas; la del cliente, solo las encendidas. */
export function clientFilter(type, d, photos, audience) {
  if (type === 'survey' || audience === 'internal') return photos;
  return photos.filter((p) => forClient(d, p.id));
}

/** Datos de un informe nuevo: si no es Visita previa, elige sus fotos para el cliente. */
export const withClientPick = (type, data) => (type === 'survey' ? data : { ...data, client_pick: true });

/** Cuántas fotos están ligadas a cada equipo (0 si ninguna). */
export function equipmentCounts(photos, elements) {
  const m = new Map(elements.map((e) => [e.id, 0]));
  for (const p of photos) if (m.has(p.equipment_id)) m.set(p.equipment_id, m.get(p.equipment_id) + 1);
  return m;
}
