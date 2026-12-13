// v2.31: reparto del texto del PDF en dos columnas por hoja, sección a sección.
// Una sección (su título y lo de debajo) nunca pasa de una hoja a otra: si no cabe en lo que queda de la hoja,
// empieza en hoja nueva. Solo si es más larga que una hoja entera sigue en la siguiente, con «<título> (continued)».
// Dentro de una sección, las reglas de siempre (un título con al menos 3 líneas, el título de un día o de una antena
// con lo que lo sigue, párrafos largos repartidos, la tabla resumen con su cabecera repetida).

/**
 * sections: [{ title, items: [{ kind, lines, ... }] }] (el primer elemento, el título de la sección).
 * Devuelve las hojas: [[columna izquierda], [columna derecha]?], con sec (índice de la sección) en cada elemento
 * y cont: true en el título de continuación.
 */
export function flowColumns(sections, { colH, lh, heightOf, continued }) {
  const h = (it) => (it ? heightOf(it) || 0 : 0);
  let st = { pages: [], cols: [[]], used: 0 };
  const clone = (s) => ({ pages: [...s.pages], cols: s.cols.map((c) => [...c]), used: s.used });
  const emptyPage = (s) => s.cols.length === 1 && s.cols[0].length === 0;

  /** Coloca una sección sobre el estado s; devuelve si alguna parte quedó en una hoja anterior a la última. */
  function place(s, sec, si) {
    const items = sec.items;
    let started = false, split = false;
    const col = () => s.cols[s.cols.length - 1];
    const put = (it) => { col().push({ ...it, sec: si }); s.used += h(it); started = true; };
    const nextCol = () => {
      if (s.cols.length === 2) {
        s.pages.push(s.cols); s.cols = [[]]; s.used = 0;
        if (started) { split = true; const c = { ...continued(sec.title), cont: true }; col().push({ ...c, sec: si }); s.used += h(c); }
      } else { s.cols.push([]); s.used = 0; }
    };
    items.forEach((it, i) => {
      const hgt = h(it);
      // un párrafo que no cabe se reparte: primero el hueco que queda, luego columnas nuevas
      if (it.kind === 'p' && s.used + hgt > colH && it.lines.length > 3) {
        let lines = it.lines;
        while (lines.length) {
          let fit = Math.floor((colH - s.used - 6) / lh);
          if (fit < 3) { nextCol(); fit = Math.floor((colH - s.used - 6) / lh); }
          const part = { ...it, kind: 'p', lines: lines.slice(0, fit) };
          put(part);
          lines = lines.slice(fit);
        }
        return;
      }
      // el espacio entre secciones: al principio de una columna, o si no cabe, se omite
      if (it.kind === 'gap') { if (s.used > 0 && s.used + hgt <= colH) put(it); return; }
      let need = hgt;
      // un elemento «keep» (p. ej. el día del diario) no se queda solo al final de una columna
      if (it.keep && items[i + 1]) need += Math.min(h(items[i + 1]), 3 * lh + 6);
      // el título de una antena se queda con sus primeras 4 líneas
      if (it.kind === 'head') for (let k = i + 1; k < items.length && k <= i + 4 && ['kv', 'p', 'bullet'].includes(items[k].kind); k++) need += h(items[k]);
      // un título nunca se queda solo al final de una columna (va con al menos 3 líneas de lo siguiente)
      else if (it.kind === 'title' || it.kind === 'thead') need += Math.min(h(items[i + 1] || { kind: 'gap' }), 3 * lh + 6) + (it.kind === 'title' && items[i + 1]?.kind === 'thead' ? h(items[i + 2]) : 0);
      // la tabla resumen se mantiene entera si cabe en una columna
      if (it.kind === 'title' && items[i + 1]?.kind === 'thead') {
        let tot = hgt;
        for (let k = i + 1; k < items.length && (items[k].kind === 'thead' || items[k].kind === 'trow'); k++) tot += h(items[k]);
        if (tot <= colH) need = tot;
      }
      if (s.used > 0 && s.used + need > colH) {
        nextCol();
        if (it.kind === 'trow') put({ kind: 'thead' }); // repite la cabecera de la tabla
      }
      put(it);
    });
    return split;
  }

  sections.forEach((sec, si) => {
    const before = clone(st);
    const fromEmpty = emptyPage(st);
    if (!place(st, sec, si) || fromEmpty) return;
    // cruzó de hoja: si cabe en una hoja vacía, empieza en hoja nueva; si es más larga que una hoja, se queda así
    const trial = { pages: [], cols: [[]], used: 0 };
    if (place(trial, sec, si)) return;
    st = before;
    st.pages.push(st.cols); st.cols = [[]]; st.used = 0;
    place(st, sec, si);
  });
  if (st.cols.some((c) => c.length)) st.pages.push(st.cols);
  return st.pages;
}
