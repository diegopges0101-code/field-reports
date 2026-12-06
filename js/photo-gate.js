// v2.28.1: interruptores que abren una sección de fotos (gatesPhotos = la categoría de esas fotos).
// Al apagarlos, las fotos de la sección dejarían de verse: antes se pregunta si se borran.

/** Las fotos que se dejarían de ver al pasar el interruptor de prev a next (vacío si no se apaga o no hay fotos). */
export function photosBehind(field, prev, next, photos) {
  if (!field?.gatesPhotos || prev !== true || next === true) return [];
  return (photos || []).filter((p) => p.category === field.gatesPhotos && !p.deleted);
}
