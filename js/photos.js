import { icon } from './svg.js';
// Fotos: hacer/elegir, pie de foto, ordenar, borrar y EDITAR (marcas movibles)
import { h, toast, compressImage, confirmDelete, modal } from './ui.js';
import { listPhotos, addPhoto, updatePhoto, deletePhoto, ensurePhotoData, fetchFullPhoto } from './store.js';
import { waitFull as startWait } from './photo-wait.js';
import { PHOTO_EQUIPMENT, PHOTO_SERIAL, STAGES, elementPhotoRank, elementName } from './elements.js';
import { tr } from './i18n.js';
import { thumbFor } from './annot.js';
import { openAssistant, aiEnabled } from './ai.js';
import { toggleSel, allSel, deleteSummary, deleteConsequence, assignPlan } from './photo-select.js';

// El editor de fotos se carga al abrirlo: si no llega (sin conexión durante una actualización a medias), solo falla
// abrir el editor, no la app. El reintento lo pide con otra URL porque el navegador recuerda la carga fallida de cada URL.
let editorTry = 0, editorOpening = false;
async function loadEditor() {
  try { return await import(editorTry ? `./annot-editor.js?retry=${editorTry}` : './annot-editor.js'); }
  catch (e) { editorTry++; throw e; }
}

/** Nombre corto de la categoría de una foto, para la etiqueta dentro de un equipo. */
const CAT_ES = { [PHOTO_EQUIPMENT]: 'Equipo', [PHOTO_SERIAL]: 'Nº de serie', EXTERIOR: 'Exterior', INTERIOR: 'Interior', 'EXTERIOR BEFORE': 'Exterior antes', 'INTERIOR BEFORE': 'Interior antes', GENERAL: 'General', 'SPEED TESTS': 'Pruebas', EXISTING: 'Existente' };

/**
 * Fotos de una categoría (como siempre) o, con opts.equipmentId, las de un equipo (v2.14).
 * opts:
 *  equipmentId: muestra todas las fotos ligadas a ese equipo, de cualquier categoría
 *  add:         botones para añadir [{ category, label }] (por defecto, «Hacer foto» y «Galería» de la categoría)
 *  elements():  equipos a los que se puede ligar una foto [{ id, es, sub }] → selector «Equipo» en cada foto
 *  stages():    true si se ofrece la etapa (antes / durante / después), en VSAT / TVRO
 *  compact:     miniaturas pequeñas (dentro de la tarjeta del equipo)
 */
