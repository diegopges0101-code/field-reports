// v2.32: seleccionar varias fotos de un apartado (como la galería de un móvil) y lo que supone borrarlas.
// Reglas puras, sin pantalla: también servirán para elegir qué fotos van al cliente.

/** Marca o desmarca una foto; devuelve un conjunto nuevo (no cambia el de antes). */
export function toggleSel(sel, id) {
  const next = new Set(sel);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

/** «Todas»: las fotos que se ven (las borradas no cuentan). */
export const allSel = (photos) => new Set(photos.filter((p) => !p.deleted).map((p) => p.id));

/** Lo que se borraría: las marcadas, en el orden del apartado, con sus marcas dibujadas y cuántas no se habían subido. */
export function deleteSummary(photos, sel) {
  const list = photos.filter((p) => !p.deleted && sel.has(p.id));
  return {
    photos: list,
    count: list.length,
    marks: list.reduce((n, p) => n + (p.annots?.length || 0), 0),
    pending: list.filter((p) => !p.uploaded).length,
  };
}

/** Texto de la consecuencia en el aviso de borrado. */
export function deleteConsequence({ count, pending }) {
  if (!pending) return 'las fotos se borrarán de este informe y de la nube al sincronizar.';
  if (pending >= count) return 'las fotos se borrarán de este dispositivo (todavía no se habían subido).';
  return 'las fotos se borrarán de este informe y de la nube al sincronizar; las que aún no se habían subido, solo de este dispositivo.';
}