export function photosField(report, category, ro, dc = () => ({}), opts = {}) {
  const grid = h('div', { class: `photos${opts.compact ? ' compact' : ''}` }, h('div', { class: 'skel', style: { aspectRatio: '4/3' } }), h('div', { class: 'skel', style: { aspectRatio: '4/3' } }));
  const status = h('div', { class: 'muted small mt' });
  let photos = [];
  const byElement = !!opts.equipmentId;
  const matches = (p) => (byElement ? p.equipment_id === opts.equipmentId : p.category === category);

  async function refresh() {
    photos = (await listPhotos(report.id, { cachedFirst: true })).filter(matches);
    if (byElement) photos.sort((a, b) => elementPhotoRank(a) - elementPhotoRank(b) || a.sort - b.sort);
    draw();
    if (photos.some((p) => !p.dataUrl) && navigator.onLine) {
      status.textContent = 'Descargando fotos…';
      try { await ensurePhotoData(photos); status.textContent = ''; draw(); } catch { status.textContent = 'Algunas fotos se verán cuando haya conexión.'; }
    }
  }

  function draw() {
    grid.innerHTML = '';
    if (sel && !photos.length) sel = null; // no queda ninguna: se sale del modo
    grid.classList.toggle('selecting', !!sel);
    drawSel();
    if (!photos.length) grid.appendChild(h('div', { class: 'muted', style: { gridColumn: '1 / -1' } }, 'Sin fotos todavía.'));
    if (sel) { photos.forEach((p) => grid.appendChild(selCard(p))); return; }
    photos.forEach((p, i) => {
      const img = h('img', { alt: '', loading: 'lazy', onclick: () => (!ro ? edit(p) : null) });
      thumbFor(p).then((src) => { img.src = src || ''; });
      const pic = p.dataUrl || p.thumbData ? img : h('div', { class: 'ph-empty' }, icon('cloud', { size: 26 }));
      if (!ro) longPress(pic, p);
      grid.appendChild(h('div', { class: 'photo', 'data-id': p.id },
        pic,
        // v2.18.1: las etiquetas juntas en una fila que salta de línea si no caben
        h('div', { class: 'ph-badges' },
          !p.uploaded || p.pendingMeta ? h('span', { class: 'badge warn tiny ph-pending' }, 'Por subir') : null,
          p.annots?.length ? h('span', { class: 'badge tiny' }, `${p.annots.length} marca(s)`) : null,
          byElement ? h('span', { class: `badge tiny ph-cat${p.category === PHOTO_SERIAL ? ' sn' : ''}` }, CAT_ES[p.category] || p.category) : null),
        h('input', { placeholder: p.category === PHOTO_SERIAL ? 'Pie de foto (opcional)' : 'Pie de foto', value: p.caption || '', disabled: ro, onchange: async (e) => { p.caption = e.target.value; await updatePhoto(p, { caption: p.caption }); } }),
        linkSelect(p), stageSelect(p), clientSwitch(p),
        ro ? null : h('div', { class: 'tools' },
          h('button', { type: 'button', class: 'btn small', title: 'Mover a la izquierda', 'aria-label': 'Mover a la izquierda', onclick: () => move(i, -1) }, '◀'),
          h('button', { type: 'button', class: 'btn small', title: 'Editar / marcar', 'aria-label': 'Editar', onclick: () => edit(p) }, icon('edit', { size: 17 })),
          aiEnabled() ? h('button', { type: 'button', class: 'btn small ai-ph-btn', title: 'Replanteo con IA', 'aria-label': 'Imagen con IA', disabled: !p.dataUrl, onclick: () => openAssistant({ report, mode: 'image', photo: p, onAddImage: onFiles }) }, '✦') : null,
          h('button', { type: 'button', class: 'btn small danger', title: 'Borrar', 'aria-label': 'Borrar', onclick: () => remove(p) }, icon('trash', { size: 17 })),
          h('button', { type: 'button', class: 'btn small', title: 'Mover a la derecha', 'aria-label': 'Mover a la derecha', onclick: () => move(i, 1) }, '▶'))));
    });
  }

  // v2.33: interruptor «Para el cliente» (verde = va en la versión para el cliente). La misma foto puede verse también
  // en la tarjeta de su equipo: al cambiarlo se avisa a las demás cuadrículas del informe para que se pongan al día.
  function clientSwitch(p) {
    if (!opts.client) return null;
    const inp = h('input', { type: 'checkbox', role: 'switch', checked: !!opts.client.get(p), disabled: ro, 'aria-label': 'Para el cliente',
      onchange: (e) => { opts.client.set(p, e.target.checked); window.dispatchEvent(new CustomEvent('photos-changed', { detail: { reportId: report.id } })); } });
    return h('label', { class: `switch ph-client${ro ? ' dis' : ''}` }, inp, h('span', { class: 'track' }, h('span', { class: 'thumb' })), h('span', { class: 'sw-label' }, 'Para el cliente'));
  }

  // v2.32: modo «Seleccionar» (como la galería del móvil): fotos en pequeño, tocar marca o desmarca, borrar las marcadas
  let sel = null; // null fuera del modo; dentro, los id marcados
  let skipClick = false; // la pulsación larga entró en el modo: el toque que la termina no hace nada más
  const selHead = h('div'), selFoot = h('div', { class: 'ph-selfoot' });
  grid.addEventListener('pointerdown', () => { skipClick = false; }, true);
  grid.addEventListener('click', (e) => { if (skipClick) { skipClick = false; e.stopPropagation(); e.preventDefault(); } }, true);

  function drawSel() {
    selHead.innerHTML = ''; selFoot.innerHTML = '';
    if (ro) return;
    if (!sel) {
      if (photos.length) selHead.appendChild(h('div', { class: 'ph-selrow' }, h('button', { type: 'button', class: 'btn small', onclick: () => { sel = new Set(); draw(); } }, 'Seleccionar')));
      return;
    }
    const s = deleteSummary(photos, sel); // cuenta solo las que se ven: una que ya no está no suma
    selHead.appendChild(h('div', { class: 'ph-selbar' },
      h('strong', {}, `${s.count} seleccionada(s)`),
      h('button', { type: 'button', class: 'btn small', onclick: () => { sel = allSel(photos); draw(); } }, 'Todas'),
      h('button', { type: 'button', class: 'btn small', onclick: () => { sel = null; draw(); } }, 'Cancelar')));
    if (opts.elements?.().length) selFoot.appendChild(h('button', { type: 'button', class: 'btn', disabled: !s.count, onclick: assignSel }, 'Asignar a…')); // v2.36
    selFoot.appendChild(h('button', { type: 'button', class: 'btn danger', disabled: !s.count, onclick: removeSel }, icon('trash', { size: 17 }), `Eliminar ${s.count} foto(s)`));
  }
  function selCard(p) {
    const pic = p.dataUrl || p.thumbData ? h('img', { alt: '', loading: 'lazy', draggable: 'false' }) : h('div', { class: 'ph-empty' }, icon('cloud', { size: 22 }));
    if (pic.tagName === 'IMG') thumbFor(p).then((src) => { pic.src = src || ''; });
    const card = h('button', { type: 'button', class: 'photo ph-sel', 'data-id': p.id, 'aria-label': `Foto ${photos.indexOf(p) + 1}`,
      oncontextmenu: (e) => e.preventDefault(),
      onclick: () => { sel = toggleSel(sel, p.id); mark(); drawSel(); } }, pic);
    // se marca sin volver a dibujar la cuadrícula (las miniaturas no parpadean)
    const mark = () => {
      const on = sel.has(p.id);
      card.classList.toggle('on', on); card.setAttribute('aria-pressed', String(on));
      card.querySelector('.ph-check')?.remove();
      if (on) card.appendChild(h('span', { class: 'ph-check', 'aria-hidden': 'true' }, icon('check', { size: 16 })));
    };
    mark();
    return card;
  }
  /** Mantener pulsada una foto (500 ms sin moverse más de 10 px) entra en el modo con ella marcada. */
  function longPress(el, p) {
    let t = null, x0 = 0, y0 = 0;
    const stop = () => { clearTimeout(t); t = null; };
    el.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      x0 = e.clientX; y0 = e.clientY; stop();
      t = setTimeout(() => { t = null; skipClick = true; sel = new Set([p.id]); draw(); }, 500);
    });
    el.addEventListener('pointermove', (e) => { if (t && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop(); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, stop);
    el.addEventListener('contextmenu', (e) => e.preventDefault()); // sin el menú del sistema de la imagen
  }
  async function removeSel() {
    const s = deleteSummary(photos, sel);
    if (!s.count) return;
    if (!(await confirmDelete({ ...dc(), equipment: null, value: `${s.count} foto(s)`,
      dependents: s.marks ? [`${s.marks} marca(s) dibujada(s) sobre las fotos`] : [],
      consequence: deleteConsequence(s) }))) return; // al cancelar se sigue en el modo, con lo marcado
    for (const p of s.photos) await deletePhoto(p); // igual que una a una
    const gone = new Set(s.photos.map((p) => p.id));
    photos = photos.filter((x) => !gone.has(x.id)); sel = null; draw();
  }

  /** v2.36: «Asignar a…»: lista de equipos del informe; al tocar uno, todas las marcadas pasan a ser suyas. */
  function assignSel() {
    const s = assignPlan(photos, sel);
    if (!s.count) return;
    const pick = async (id, name) => {
      m.close();
      const list = s.to(id);
      for (const p of list) { p.equipment_id = id; await updatePhoto(p, { equipment_id: id }); } // igual que con el selector de cada foto
      sel = null; await refresh();
      toast(id ? `${s.count} foto(s) asignada(s) a ${name}` : `${s.count} foto(s) sin equipo`);
    };
    const row = (id, name, sub) => h('button', { type: 'button', class: `btn ph-assign${s.current === id ? ' on' : ''}`, onclick: () => pick(id, name) },
      h('span', id ? { 'data-nt': '' } : {}, name), sub ? h('span', { class: 'muted small', 'data-nt': '' }, sub) : null, s.current === id ? icon('check', { size: 17 }) : null);
    const m = modal(`Asignar ${s.count} foto(s) a…`, h('div', { class: 'ph-assign-list' },
      opts.elements().map((el) => row(el.id, elementName(el, tr), el.sub)),
      s.canClear ? row('', 'Sin equipo') : null),
      [h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, 'Cancelar')]);
  }

  // Equipo al que pertenece la foto (las de «Equipo» y «Nº de serie» no pueden quedarse sin equipo)
  function linkSelect(p) {
    const els = opts.elements?.() || [];
    if (!els.length) return null;
    const own = p.category === PHOTO_EQUIPMENT || p.category === PHOTO_SERIAL;
    const cur = els.find((el) => el.id === p.equipment_id);
    return h('select', { class: 'ph-link', disabled: ro, title: cur ? [elementName(cur, tr), cur.sub].filter(Boolean).join(' · ') : 'Equipo de esta foto', 'aria-label': 'Equipo de esta foto',
      onchange: async (e) => { p.equipment_id = e.target.value; await updatePhoto(p, { equipment_id: p.equipment_id }); } },
      own ? null : h('option', { value: '' }, 'Sin equipo'),
      els.map((el) => h('option', { value: el.id, selected: p.equipment_id === el.id, 'data-nt': '' }, shortElement(el))));
  }
  // v2.18.1: nombre corto para el selector (cabe en la tarjeta de la foto del móvil): «Antena Starlink 1 · S/N …000123»
  // (el modelo y el S/N completos quedan en el «title» del selector y en la cabecera del grupo de fotos)
  function shortElement(el) {
    return elementName(el, tr);
  }
  function stageSelect(p) {
    if (!opts.stages?.() && !p.stage) return null;
    return h('select', { class: 'ph-stage', disabled: ro, title: 'Etapa', 'aria-label': 'Etapa',
      onchange: async (e) => { p.stage = e.target.value; await updatePhoto(p, { stage: p.stage }); } },
      h('option', { value: '' }, 'Etapa: —'), STAGES.map((s) => h('option', { value: s.v, selected: p.stage === s.v }, s.es)));
  }

  async function onFiles(files, cat = category) {
    const list = [...(files || [])];
    // el orden se cuenta sobre todas las fotos del informe: así las de un equipo no chocan con las de su categoría
    const all = await listPhotos(report.id, { cachedFirst: true });
    let sort = all.length ? Math.max(...all.map((p) => Number(p.sort) || 0)) + 1 : 0;
    const extra = byElement ? { equipment_id: opts.equipmentId } : {};
    for (const [n, f] of list.entries()) {
      status.textContent = `Preparando ${n + 1}/${list.length}…`;
      try {
        const p = await addPhoto(report.id, cat, await compressImage(f), sort++, extra);
        photos.push(p); draw();
        if (cat === PHOTO_SERIAL && opts.onSerialPhoto) opts.onSerialPhoto(p); // v2.18: leer el S/N de la foto
      }
      catch { toast(`No se pudo leer ${f.name} (formato no compatible)`); }
    }
    status.textContent = navigator.onLine ? 'Se suben solas en segundo plano.' : 'Sin conexión: se subirán al volver la cobertura.';
  }

  async function move(i, dir) {
    const j = i + dir; if (j < 0 || j >= photos.length) return;
    const a = photos[i], b = photos[j];
    [a.sort, b.sort] = [b.sort, a.sort];
    await updatePhoto(a, { sort: a.sort }); await updatePhoto(b, { sort: b.sort });
    photos.sort((x, y) => x.sort - y.sort); draw();
  }
  async function remove(p) {
    const n = photos.findIndex((x) => x.id === p.id) + 1;
    const marks = p.annots?.length || 0;
    if (!(await confirmDelete({ ...dc(), equipment: null, value: [`Foto ${n}`, (p.caption || '').trim()].filter(Boolean).join(' · '),
      dependents: marks ? [`${marks} marca(s) dibujada(s) sobre la foto`] : [],
      consequence: p.uploaded ? 'la foto se borrará de este informe y de la nube al sincronizar.' : 'la foto se borrará de este dispositivo (todavía no se había subido).' }))) return;
    await deletePhoto(p); photos = photos.filter((x) => x.id !== p.id); draw();
  }
  async function edit(p) {
    if (!p.dataUrl) { // v2.24.1 F2: aviso mientras llega la imagen completa; al llegar, se abre el editor solo
      if (!(await waitFull(p))) return;
      draw();
    }
    if (editorOpening) return; // dos toques seguidos no abren dos editores
    editorOpening = true;
    let openPhotoEditor;
    try { ({ openPhotoEditor } = await loadEditor()); }
    catch { return toast('No se pudo abrir el editor. Conéctate a internet y vuelve a intentarlo.', 6000); }
    finally { editorOpening = false; }
    openPhotoEditor(p, {
      caption: p.caption || '',
      delInfo: () => ({ ...dc(), equipmentLabel: 'Foto', equipment: [`Foto ${photos.findIndex((x) => x.id === p.id) + 1}`, (p.caption || '').trim()].filter(Boolean).join(' · ') }),
      onSave: async (annots, caption) => {
        p.annots = annots; p.caption = caption;
        await updatePhoto(p, { annots, caption });
        draw();
      },
    });
  }

  /** Hoja «Cargando la foto en calidad completa…» (spec 5.5): la miniatura, el indicador y, si falla, «Reintentar».
   *  true cuando la imagen llegó; false si se cerró antes. */
  function waitFull(p) {
    return new Promise((resolve) => {
      let ok = false, w = null;
      const pic = p.thumbData ? h('img', { class: 'ph-wait-pic', alt: '' }) : h('div', { class: 'ph-wait-pic ph-empty' }, icon('cloud', { size: 40 }));
      if (p.thumbData) thumbFor(p).then((src) => { pic.src = src || p.thumbData; });
      const msg = h('p', { class: 'ph-wait-msg' });
      const bar = h('div', { class: 'ph-wait-bar', role: 'progressbar', 'aria-label': 'Cargando' }, h('span'));
      const retry = h('button', { type: 'button', class: 'btn primary', hidden: true, onclick: () => w && w.retry() }, 'Reintentar');
      const m = modal('Foto', h('div', { class: 'ph-wait' }, pic, msg, bar), [retry, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, 'Cerrar')],
        { onClose: () => { if (w) w.cancel(); if (!ok) resolve(false); } });
      w = startWait({ load: () => fetchFullPhoto(p), onState: (st) => {
        if (st === 'loading') { msg.textContent = 'Cargando la foto en calidad completa…'; bar.hidden = false; retry.hidden = true; }
        else if (st === 'slow') msg.textContent = 'Va lento por la cobertura; puedes esperar o cerrar y volver luego';
        else if (st === 'failed') { msg.textContent = navigator.onLine ? 'No se pudo cargar la foto.' : 'Sin conexión: la foto se cargará al volver la cobertura.'; bar.hidden = true; retry.hidden = false; }
        else if (st === 'ready') { ok = true; m.close(); resolve(true); }
      } });
    });
  }

  let pickCat = category; // categoría del botón pulsado (equipo o nº de serie)
  const fileInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: (e) => { onFiles(e.target.files, pickCat); e.target.value = ''; } });
  const camInput = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: (e) => { onFiles(e.target.files, pickCat); e.target.value = ''; } });
  // Otra parte del paso (la tarjeta del equipo, la categoría) cambió una foto de este informe: se vuelve a leer
  const onChanged = (e) => {
    if (!grid.isConnected) { window.removeEventListener('photos-changed', onChanged); window.removeEventListener('photos-refreshed', onChanged); return; }
    if (e.detail?.reportId === report.id) refresh();
  };
  window.addEventListener('photos-changed', onChanged);
  window.addEventListener('photos-refreshed', onChanged);
  // v2.24.1 F2: una foto terminó de subirse: se quita su «Por subir» sin redibujar (no corta lo que se esté escribiendo)
  const onSynced = (e) => {
    if (!grid.isConnected) { window.removeEventListener('photo-synced', onSynced); return; }
    const d = e.detail || {};
    const p = d.reportId === report.id ? photos.find((x) => x.id === d.id) : null;
    if (!p) return;
    p.uploaded = d.uploaded; p.pendingMeta = d.pendingMeta;
    if (p.uploaded && !p.pendingMeta) [...grid.querySelectorAll('.photo')].find((el) => el.dataset.id === p.id)?.querySelector('.ph-pending')?.remove();
  };
  window.addEventListener('photo-synced', onSynced);
  refresh();
  const buttons = opts.add
    ? opts.add.map((a, i) => h('button', { type: 'button', class: `btn${i === 0 ? ' primary' : ''}${opts.compact ? ' small' : ''}`, onclick: () => { pickCat = a.category; camInput.click(); } }, icon('camera', { size: opts.compact ? 16 : 20 }), a.label))
      .concat(h('button', { type: 'button', class: `btn${opts.compact ? ' small' : ''}`, title: 'Galería', 'aria-label': 'Galería', onclick: () => { pickCat = opts.add[0].category; fileInput.click(); } }, icon('image', { size: opts.compact ? 16 : 20 }), opts.compact ? '' : 'Galería'))
    : [h('button', { type: 'button', class: 'btn primary', onclick: () => { pickCat = category; camInput.click(); } }, icon('camera'), 'Hacer foto'),
      h('button', { type: 'button', class: 'btn', onclick: () => { pickCat = category; fileInput.click(); } }, icon('image'), 'Galería')];
  return h('div', {}, selHead, grid, selFoot,
    ro ? null : h('div', { class: 'row wrap mt' }, buttons),
    fileInput, camInput, status);
}
