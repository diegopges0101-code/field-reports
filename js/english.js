import { TEMPLATES, allFields, docTitle, jobType, modality, JOB_TYPES } from './templates.js';
import { PHOTO_ORDER, photoSectionTitle, customTitle, sectionName } from './photo-sections.js';
import { clientFilter } from './photo-client.js';
import { photoElements, elementPhotoRank, PHOTO_SERIAL, STAGES } from './elements.js';
import { LOG_KIND, logPeople, logTotals, sortedLog, entryHasContent, hoursOf, fmtHours, entryAuthor } from './worklog.js';
import { oneValue, bandText } from './multi.js';
import { fieldUnits, unitValues, unitData, unitPath, unitFilled } from './units.js';
import { antennaSystem, unitSystem } from './systems.js';
import { plainMarks } from './marks.js';
/** Campos de las antenas 2, 3… con «Otro» que se traducen (textos descriptivos, no datos técnicos). */
const EXTRA_TR = { role: 'Función', location: 'Emplazamiento', surface: 'Tipo de superficie' };
/** Accesorios y dispositivos de antenas fuera de Starlink/Peplink (módem, BUC, LNB…). */
const partType = (p) => (p.type === 'Other' ? (p.typeOther ?? '').trim() || 'Other' : p.type || 'Other');
const partName = (p) => [partType(p), [p.brand, p.model].map((x) => (x ?? '').trim()).filter(Boolean).join(' ')].filter(Boolean).join(': ');
/** Antena escrita a mano: "Intellian v240MT 2.4 m" + "Ku band · Stabilized maritime". */
export function freeAntenna(e, modelKey) {
    const model = (e[modelKey] ?? '').trim();
    const brand = (e.brand ?? '').trim();
    const dia = (e.diameter ?? '').toString().trim();
    const name = [brand && !model.toLowerCase().includes(brand.toLowerCase()) ? brand : '', model, dia ? `${dia} ${e.dunit || 'm'}` : ''].filter(Boolean).join(' ');
    // v2.11: varias bandas y valores personalizados («Otro»); los informes antiguos tienen un único texto
    const band = bandText(e);
    const antType = oneValue(e, 'antType');
    const specs = [band ? `${band} band${band.includes(', ') ? 's' : ''}` : '', antType].filter(Boolean).join(' · ');
    return { name, specs, band, antType, free: !!(brand || dia || band || antType) };
}
export function getTranslatables(r, photos, people = []) {
    const t = TEMPLATES[r.type];
    const d = r.data;
    const out = [];
    const pushOut = (path, label, text) => {
        if (typeof text === 'string' && text.trim())
            out.push({ path, label, text: text.trim() });
    };
    const push = pushOut;
    // v2.22: campos de cada antena. Ruta «campo.antena.subcampo»; los valores de antes conservan su ruta de siempre.
    const perAntenna = (f) => fieldUnits(r.type, d, f).forEach((u) => {
        const { values, legacy } = unitValues(f, d, u);
        const ud = unitData(f, d, values, u);
        const who = u.general ? '' : f.units === 'surveyExtra' ? `Antena ${u.n} – ` : `${u.el?.es || `Antena ${u.n}`} – `;
        for (const sf of f.fields) pushField(sf, ud, legacy ? '' : `${f.key}.${u.id}.`, who);
    });
    for (const f of allFields(t)) {
        if (f.type === 'perAntenna') {
            if (!f.showIf || f.showIf(d)) perAntenna(f);
            continue;
        }
        pushField(f, d, '', '');
    }
    function pushField(f, d, pre, who) {
        if (f.showIf && !f.showIf(d))
            return;
        const v = d[f.key];
        const push = (path, label, text) => pushOut(pre + path, who + label, text);
        if (f.type === 'textarea' || (f.type === 'text' && f.translatable))
            push(f.key, f.label, v);
        if (f.type === 'chips' && f.allowOther && f.translatable !== false)
            push(`${f.key}.other`, `${f.label} (otro)`, v?.other);
        if (f.type === 'select' && f.allowOther && v === '__other')
            push(`${f.key}_other`, f.label, d[`${f.key}_other`]);
        if (f.type === 'segments')
            v?.forEach((s, i) => push(`${f.key}.${s.id}.desc`, `${f.label} – tramo ${i + 1}`, s.desc));
        if (f.type === 'equipment')
            v?.forEach((e) => {
                push(`${f.key}.${e.id}.notes`, `Notas equipo ${e.model === '__other' ? e.modelOther ?? '' : e.model || ''}`.trim(), e.notes);
                (e.parts ?? []).forEach((p) => push(`${f.key}.${e.id}.p.${p.id}`, `Notas accesorio ${partName(p)}`.trim(), p.notes));
            });
        if (f.type === 'antennaMount')
            (v?.parts ?? []).forEach((p) => push(`${f.key}.p.${p.id}`, `Notas accesorio ${partName(p)}`.trim(), p.notes));
        if (f.type === 'existingAntennas')
            v?.forEach((e, i) => push(`${f.key}.${e.id}.notes`, `Instalación existente ${i + 1} – notas`, e.notes));
        if (f.type === 'antennaList')
            v?.forEach((a, i) => {
                push(`${f.key}.${a.id}.notes`, `Antena ${i + 2} – notas`, a.notes);
                Object.entries(EXTRA_TR).forEach(([k, lbl]) => { if (a[k] === '__other') push(`${f.key}.${a.id}.${k}`, `Antena ${i + 2} – ${lbl} (otro)`, oneValue(a, k)); });
                (a.parts ?? []).forEach((p) => push(`${f.key}.${a.id}.p.${p.id}`, `Notas accesorio ${partName(p)}`.trim(), p.notes));
            });
        if (f.type === 'worklog')
            v?.forEach((e) => {
                push(`${f.key}.${e.id}.desc`, `Diario ${e.date || ''} – qué se hizo`, e.desc);
                // v2.34: lo que hizo cada persona (e.work[clave])
                const ppl = logPeople(d, people);
                Object.entries(e.work ?? {}).forEach(([k, txt]) => push(`${f.key}.${e.id}.work.${k}`,
                    `Diario ${e.date || ''} – qué hizo ${ppl.find((p) => p.key === k)?.name || (k.startsWith('x:') ? k.slice(2) : k)}`, txt));
                push(`${f.key}.${e.id}.issues`, `Diario ${e.date || ''} – incidencias`, e.issues);
                push(`${f.key}.${e.id}.internal`, `Diario ${e.date || ''} – nota interna`, e.internal);
            });
        if (f.type === 'repeat')
            v?.forEach((row, i) => f.columns.forEach((c) => {
                if (c.showIf && !c.showIf(row)) return;
                if (c.translatable) push(`${f.key}.${row.id}.${c.key}`, `${f.itemLabel} ${i + 1} – ${c.label}`, row[c.key]);
                if (c.otherValue && row[c.key] === c.otherValue) push(`${f.key}.${row.id}.${c.key}Other`, `${f.itemLabel} ${i + 1} – ${c.label}`, row[`${c.key}Other`]);
            }));
        if (f.type === 'tasks') // v2.17: solo salen en la versión interna
            v?.forEach((t, i) => {
                push(`${f.key}.${t.id}.title`, `Tarea ${i + 1} – qué hay que hacer`, t.title);
                push(`${f.key}.${t.id}.detail`, `Tarea ${i + 1} – detalle`, t.detail);
                push(`${f.key}.${t.id}.note`, `Tarea ${i + 1} – nota`, t.note);
            });
        if (f.type === 'customFields') // v2.25: campos con nombre propio de «Equipment details» (nombre y valor)
            v?.forEach((c, i) => {
                push(`${f.key}.${c.id}.label`, `Campo añadido ${i + 1} – nombre`, c.label);
                push(`${f.key}.${c.id}.value`, `Campo añadido ${i + 1} – valor`, c.value);
            });
        if (f.type === 'materialList')
            v?.forEach((m, i) => {
                if (m.type === 'Other')
                    push(`${f.key}.${m.id}.t`, `${f.label} – línea ${i + 1}`, m.typeOther);
                push(`${f.key}.${m.id}.desc`, `${f.label} – línea ${i + 1}`, m.desc);
                push(`${f.key}.${m.id}.notes`, `${f.label} – notas línea ${i + 1}`, m.notes);
            });
    }
    if (r.type === 'installation') {
        const tests = d.sl_tests ?? {};
        Object.keys(tests).forEach((k) => {
            const a = (d.equipment ?? []).find((e) => e.id === k);
            if (k === '_' || a) push(`sl_tests.${k}.notes`, `Notas pruebas Starlink ${a?.serial || a?.kit || ''}`.trim(), tests[k]?.notes);
        });
    }
    // v2.30: el título que un informe pone a un apartado de fotos
    Object.entries(d.photo_titles ?? {}).forEach(([cat, text]) => push(`photo_title.${cat}`, `Título de las fotos (${cat})`, text));
    photos.forEach((p, i) => {
        push(`photo.${p.id}`, `Foto ${i + 1} (${p.category})`, p.caption);
        (p.annots ?? []).forEach((a) => push(`photo.${p.id}.a.${a.id}`, `Foto ${i + 1} – texto en la imagen`, a.text));
    });
    return out;
}
/** Estado de traducción de un texto. */
export function trState(english, item) {
    const e = english[item.path];
    if (!e)
        return 'missing';
    if (e.status === 'failed')
        return 'failed';
    if (e.src !== item.text)
        return 'outdated';
    return e.status === 'edited' ? 'edited' : 'ok';
}
// Acciones sobre equipos existentes que implican retirarlos
const REMOVED = ['To be replaced', 'To be replaced – existing mount reused', 'To be replaced – existing mount and cable reused', 'To be removed (no replacement)'];
const UNIT_EN = { kit: ['kit', 'kits'], box: ['box', 'boxes'], roll: ['roll', 'rolls'] };
export function formatDate(iso) {
    if (!iso)
        return '';
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d)
        return iso;
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}
const clean = (s) => s.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim();
const lc1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
/** Dirección completa en una línea: "12 Rue X, 01200 Champfromier, Ain, Auvergne-Rhône-Alpes (FR-01), France (FR)" */
export function siteAddress(d) {
    const v = (k) => String(d[k] ?? '').trim();
    const region = v('region') ? v('region') + (v('region_code') ? ` (${v('region_code')})` : '') : v('region_code');
    const country = v('country') ? v('country') + (v('country_code') ? ` (${v('country_code')})` : '') : v('country_code');
    return [v('address'), [v('postcode'), v('city')].filter(Boolean).join(' '), region, country].filter(Boolean).join(', ');
}
/**
 * ctx.audience: 'client' (por defecto, el informe de siempre) o 'internal' (añade diario, horas y notas internas).
 * La versión del cliente no lee nada de lo interno: sale idéntica a la de antes de la v2.13.
 */
export function buildDoc(ctx) {
    const { report, photos, people } = ctx;
    const internal = ctx.audience === 'internal';
    const d = report.data ?? {};
    const english = report.english ?? {};
    const warnings = new Set();
    const t = TEMPLATES[report.type];
    const fieldByKey = Object.fromEntries(allFields(t).map((f) => [f.key, f]));
    const visible = (k) => { const f = fieldByKey[k]; return !f?.showIf || f.showIf(d); };
    // Traducción de un texto libre (si no hay traducción válida, se usa el original y se avisa)
    const direct = (d.input_lang ?? 'es') === 'en';
    const tx = (path, text, label) => {
        if (typeof text !== 'string' || !text.trim())
            return '';
        const src = text.trim();
        if (direct)
            return src; // escrito directamente en inglés: no hay nada que traducir
        const e = english[path];
        if (e && e.src === src && e.status !== 'failed' && e.en.trim())
            return e.en.trim();
        warnings.add(`Sin traducir: ${label ?? fieldByKey[path.split('.')[0]]?.label ?? path}`);
        return src;
    };
    const txt = (k) => (visible(k) ? tx(k, d[k]) : '');
    const sel = (k) => {
        if (!visible(k))
            return '';
        const v = d[k];
        if (v === '__other')
            return tx(`${k}_other`, d[`${k}_other`]);
        return typeof v === 'string' ? v : '';
    };
    const chips = (k) => {
        if (!visible(k))
            return [];
        const v = d[k];
        const arr = [...(v?.values ?? [])];
        const other = fieldByKey[k]?.translatable === false ? (v?.other ?? '').trim() : tx(`${k}.other`, v?.other);
        if (other)
            arr.push(...other.split(/\n|;/).map((s) => s.trim()).filter(Boolean));
        return arr;
    };
    const peopleNames = (k) => {
        const v = d[k];
        const names = (v?.ids ?? []).map((id) => people.find((p) => p.id === id)?.full_name).filter(Boolean);
        if (v?.other?.trim())
            names.push(...v.other.split(',').map((s) => s.trim()).filter(Boolean));
        return names.join(', ');
    };
    const nv = (k, unit) => { const n = visible(k) ? num(d[k]) : null; return n == null ? '' : `${n} ${unit}`; };
    // ---- v2.15 (fase 3): grupos repetibles, incidencias y contactos ----
    const plain = (k) => (visible(k) ? String(d[k] ?? '').trim() : '');
    const rows = (k) => (visible(k) && Array.isArray(d[k]) ? d[k] : []);
    const rcol = (k, r, i, c) => {
        const f = fieldByKey[k], col = f.columns.find((x) => x.key === c);
        const v = r[c];
        if (v == null || v === '' || (col.showIf && !col.showIf(r))) return '';
        const lbl = `${f.itemLabel} ${i + 1} – ${col.label}`;
        if (col.type === 'select') return col.otherValue && v === col.otherValue ? tx(`${k}.${r.id}.${c}Other`, r[`${c}Other`], lbl) || v : String(v);
        if (col.translatable) return tx(`${k}.${r.id}.${c}`, v, lbl);
        if (col.type === 'date') return formatDate(v);
        return String(v).trim();
    };
    const filled = (r) => Object.entries(r).some(([k, v]) => k !== 'id' && k !== 'internal' && k !== 'client' && v !== '' && v != null && v !== false);
    // ---- v2.22: campos de cada antena. Mismos ayudantes (sel, txt, nv…) sobre los valores de UNA antena.
    // Con datos en una sola antena el texto sale igual que antes; con varias, cada bloque lleva el nombre de su antena.
    const unitsOf = (key) => {
        const f = fieldByKey[key];
        if (!f || (f.showIf && !f.showIf(d)))
            return [];
        const fmap = Object.fromEntries(f.fields.map((sf) => [sf.key, sf]));
        return fieldUnits(report.type, d, f).map((u) => {
            const { values: v, legacy } = unitValues(f, d, u);
            const ud = unitData(f, d, v, u);
            const vis = (k) => { const sf = fmap[k]; return !sf?.showIf || sf.showIf(ud); };
            const path = (k) => unitPath(f, u, legacy, k);
            const lbl = (k) => `${u.general ? '' : f.units === 'surveyExtra' ? `Antena ${u.n} – ` : `${u.el?.es || ''} – `}${fmap[k]?.label || k}`;
            const H = {
                u, values: v, filled: unitFilled(v),
                name: u.general ? '' : f.units === 'surveyExtra' ? `Antenna ${u.n}` : [u.el?.enHead, u.el?.enSub].filter(Boolean).join(' – '),
                plain: (k) => (vis(k) ? String(v[k] ?? '').trim() : ''),
                txt: (k) => (vis(k) ? tx(path(k), v[k], lbl(k)) : ''),
                sel: (k) => (!vis(k) ? '' : v[k] === '__other' ? tx(path(`${k}_other`), v[`${k}_other`], lbl(k)) : typeof v[k] === 'string' ? v[k] : ''),
                nv: (k, unit) => { const n = vis(k) ? num(v[k]) : null; return n == null ? '' : `${n} ${unit}`; },
                chips: (k) => {
                    if (!vis(k)) return [];
                    const arr = [...(v[k]?.values ?? [])];
                    const other = fmap[k]?.translatable === false ? (v[k]?.other ?? '').trim() : tx(path(`${k}.other`), v[k]?.other, lbl(k));
                    if (other) arr.push(...other.split(/\n|;/).map((x) => x.trim()).filter(Boolean));
                    return arr;
                },
                rows: (k) => (vis(k) && Array.isArray(v[k]) ? v[k] : []),
                // v2.25: campos con nombre propio («+ Añadir campo»): [[nombre, valor]] traducidos
                custom: (k) => (vis(k) && Array.isArray(v[k]) ? v[k] : []).filter((r) => String(r.label ?? '').trim() && String(r.value ?? '').trim())
                    .map((r, i) => [tx(path(`${k}.${r.id}.label`), r.label, `${lbl(k)} ${i + 1} – nombre`), tx(path(`${k}.${r.id}.value`), r.value, `${lbl(k)} ${i + 1} – valor`)]),
                rcol: (k, r, i, c) => {
                    const sf = fmap[k], col = sf.columns.find((x) => x.key === c);
                    const x = r[c];
                    if (x == null || x === '' || (col.showIf && !col.showIf(r))) return '';
                    const l = `${lbl(k)} – ${sf.itemLabel} ${i + 1} – ${col.label}`;
                    if (col.type === 'select') return col.otherValue && x === col.otherValue ? tx(path(`${k}.${r.id}.${c}Other`), r[`${c}Other`], l) || x : String(x);
                    if (col.translatable) return tx(path(`${k}.${r.id}.${c}`), x, l);
                    if (col.type === 'date') return formatDate(x);
                    return String(x).trim();
                },
            };
            return H;
        });
    };
    /** Las antenas con algo escrito (y si hay que poner el nombre de cada una: solo con más de una). */
    // con nombre si hay varias con datos, o si la única con datos no es la primera (p. ej. solo la antena 2)
    const unitsWithData = (key) => { const all = unitsOf(key), us = all.filter((x) => x.filled); return { us, named: us.length > 1 || (us.length === 1 && all.length > 1 && us[0].u.idx > 0) }; };
    const CAUSE_LABEL = { Confirmed: 'Cause (confirmed)', 'Hypothesis (not confirmed)': 'Probable cause (not confirmed)' };
    const incidentList = rows('incidents').map((r, i) => ({ r, i })).filter(({ r }) => filled(r) && (internal || !r.internal));
    // función: P y KV se definen más abajo
    const incidentBlocks = () => incidentList.flatMap(({ r, i }, n) => {
        const col = (c) => rcol('incidents', r, i, c);
        const head = [col('type') || 'Incident', col('date')].filter(Boolean).join(' – ');
        const cause = r.cause_status === 'Unknown' ? 'Not identified' : col('cause');
        return [P(`${n + 1}. ${head}`, true), KV([
            ['Description', col('desc')],
            [CAUSE_LABEL[r.cause_status] || (r.cause_status === 'Unknown' ? 'Cause' : 'Possible cause'), cause],
            ['Impact', col('impact')],
            ['Action taken', col('action')],
            ['Status', col('status')],
            ['Follow-up by', col('owner')],
        ])];
    });
    const incidentsBrief = incidentList.map(({ r, i }) => {
        const col = (c) => rcol('incidents', r, i, c);
        return [col('type') && `${col('type')}:`, col('desc') || col('action'), col('status') && `(${col('status')})`].filter(Boolean).join(' ');
    }).filter(Boolean);
    const contactLines = rows('contacts').map((r, i) => ({ r, i })).filter(({ r }) => filled(r) && (internal || r.client)).map(({ r, i }) => {
        const col = (c) => rcol('contacts', r, i, c);
        return [col('name'), [col('role'), col('company')].filter(Boolean).join(', '), col('phone'), col('email'), col('notes')].filter(Boolean).join(' – ');
    }).filter(Boolean);
    const client = sel('client');
    const siteCode = (d.site_code ?? '').trim();
    const siteName = (d.site_name ?? '').trim();
    const isSurvey = report.type === 'survey';
    const FREE = ['OneWeb', 'VSAT', 'TVRO', 'Other'];
    /** Líneas de accesorios/dispositivos: "BUC: Norsat 3020 (x2) – S/N … – notas". */
    const partLines = (parts, base) => (parts ?? []).filter((p) => partName(p) && (p.brand || p.model || p.serial || p.notes || p.type === 'Other')).map((p) => {
        const n = tx(`${base}.p.${p.id}`, p.notes, `Notas accesorio ${partName(p)}`);
        return {
            label: `${partName(p)}${p.qty && p.qty > 1 ? ` (x${p.qty})` : ''}`,
            value: [p.serial?.trim() ? `S/N ${p.serial.trim()}` : '', n].filter(Boolean).join(' · '),
        };
    });
    const lineText = (x) => (x.value ? `${x.label} – ${x.value}` : x.label);
    /** Material con cantidades: "Mount / support: Starlink Wall Mount (x2) – New – original packaging – S/N … – notas". */
    const matLines = (key, withCond) => (visible(key) ? d[key] ?? [] : []).filter((m) => m.type).map((m, i) => {
        const lbl = `${fieldByKey[key]?.label ?? key} – línea ${i + 1}`;
        const type = m.type === 'Other' ? tx(`${key}.${m.id}.t`, m.typeOther, lbl) || 'Other' : m.type;
        const desc = tx(`${key}.${m.id}.desc`, m.desc, lbl);
        const q = num(m.qty), u = m.unit || 'pcs';
        const qty = q == null ? '' : u === 'pcs' ? `x${q}` : u === 'm' ? `${q} m` : `${q} ${UNIT_EN[u]?.[q === 1 ? 0 : 1] ?? u}`;
        return [`${type}${desc ? `: ${desc}` : ''}${qty ? ` (${qty})` : ''}`, withCond ? m.cond : '', (m.serial ?? '').trim() ? `S/N ${m.serial.trim()}` : '',
            tx(`${key}.${m.id}.notes`, m.notes, `${fieldByKey[key]?.label ?? key} – notas línea ${i + 1}`)].filter(Boolean).join(' – ');
    });
    const equipmentRows = (key) => (d[key] ?? []).flatMap((e) => {
        const man = e.manufacturer === 'Other' ? (e.manufacturerOther ?? '').trim() : ['OneWeb', 'VSAT', 'TVRO'].includes(e.manufacturer) ? e.manufacturer : '';
        const parts = FREE.includes(e.manufacturer) ? partLines(e.parts, `${key}.${e.id}`) : [];
        if (e.kind === 'accessory' && FREE.includes(e.manufacturer) && !(e.model || e.modelOther))
            return parts.map((p) => ({ ...p, label: man ? `${p.label} (${man})` : p.label }));
        const fa = e.kind === 'antenna' && FREE.includes(e.manufacturer) ? freeAntenna(e, 'modelOther') : null;
        if (!(e.model || e.modelOther || fa?.name))
            return parts;
        // Antena escrita a mano solo con el modelo (sin marca, diámetro ni banda): antes rompía el PDF (v2.13)
        const model0 = e.model === '__other' ? (e.modelOther ?? '') : (e.model || e.modelOther || '');
        let model;
        if (fa?.free) model = /antenn|dish|terminal/i.test(fa.name) ? fa.name : `${fa.name} antenna`;
        else model = man && !model0.toLowerCase().includes(man.toLowerCase()) ? `${man} ${e.kind === 'antenna' && !/antenn|dish|terminal/i.test(model0) ? 'antenna ' : ''}${model0}`.trim() : model0;
        const qty = e.qty && e.qty > 1 ? ` (x${e.qty})` : '';
        const mount = e.mount === '__other' ? (e.mountOther ?? '').trim() : e.mount;
        const idLabel = e.kind === 'sim' ? 'ICCID' : 'S/N';
        return [{
            label: `${model}${qty}`,
            value: [fa?.free ? man : '', fa?.specs ?? '', e.serial?.trim() ? `${idLabel} ${e.serial.trim()}` : '', e.kit?.trim() ? `Kit ${e.kit.trim()}` : '', mount ? `Mount: ${mount}` : ''].filter(Boolean).join(' · '),
        }, ...parts];
    });
    const sections = [];
    const add = (title, blocks) => {
        const b = blocks.filter((x) => !!x && (x.type !== 'p' || !!x.text) && (x.type !== 'bullets' || x.items.length > 0) && (x.type !== 'kv' || x.rows.length > 0));
        if (b.length)
            sections.push({ title, blocks: b });
    };
    const P = (text, bold = false) => (text ? { type: 'p', text, bold } : null);
    const B = (items) => (items.length ? { type: 'bullets', items } : null);
    const KV = (rows) => { const r = rows.filter(([, v]) => !!v); return r.length ? { type: 'kv', rows: r } : null; };
    const summary = [];
    let objective = [];
    let network = [];
    let projectEquipment = []; // v2.25: «Project Details» del PDF, una línea por equipo principal
    let result = '';
    if (isSurvey) {
        // ---------------- SURVEY ----------------
        objective = chips('objective');
        const objNotes = txt('objective_notes');
        const siteRef = [client, siteCode, siteName].filter(Boolean).join(' ');
        const scope = chips('scope');
        add('Purpose of the visit', [
            P(objective.length ? `The technical visit carried out on site ${siteRef} aimed to:` : ''),
            B(objective.map((s) => lc1(s))),
            P(objNotes),
            P(scope.length ? 'Scope of work:' : '', true),
            B(scope),
        ]);
        // ---- Instalación existente (sustitución, ampliación, reubicación, retirada)
        const existing = visible('existing') ? (d.existing ?? []) : [];
        const exSys = (e) => (e.system === '__other' ? (e.systemOther ?? '').trim() : e.system ?? '');
        const exName = (e) => { const s = exSys(e), m = (e.model ?? '').trim(); return [s && !m.toLowerCase().includes(s.toLowerCase()) ? s : '', m].filter(Boolean).join(' '); };
        const exCount = {};
        const exBlocks = existing.flatMap((e) => {
            const kind = e.kind === 'Other' || !e.kind ? 'Equipment' : e.kind;
            exCount[kind] = (exCount[kind] || 0) + 1;
            const notes = tx(`existing.${e.id}.notes`, e.notes, `Instalación existente – notas`);
            return [
                P(`Existing ${lc1(kind)} ${exCount[kind]}${exName(e) ? `: ${exName(e)}` : ''}${e.qty > 1 ? ` (x${e.qty})` : ''}`, true),
                KV([
                    ['Location', e.location ?? ''],
                    ['Mount', (e.mount ?? '').trim()],
                    ['Condition', e.cond ?? ''],
                    ['Planned action', e.action ?? ''],
                    ['Removed equipment', REMOVED.includes(e.action) ? e.dest ?? '' : ''],
                    ['S/N', (e.serial ?? '').trim()],
                    ['Notes', notes],
                ]),
            ];
        });
        const cutover = sel('cutover');
        add('Existing installation', [
            ...exBlocks,
            KV([['Service interruption during the works', cutover]]),
            P(txt('existing_notes')),
        ]);
        const am = (d.antenna ?? {});
        const mount = am.mount === '__other' ? (am.mountOther ?? '').trim() : am.mount ?? '';
        const loc = chips('location');
        const sys = am.system === '__other' ? (am.systemOther ?? '').trim() : (am.system ?? 'Starlink');
        const fam = sys === 'Starlink' ? null : freeAntenna(am, 'antenna');
        const amParts = sys === 'Starlink' ? [] : partLines(am.parts, 'antenna');
        // ---- Antenas 2, 3… del mismo sitio
        const extras = (visible('antennas_more') ? (d.antennas_more ?? []) : [])
            .filter((a) => a.antenna || a.brand || a.mount || a.location || a.role || a.notes || (a.system && a.system !== 'Starlink'));
        const exAnts = existing.filter((e) => e.kind === 'Antenna');
        const extraName = (a) => {
            const s = a.system === '__other' ? (a.systemOther ?? '').trim() : (a.system ?? 'Starlink');
            const f = s === 'Starlink' ? null : freeAntenna(a, 'antenna');
            return { sys: s, fam: f, name: f ? f.name : oneValue(a, 'antenna') };
        };
        // Opción de la lista o, con «Otro», sus valores personalizados traducidos
        const extraVal = (a, i, k) => (a[k] === '__other' ? tx(`antennas_more.${a.id}.${k}`, oneValue(a, k), `Antena ${i + 2} – ${EXTRA_TR[k]} (otro)`) : a[k] ?? '');
        const extraBlocks = extras.flatMap((a, i) => {
            const { sys: s, fam: f, name } = extraName(a);
            const q = num(a.qty) ?? 1;
            const rep = exAnts.findIndex((e) => e.id === a.replaces);
            const pl = s === 'Starlink' ? [] : partLines(a.parts, `antennas_more.${a.id}`);
            return [
                P(`Antenna ${i + 2}${q > 1 ? ` (x${q})` : ''}`, true),
                KV([
                    ['System', s],
                    ['Antenna', name],
                    ['Band', f ? f.band : ''],
                    ['Antenna type', f ? f.antType : ''],
                    ['Role', extraVal(a, i, 'role')],
                    ['Replaces', rep >= 0 ? `Existing antenna ${rep + 1}${exName(exAnts[rep]) ? ` (${exName(exAnts[rep])})` : ''}` : ''],
                    ['Location', extraVal(a, i, 'location')],
                    ['Surface', extraVal(a, i, 'surface')],
                    ['Mount', a.mount === '__other' ? (a.mountOther ?? '').trim() : a.mount ?? ''],
                    [s === 'Starlink' ? 'Sky view (Starlink app)' : 'Sky view', a.sky ?? ''],
                    ['Estimated cable length', num(a.cable_m) != null ? `approx. ${num(a.cable_m)} m` : ''],
                ]),
                P(a.no_drilling ? 'No drilling is recommended for this antenna, in order to preserve the integrity and waterproofing of the roof.' : ''),
                P(pl.length ? 'Accessories and devices to be used with this antenna:' : '', true),
                B(pl.map(lineText)),
                P(tx(`antennas_more.${a.id}.notes`, a.notes, `Antena ${i + 2} – notas`)),
            ];
        });
        const totalAnt = 1 + extras.reduce((n, a) => n + (num(a.qty) ?? 1), 0);
        add(extras.length ? 'Proposed antenna locations' : `Proposed ${sys ? sys + ' ' : ''}antenna location`, [
            P(extras.length ? `${totalAnt} antennas are proposed for this site.` : ''),
            P(extras.length ? 'Antenna 1' : '', true),
            KV([
                ['System', sys === 'Starlink' ? '' : sys],
                ['Antenna', fam ? fam.name : oneValue(am, 'antenna')],
                ['Band', fam ? fam.band : ''],
                ['Antenna type', fam ? fam.antType : ''],
                ['Location', loc.join(', ')],
                ['Surface', sel('surface')],
                ['Mount', mount],
                [sys === 'Starlink' ? 'Sky view (Starlink app)' : 'Sky view', sel('sky_view')],
            ]),
            P(amParts.length ? 'Accessories and devices to be used with this antenna:' : '', true),
            B(amParts.map(lineText)),
            P(d.no_drilling ? 'No drilling is recommended, in order to preserve the integrity and waterproofing of the roof.' : ''),
            P(txt('antenna_notes')),
            ...extraBlocks,
        ]);
        const segs = (d.route_segments ?? []).filter((s) => s.desc || s.length);
        const total = segs.reduce((a, s) => a + (num(s.length) ?? 0), 0);
        const cable = d.route_cable === '__other' ? (d.route_cable_other ?? '') : (d.route_cable ?? '');
        const protection = chips('route_protection');
        if (d.initial_route) {
            const reasons = chips('initial_reasons');
            const retained = sel('initial_retained');
            add('Analysis of the initially proposed route', [
                P(`The cable route initially proposed${client ? ` by ${client}` : ''} was inspected during the visit.`),
                KV([['Estimated length', nv('initial_length', 'm')], ['Decision', retained]]),
                P(retained === 'Not retained' && reasons.length ? 'This route was not retained for the following reasons:' : ''),
                retained === 'Not retained' ? B(reasons.map(lc1)) : null,
            ]);
        }
        // v2.22: el recorrido de las demás antenas (sin ellas, la sección sale igual que siempre)
        const routes = unitsOf('route_units').filter((x) => x.filled);
        const routeBlocks = (x) => {
            const sg = x.rows('route_segments').filter((sv) => sv.desc || sv.length);
            const tot = sg.reduce((a, sv) => a + (num(sv.length) ?? 0), 0);
            const cab = x.values.route_cable === '__other' ? (x.values.route_cable_other ?? '') : (x.values.route_cable ?? '');
            return [P(`Antenna ${x.u.n}`, true),
                B(sg.map((sv, j) => [sv.length ? `${sv.length} m` : '', tx(`route_units.${x.u.id}.route_segments.${sv.id}.desc`, sv.desc, `Antena ${x.u.n} – tramo ${j + 1}`)].filter(Boolean).join(' – '))),
                KV([
                    ['Estimated total length', tot ? `approx. ${tot} m` : ''],
                    ['Recommended cable', cab],
                    ['Cable protection', x.chips('route_protection').join(', ')],
                    ['Intermediate switch', x.values.switch_needed === true ? 'Required' : x.values.switch_needed === false ? 'Not required with the proposed route' : ''],
                ]),
                P(x.txt('route_notes'))];
        };
        const mainRoute = [
            P(segs.length ? 'Following the site inspection, the following route is proposed:' : ''),
            B(segs.map((s, i) => [s.length ? `${s.length} m` : '', tx(`route_segments.${s.id}.desc`, s.desc, `Tramo ${i + 1}`)].filter(Boolean).join(' – '))),
            KV([
                ['Estimated total length', total ? `approx. ${total} m` : ''],
                ['Recommended cable', cable],
                ['Cable protection', protection.join(', ')],
                ['Intermediate switch', d.switch_needed === true ? 'Required' : d.switch_needed === false ? 'Not required with the proposed route' : ''],
            ]),
            P(txt('route_notes')),
        ];
        add(routes.length ? 'Recommended cable routes' : 'Recommended cable route', [
            routes.length && mainRoute.some(Boolean) ? P('Antenna 1', true) : null,
            ...mainRoute,
            ...routes.flatMap(routeBlocks),
        ]);
        const access = chips('access');
        add('Work at height and access', [
            B(access),
            KV([['Maximum MEWP height', nv('mewp_height', 'm')]]),
            P(txt('access_notes')),
        ]);
        const dest = chips('destination');
        add('Arrival at the network infrastructure', [
            KV([['Destination', dest.join(', ')]]),
            P(txt('destination_notes')),
        ]);
        const onsite = equipmentRows('onsite_equipment');
        add('Equipment already available on site', [
            B(onsite.map(lineText)),
            P(txt('onsite_notes')),
        ]);
        // ---- Material dejado en el sitio (custodia hasta la instalación)
        const leftOn = d.left_on_site === true;
        const leftLines = leftOn ? matLines('left_items', true) : [];
        const leftChecks = chips('left_checks');
        add('Materials left on site', [
            P(leftLines.length ? 'The following items were left on site after the visit, pending the installation:' : ''),
            B(leftLines),
            KV([['Storage location', txt('left_storage')], ['Received / held by', leftOn ? (d.left_received_by ?? '').trim() : '']]),
            P(leftChecks.length ? 'Custody:' : '', true),
            B(leftChecks),
            P(txt('left_notes')),
        ]);
        const materials = chips('materials');
        const matList = matLines('materials_list', false);
        add('Materials to be supplied', [
            P(materials.length || matList.length ? 'Before planning the installation, the following items must be provided:' : ''),
            B([...materials, ...matList]),
            P(txt('materials_notes')),
        ]);
        const ppe = chips('ppe');
        const safety = chips('safety');
        add('Safety and PPE', [
            P(ppe.length ? 'Mandatory PPE:' : '', true),
            B(ppe),
            P(safety.length ? 'Safety requirements:' : '', true),
            B(safety),
            P(txt('safety_notes')),
        ]);
        result = sel('feasibility');
        add('Conclusion', [
            P(result ? `Result: ${result}.` : '', true),
            P(txt('conditions')),
            P(txt('conclusion')),
            P(txt('next_steps') ? `Next steps: ${txt('next_steps')}` : ''),
        ]);
        add('Incidents', incidentBlocks());
        add('Contacts', [B(contactLines)]);
        // Tabla resumen técnico (solo filas con dato)
        const initial = d.initial_route
            ? [nv('initial_length', 'm') ? `${nv('initial_length', 'm')}` : '', sel('initial_retained')].filter(Boolean).join(' – ')
            : '';
        [
            ['Site', [client, siteCode, siteName].filter(Boolean).join(' ')],
            ['GPS', (d.gps ?? '').trim()],
            ['Address', siteAddress(d)],
            ['Scope', scope.join(', ')],
            ['Existing installation', existing.length ? [...new Set(existing.map((e) => [exName(e) || e.kind, e.action && lc1(e.action)].filter(Boolean).join(' – ')))].join('; ') : ''],
            ['Service interruption', cutover],
            ['Installation', [sys === 'Starlink' || (fam?.name ?? oneValue(am, 'antenna')).toLowerCase().includes(sys.toLowerCase()) ? '' : sys, fam ? fam.name : oneValue(am, 'antenna')].filter(Boolean).join(' ')],
            ['Additional antennas', extras.map((a) => { const x = extraName(a); const q = num(a.qty) ?? 1; return [x.sys !== 'Starlink' && !x.name.toLowerCase().includes(x.sys.toLowerCase()) ? x.sys : '', x.name || 'antenna', q > 1 ? `(x${q})` : '', a.location ? `– ${extraVal(a, extras.indexOf(a), 'location')}` : ''].filter(Boolean).join(' '); }).join('; ')],
            ['Total antennas', extras.length ? String(totalAnt) : ''],
            ['Location', loc.join(', ')],
            ['Mount', mount],
            ['Initial route', initial],
            ['Proposed route', total ? `Approx. ${total} m` : ''],
            ['Cable', cable],
            ['Cable protection', protection.join(', ')],
            ['Intermediate switch', d.switch_needed === true ? 'Required' : d.switch_needed === false ? 'Not required' : ''],
            ['Destination', dest.join(', ')],
            ['Access', [access.join(', '), nv('mewp_height', 'm') ? `max. ${nv('mewp_height', 'm')}` : ''].filter(Boolean).join(' – ')],
            ['Materials left on site', leftLines.length ? `Yes – ${leftLines.length} item line${leftLines.length > 1 ? 's' : ''}${txt('left_storage') ? `, ${txt('left_storage')}` : ''}` : ''],
            ['PPE', ppe.length ? 'Mandatory' : ''],
            ['Result', result],
        ].forEach((r) => r[1] && summary.push(r));
    }
    else {
        // ---------------- INSTALLATION ----------------
        const eq = (d.equipment ?? []).filter((e) => e.model || e.modelOther || e.serial || e.kit);
        const modelOf = (e) => (e ? (e.model === '__other' ? e.modelOther ?? '' : e.model || e.modelOther || '') : '');
        const mountOf = (e) => (e?.mount === '__other' ? (e.mountOther ?? '').trim() : e?.mount ?? '');
        const antennas = eq.filter((e) => e.kind === 'antenna');
        const routers = eq.filter((e) => e.manufacturer === 'Peplink' && e.kind === 'router');
        const sims = eq.filter((e) => e.kind === 'sim');
        // v2.22: la red de cada antena Starlink. Una sola con datos: igual que siempre; varias: una línea por antena
        const net = unitsWithData('net_units');
        const netRows = (n) => [
            ['Starlink mode', n.sel('starlink_mode')],
            ['IP type', n.sel('ip_type')],
            ['IP Address', n.plain('ip')],
            ['Subnet Mask', n.plain('mask')],
            ['Default Gateway', n.plain('gateway')],
            ['DNS', n.plain('dns')],
        ].filter(([, v]) => v);
        network = !net.named ? (net.us[0] ? netRows(net.us[0]) : [])
            : net.us.map((n) => [n.u.el?.enHead || n.name, [n.sel('starlink_mode'), n.sel('ip_type'), n.plain('ip') && `IP ${n.plain('ip')}`, n.plain('mask') && `mask ${n.plain('mask')}`,
                n.plain('gateway') && `gateway ${n.plain('gateway')}`, n.plain('dns') && `DNS ${n.plain('dns')}`].filter(Boolean).join(', ')]).filter(([, v]) => v);
        /** La red de una antena (para sus pruebas): por id; sin antenas, la tarjeta única. */
        const netOf = (a) => net.us.find((n) => n.u.id === (a ? a.id : '_')) || (!net.named ? net.us[0] : null);
        const connections = chips('connections');
        const power = chips('power');
        const ids = (e) => [e.serial?.trim() ? `S/N ${e.serial.trim()}` : '', e.kit?.trim() ? `Kit ${e.kit.trim()}` : ''].filter(Boolean).join(' · ');
        const multiAnt = antennas.length > 1;
        // ---- v2.25: tipo de cada antena, título destacado y «Project Details» ----
        const els = photoElements(report.type, d);
        const elOf = (id) => els[(d.equipment ?? []).findIndex((e) => e.id === id)];
        const allAnts = (d.equipment ?? []).filter((e) => e.kind === 'antenna');
        // el «Tipo de sistema» que un informe antiguo ya tenía (en la antena, o suelto para la primera) manda sobre el fabricante
        const assetOf = (a) => d.vs_units?.[a.id]?.vs_asset || (allAnts[0]?.id === a.id && !d.vs_units?.[a.id] ? d.vs_asset : '') || '';
        const sysName = (a) => { const sy = unitSystem({ ...d, vs_asset: assetOf(a), __unit: a.id }); return sy === 'Other' ? ((a.manufacturerOther ?? '').trim() || 'Other') : sy; };
        const antHead = (a) => `${elOf(a.id)?.enHead || 'Antenna'} – ${sysName(a)}`;
        const HEAD = (text) => (text ? { type: 'p', text, bold: true, head: true } : null);
        const stripMan = (m, man) => (man && m.toLowerCase().startsWith(man.toLowerCase() + ' ') ? m.slice(man.length + 1) : m);
        const freeModel = (a) => { const m0 = (a.modelOther ?? '').trim() || (a.model !== '__other' ? a.model || '' : ''); const brand = (a.brand ?? '').trim();
            return { brand, m0, full: [brand && !m0.toLowerCase().includes(brand.toLowerCase()) ? brand : '', m0].filter(Boolean).join(' ') }; };
        const qtyOf = (x) => (x.qty && x.qty > 1 ? ` (x${x.qty})` : '');
        projectEquipment = (d.equipment ?? []).flatMap((e) => {
            const sn = e.serial?.trim();
            const modems = (e.parts ?? []).filter((p) => p.type === 'Modem' && (p.brand || p.model || p.serial)).map((p) => ['Modem', [p.brand, p.model].map((x) => (x ?? '').trim()).filter(Boolean).join(' ') + qtyOf(p), p.serial?.trim() ? `S/N ${p.serial.trim()}` : ''].filter(Boolean).join(' – '));
            if (e.kind === 'antenna') {
                const starlink = antennaSystem(e) === 'Starlink';
                const model = starlink ? stripMan(modelOf(e), 'Starlink') : freeModel(e).full;
                const id = sn ? `S/N ${sn}` : starlink && e.kit?.trim() ? `Kit ${e.kit.trim()}` : '';
                return model || id ? [[`${sysName(e)} antenna`, model ? model + qtyOf(e) : '', id].filter(Boolean).join(' – '), ...modems] : modems;
            }
            if (e.kind === 'router') {
                const man = e.manufacturer === 'Other' ? (e.manufacturerOther ?? '').trim() : e.manufacturer || '';
                const model = stripMan(modelOf(e), man);
                return model || sn ? [[['Peplink', 'Starlink'].includes(man) ? `${man} router` : 'Modem / router', model ? model + qtyOf(e) : '', sn ? `S/N ${sn}` : ''].filter(Boolean).join(' – '), ...modems] : modems;
            }
            return modems;
        });
        /** Fabricante, modelo, S/N y kit de una antena (los de «Equipos»), en ese orden. */
        const antennaIdRows = (a) => {
            if (antennaSystem(a) === 'Starlink') return [['Manufacturer', 'Starlink'], ['Model', stripMan(modelOf(a), 'Starlink')], ['S/N', a.serial?.trim() ?? ''], ['Kit', a.kit?.trim() ?? '']];
            const { brand, m0 } = freeModel(a);
            const fa = freeAntenna(a, 'modelOther');
            const dia = (a.diameter ?? '').toString().trim();
            const extras = [dia ? `${dia} ${a.dunit || 'm'}` : '', fa.band ? `${fa.band} band${fa.band.includes(', ') ? 's' : ''}` : '', fa.antType].filter(Boolean);
            return [['Manufacturer', brand], ['Model', m0 ? `${m0}${extras.length ? ` (${extras.join(' · ')})` : ''}` : extras.join(' · ')], ['S/N', a.serial?.trim() ?? '']];
        };
        const job = jobType(d);
        // --- Mantenimiento: motivo, diagnóstico y trabajos (v2.13)
        add('@2|Reason for the visit', [KV([['Type of maintenance', sel('mt_type')]]), P(txt('mt_reason'))]);
        const mtCause = !visible('mt_cause_status') ? '' : d.mt_cause_status === 'Confirmed' ? (txt('mt_cause') ? `Confirmed cause: ${txt('mt_cause')}` : '')
            : d.mt_cause_status === 'Hypothesis (not confirmed)' ? (txt('mt_cause') ? `Probable cause (not confirmed): ${txt('mt_cause')}` : '')
                : d.mt_cause_status === 'Unknown' ? 'Cause: not identified.' : '';
        add('@2|Diagnosis', [P(txt('mt_diagnosis')), P(mtCause)]);
        const replaced = rows('mt_replaced').map((r, i) => ({ r, i })).filter(({ r }) => filled(r)).map(({ r, i }) => {
            const col = (c) => rcol('mt_replaced', r, i, c);
            const q = num(r.qty);
            return [`${col('item') || 'Component'}${q && q > 1 ? ` x${q}` : ''}`,
                [col('old_sn') && `removed S/N ${col('old_sn')}`, col('new_sn') && `installed S/N ${col('new_sn')}`].filter(Boolean).join(' → '),
                col('notes')].filter(Boolean).join(' – ');
        });
        const fw = [plain('mt_fw_from'), plain('mt_fw_to')];
        add('@2|Work performed', [P(txt('mt_actions')), P(replaced.length ? 'Replaced components:' : '', true), B(replaced),
            KV([['Firmware / software', fw[0] && fw[1] ? `${fw[0]} → ${fw[1]}` : fw[0] || fw[1]]])]);
        // --- Desinstalación (v2.13)
        const siteChecks = chips('dm_site_checks');
        add('@2|Decommissioning', [
            P(txt('dm_reason') ? `Reason: ${txt('dm_reason')}` : ''),
            KV([['Scope', sel('dm_scope')], ['Service end date', plain('dm_service_end') ? formatDate(plain('dm_service_end')) : ''],
                ['Destination of the removed equipment', sel('dm_dest')], ['Received by', plain('dm_received_by')]]),
            P(siteChecks.length ? `Site condition: ${siteChecks.join(', ')}.` : ''),
            P(txt('dm_site') ? `${siteChecks.length ? 'Details' : 'Site condition after removal'}: ${txt('dm_site')}` : ''),
        ]);
        // --- v2.25: «Equipment details» de cada antena (lo de «Equipos» primero, luego su tarjeta). Varias antenas: título destacado.
        const vsAll = unitsOf('vs_units');
        const vsNamed = vsAll.filter((x) => !x.u.general).length > 1;
        add('@2|Equipment details', vsAll.flatMap((x) => {
            const a = x.u.general ? null : x.u.row;
            const sy = unitSystem({ ...d, ...x.values, __unit: x.u.id });
            const vt = ['VSAT', 'TVRO', 'VSAT + TVRO'].includes(sy);
            const rows = [...(a ? antennaIdRows(a) : []),
                [vt ? 'Antenna (ADE) location' : 'Antenna location', x.plain('vs_location')],
                [({ Starlink: 'PCU location', OneWeb: 'BDU location (rack)' })[sy] || 'BDE location (rack)', x.plain('vs_bde_location')],
                [vt ? 'IFL / Converters / Comments' : 'IFL', x.sel('vs_ifl')], ['BUC', x.plain('vs_buc')],
                ['Feed', x.plain('vs_feed')], ['Filter', x.plain('vs_filter')], ['LNB', x.plain('vs_lnb')], ['Air conditioner', x.plain('vs_ac')],
                [sy === 'OneWeb' ? 'BDU (CNX) / IP' : 'ACU / IP address', x.plain('vs_ip')], ['Gyro', x.sel('vs_gyro')], ['GPS', x.sel('vs_gps')],
                ['Mask', x.plain('vs_mask')], ['Gateway', x.plain('vs_gateway')], ['IFL length', x.nv('vs_ifl_length', 'm')], ['System type', x.sel('vs_asset')],
                ['Comments', x.txt('vs_comments')], ['Blockage zones', x.txt('vs_blockage')], ...x.custom('vs_custom')];
            if (!rows.some(([, v]) => v)) return [];
            return [vsNamed && a ? HEAD(antHead(a)) : null, KV(rows)];
        }));
        // --- 2. Instalación (numeración automática más abajo)
        // v2.22: montaje y cable de cada antena. Una sola con datos: igual que siempre (superficie y notas al final)
        const inst = unitsWithData('inst_units');
        const instOf = (a) => inst.us.find((x) => x.u.id === a.id);
        const mountingBlocks = [];
        if (job === 'installation') antennas.forEach((a, i) => {
            // v2.25: modelo y S/N ya salen en «Equipment details»; aquí, cómo quedó montada (título destacado con varias)
            const fa = FREE.includes(a.manufacturer) ? freeAntenna(a, 'modelOther') : null;
            const own = inst.named ? instOf(a) : null;
            const b = [KV([['Mount', mountOf(a)], ['Surface', own ? own.sel('mount_surface') : '']])];
            const n = tx(`equipment.${a.id}.notes`, a.notes, 'Notas antena');
            if (n) b.push(P(n));
            if (own) b.push(P(own.txt('mount_notes')));
            const pl = fa ? partLines(a.parts, `equipment.${a.id}`) : [];
            if (pl.length) b.push(P('Accessories and devices used:', true), B(pl.map(lineText)));
            if (b.some(Boolean)) mountingBlocks.push(multiAnt ? HEAD(antHead(a)) : null, ...b);
        });
        const one = !inst.named ? inst.us[0] : null;
        // con varias antenas: las que tienen datos pero no salen arriba (sin modelo ni S/N) van aquí con su nombre
        const notShown = inst.named ? inst.us.filter((x) => job !== 'installation' || !antennas.some((a) => a.id === x.u.id)) : [];
        add('@2|Antenna Mounting', [...mountingBlocks,
            ...notShown.flatMap((x) => { const b = [KV([['Surface', x.sel('mount_surface')]]), P(x.txt('mount_notes'))]; return b.some(Boolean) ? [x.u.row && !x.u.general ? HEAD(antHead(x.u.row)) : HEAD(x.name || 'Antenna'), ...b] : []; }),
            KV([['Surface', one ? one.sel('mount_surface') : '']]), P(one ? one.txt('mount_notes') : '')]);
        const cableBlocks = (x) => [KV([
            ['Building entry', x.sel('cable_entry')],
            ['Cable protection', x.chips('cable_protection').join(', ')],
            ['Total cable length installed', x.nv('cable_length', 'm')],
        ]), P(x.txt('cable_notes'))];
        add('@2|Cable Routing', inst.named
            ? inst.us.flatMap((x) => { const b = cableBlocks(x); return b.some(Boolean) ? [x.u.row && !x.u.general ? HEAD(antHead(x.u.row)) : HEAD(x.name || 'Antenna'), ...b] : []; })
            : one ? cableBlocks(one) : []);
        add('@2|Rack Installation', [
            KV([['Rack location', txt('rack_location')]]),
            P(connections.length ? 'Connections made:' : '', true),
            B(connections),
            P(power.length ? `Power supplied via: ${power.join(', ')}.` : ''),
            P(txt('rack_notes')),
        ]);
        // --- 3. Verificación: una sección por antena con sus propias pruebas
        const tests = d.sl_tests ?? {};
        const legacy = { status: d.sl_status, obstructions: d.sl_obstructions, down: d.sl_down, up: d.sl_up, latency: d.sl_latency, notes: d.sl_notes };
        const testOf = (a, i) => {
            const t = (a && tests[a.id]) || (i === 0 ? (tests._ ?? legacy) : {});
            return t || {};
        };
        // v2.25: pruebas Starlink solo de las antenas Starlink (y de las que ya tengan pruebas escritas)
        const slAnts = antennas.filter((a) => antennaSystem(a) === 'Starlink' || Object.values(tests[a.id] ?? {}).some((v) => v !== '' && v != null));
        const antList = !visible('sl_tests') ? [] : slAnts.length ? slAnts : [null];
        antList.forEach((a, i) => {
            const t = testOf(a, i);
            const lines = [];
            const nu = netOf(a) || (i === 0 && !net.named ? net.us[0] : null);
            const mode = nu ? nu.sel('starlink_mode') : '', ipType = nu ? nu.sel('ip_type') : '';
            if (mode) lines.push(`${mode} configured${ipType ? ` (${ipType})` : ''}.`);
            if (t.status) lines.push(`Status: ${t.status}.`);
            if (num(t.down) != null) lines.push(`Download speed: ${num(t.down)} Mbps`);
            if (num(t.up) != null) lines.push(`Upload speed: ${num(t.up)} Mbps`);
            if (num(t.latency) != null) lines.push(`Latency: ${num(t.latency)} ms`);
            if (t.obstructions) lines.push(`Obstructions: ${t.obstructions}.`);
            const notesKey = a ? `sl_tests.${a.id}.notes` : (tests._ ? 'sl_tests._.notes' : 'sl_notes');
            const label = a ? [slAnts.length > 1 ? `${i + 1}` : '', a.serial?.trim() || a.kit?.trim() || ''].filter(Boolean).join(' – ') : '';
            add(`@3|Starlink${label ? ' ' + label : ''}`, [...lines.map((l) => P(l)), P(tx(notesKey, t.notes, 'Notas pruebas Starlink'))]);
        });
        const wanOf = (n) => { const wan = n ? n.sel('wan_port') : ''; return wan ? `${wan} configured${n.sel('ip_type') ? ` via ${n.sel('ip_type')}` : ''}${n.sel('wan_priority') ? `, ${n.sel('wan_priority')}` : ''}.` : ''; };
        const wanLines = net.named ? net.us.map((n) => (wanOf(n) ? `${n.u.el?.enHead || n.name}: ${wanOf(n)}` : '')).filter(Boolean) : [wanOf(net.us[0])];
        const cell = sel('cellular');
        const cellLine = cell && cell !== 'Not used' ? `Cellular ${cell}${sims.length ? `: ${sims.map(modelOf).join(', ')} installed` : ''}.` : '';
        const ppTests = chips('pp_tests');
        const rTitle = routers.length === 1 ? `Peplink Router ${routers[0].serial?.trim() || modelOf(routers[0])}` : 'Peplink Router';
        if (visible('sl_tests')) add(`@3|${rTitle}`, [
            routers.length > 1 ? KV(routers.map((r, i) => [`Router ${i + 1}`, [modelOf(r), r.serial?.trim()].filter(Boolean).join(' – ')])) : null,
            ...wanLines.map((l) => P(l)),
            P(cellLine),
            P(ppTests.length ? 'Tests completed successfully:' : '', true),
            B(ppTests),
            P(txt('pp_notes')),
            P(txt('network_notes')),
        ]);
        // v2.22: la puesta en marcha de cada antena (una sola con datos: igual que siempre)
        const cm = unitsWithData('cm_units');
        add('@3|Commissioning and tests', cm.us.flatMap((x) => {
            const sats = x.rows('cm_sats').map((r, i) => ({ r, i })).filter(({ r }) => filled(r)).map(({ r, i }) => {
                const col = (c) => x.rcol('cm_sats', r, i, c);
                const lvl = num(r.level);
                return [col('sat') || 'Satellite', col('band') && `${col('band')} band`, col('result'), lvl != null ? `${lvl}${col('unit') ? ` ${col('unit')}` : ''}` : '', col('notes')].filter(Boolean).join(' – ');
            });
            return [cm.named ? (x.u.row && !x.u.general ? HEAD(antHead(x.u.row)) : HEAD(x.name || 'Antenna')) : null, KV([['Service provider', x.sel('cm_provider')], ['Transmit power', x.nv('cm_tx', 'dBm')]]),
                P(sats.length ? 'Satellites tested:' : '', true), B(sats), P(x.txt('commissioning_notes'))];
        }));
        result = sel('final_status');
        add('@4|Result', [
            KV([['Final status', result]]),
            P(txt('pending') ? `Pending tasks: ${txt('pending')}` : ''),
            P(txt('issues') ? `Issues: ${txt('issues')}` : ''),
            P(txt('recommendations') ? `Recommendations: ${txt('recommendations')}` : ''),
            P(txt('final_notes')),
        ]);
        add('@4|Incidents', incidentBlocks());
        add('@4|Contacts', [B(contactLines)]);
        // Numeración automática solo de lo que tiene contenido: 2.1, 2.2… 3.1, 3.2… 4.
        const counters = {};
        const groupNo = {};
        let nextGroup = 2;
        // v2.15: si el grupo 4 tiene varias secciones (resultado, incidencias, contactos) se numeran 4.1, 4.2…; con una sola, «4.» como siempre
        const inGroup4 = sections.filter((s) => /^@4\|/.test(s.title)).length;
        sections.forEach((s) => {
            const m = s.title.match(/^@(\d)\|(.*)$/);
            if (!m) return;
            const g = m[1];
            if (!groupNo[g]) groupNo[g] = nextGroup++;
            counters[g] = (counters[g] || 0) + 1;
            s.group = g;
            s.title = g === '4' && inGroup4 < 2 ? `${groupNo[g]}. ${m[2]}` : `${groupNo[g]}.${counters[g]} ${m[2]}`;
        });
    }
    // Numeración automática de secciones del survey (1., 2., …)
    if (isSurvey)
        sections.forEach((s, i) => (s.title = `${i + 1}. ${s.title}`));
    // ---------------- VERSIÓN INTERNA (v2.13) ----------------
    if (internal) {
        const ppl = logPeople(d, people);
        const pName = (k) => ppl.find((p) => p.key === k)?.name || k;
        const kindEn = (k) => (LOG_KIND.find((x) => x.v === k) ? k : 'Service');
        const entries = sortedLog(d.log ?? []).filter(entryHasContent);
        const workLines = (e, lbl) => {
            const keys = [...ppl.map((p) => p.key), ...Object.keys(e.work ?? {}).filter((k) => !ppl.some((p) => p.key === k))];
            const lines = keys.map((k) => [k, tx(`log.${e.id}.work.${k}`, e.work?.[k], `${lbl} – qué hizo ${pName(k)}`)]).filter(([, t]) => t);
            return lines.length ? [P('What each person did:', true), ...lines.map(([k, t]) => P(`${pName(k)}: ${t}`))] : [];
        };
        const dayBlocks = entries.flatMap((e) => {
            const hrs = Object.entries(e.hours ?? {}).filter(([, v]) => hoursOf(v) != null);
            const lbl = `Diario ${e.date || ''}`;
            return [
                // v2.19: quién escribió el apunte (los anteriores, sin autor, salen como siempre)
                P(`${e.date ? formatDate(e.date) : 'No date'} – ${kindEn(e.kind)}${e.by ? ` – by ${entryAuthor(e, people, 'former user')}` : ''}`, true),
                KV(hrs.map(([k, v]) => [pName(k), `${fmtHours(hoursOf(v))} h`])),
                // v2.34: lo que hizo cada persona, en el orden de las personas del informe
                ...workLines(e, lbl),
                P(tx(`log.${e.id}.desc`, e.desc, `${lbl} – qué se hizo`)),
                P(tx(`log.${e.id}.issues`, e.issues, `${lbl} – incidencias`) ? `Issues: ${tx(`log.${e.id}.issues`, e.issues, `${lbl} – incidencias`)}` : ''),
                P(tx(`log.${e.id}.internal`, e.internal, `${lbl} – nota interna`) ? `Note: ${tx(`log.${e.id}.internal`, e.internal, `${lbl} – nota interna`)}` : ''),
            ];
        });
        add('Work log', dayBlocks);
        const tot = logTotals(entries);
        add('Hours summary', [
            KV(Object.entries(tot.byPerson).map(([k, p]) => [pName(k), `${fmtHours(p.total)} h${Object.keys(p.byKind).length > 1 ? ` (${Object.entries(p.byKind).map(([kk, n]) => `${kindEn(kk)} ${fmtHours(n)} h`).join(', ')})` : ''}`])),
            KV(tot.total ? [['Total', `${fmtHours(tot.total)} h${Object.keys(tot.byKind).length > 1 ? ` (${Object.entries(tot.byKind).map(([kk, n]) => `${kindEn(kk)} ${fmtHours(n)} h`).join(', ')})` : ''}`]] : []),
        ]);
        add('Notes', [P(txt('internal_notes'))]);
        // v2.17 (fase 5): tareas sueltas
        const TASK_EN = { pending: 'Pending', done: 'Done', na: 'Not applicable' };
        const who = (id) => people.find((p) => p.id === id)?.full_name || '';
        // v2.22: cada tarea en su propio recuadro, numerada («Task 1 of 3») y con su estado: se ve dónde empieza y acaba cada una
        const taskList = (d.tasks ?? []).filter((t) => t && (t.title || t.detail || t.note));
        add('Tasks', taskList.map((t, i) => {
            const lbl = `Tarea ${i + 1}`;
            const st = TASK_EN[t.status] || 'Pending';
            const note = tx(`tasks.${t.id}.note`, t.note, `${lbl} – nota`);
            const detail = tx(`tasks.${t.id}.detail`, t.detail, `${lbl} – detalle`);
            return {
                type: 'box', head: `Task ${i + 1} of ${taskList.length}`, badge: st,
                title: tx(`tasks.${t.id}.title`, t.title, `${lbl} – qué hay que hacer`) || '(no description)',
                rows: [['Assigned to', who(t.to) || '—'], ['Due', t.due ? formatDate(t.due) : ''], ['Set by', who(t.by)],
                    ['Closed', st !== 'Pending' && t.done_at ? `${formatDate(t.done_at)}${who(t.done_by) ? ` by ${who(t.done_by)}` : ''}` : '']].filter(([, v]) => v),
                paras: [detail ? `Details: ${detail}` : '', note ? `Closing note: ${note}` : ''].filter(Boolean),
            };
        }));
    }
    // v2.14: las fotos ligadas a un equipo van en el grupo de ese equipo (antes que las categorías); el resto, por categoría como siempre
    const elements = photoElements(report.type, d);
    const elIndex = new Map(elements.map((e, i) => [e.id, i]));
    // v2.33: tipo de PDF. «photos»: solo fotos, por apartados (con su equipo solo la foto del equipo y la del nº de serie);
    // «equipment»: solo las fotos de un equipo, con el apartado en el pie. Los dos, sin texto, resumen ni firmas.
    const pdfKind = ['photos', 'equipment'].includes(ctx.pdf?.kind) ? ctx.pdf.kind : 'full';
    const oneEl = pdfKind === 'equipment' && elIndex.has(ctx.pdf.equipmentId) ? ctx.pdf.equipmentId : null;
    const linked = (p) => p.equipment_id && elIndex.has(p.equipment_id);
    const groupKey = pdfKind === 'photos'
        ? (p) => (linked(p) && elementPhotoRank(p) < 2 ? `eq:${p.equipment_id}` : p.category)
        : (p) => (linked(p) ? `eq:${p.equipment_id}` : p.category);
    // la versión para el cliente solo lleva las fotos con «Para el cliente» encendido (la Visita previa, todas)
    let shown = clientFilter(report.type, d, photos, internal ? 'internal' : 'client');
    if (pdfKind === 'equipment') shown = oneEl ? shown.filter((p) => p.equipment_id === oneEl) : [];
    const groups = new Map();
    [...shown].sort((a, b) => a.sort - b.sort).forEach((p) => {
        const key = groupKey(p);
        const g = groups.get(key) ?? [];
        const legend = (p.annots ?? []).filter((a) => a.type === 'number' && a.text?.trim())
            .map((a) => `${a.n}: ${tx(`photo.${p.id}.a.${a.id}`, a.text, 'texto en foto')}`).join('; ');
        // los textos dibujados en la foto (líneas, texto) también deben estar traducidos
        (p.annots ?? []).filter((a) => a.type !== 'number' && a.text?.trim()).forEach((a) => tx(`photo.${p.id}.a.${a.id}`, a.text, 'texto en foto'));
        let caption = [tx(`photo.${p.id}`, p.caption, 'pie de foto'), legend].filter(Boolean).join(' — ');
        if (!caption && p.category === PHOTO_SERIAL) caption = 'Serial number label';
        if (STAGES.some((s) => s.v === p.stage)) caption = [p.stage, caption].filter(Boolean).join(' – ');
        if (pdfKind === 'equipment') caption = [sectionName(p.category), caption].filter(Boolean).join(' – ');
        // en el PDF de un equipo, después de la foto del equipo y la del nº de serie, por orden de apartado
        const sec = PHOTO_ORDER.indexOf(p.category);
        g.push({ id: p.id, caption, path: p.path, rank: pdfKind === 'equipment' ? elementPhotoRank(p) * 100 + (sec < 0 ? 99 : sec) : elementPhotoRank(p) });
        groups.set(key, g);
    });
    const groupOrder = ([k]) => (k.startsWith('eq:') ? [0, elIndex.get(k.slice(3))] : [1, PHOTO_ORDER.indexOf(k)]);
    const title = docTitle(report.type, d);
    const siteLine = isSurvey
        ? [client, [siteCode, siteName].filter(Boolean).join(' ')].filter(Boolean).join(' – ')
        : [client, siteCode, siteName].filter(Boolean).join(' - ');
    return {
        kind: report.type,
        jobType: isSurvey ? '' : jobType(d),
        modality: isSurvey ? '' : modality(d),
        bigTitle: isSurvey ? 'SURVEY DETAILS' : JOB_TYPES[jobType(d)].big,
        internal,
        incidentsBrief,
        title,
        number: report.number ?? '',
        siteLine,
        client, siteCode, siteName,
        contract: (d.contract ?? '').trim(),
        caseNo: (d.ns_case ?? '').trim(),
        dateText: formatDate(d.date),
        technicians: peopleNames('technicians'),
        supervisor: peopleNames('supervisor'),
        gps: (d.gps ?? '').trim(),
        address: siteAddress(d),
        timeText: [d.start_time, d.end_time].filter(Boolean).join(' – '),
        objective,
        equipment: isSurvey ? [] : equipmentRows('equipment'),
        projectEquipment,
        // v2.25: blanco, negro y grises por defecto; azul solo para clientes de gobierno
        palette: d.gov === true ? 'original' : 'gris',
        network,
        pdfKind,
        sections: pdfKind === 'full' ? sections : [],
        summary: pdfKind === 'full' ? summary : [],
        photoGroups: [...groups.entries()].sort((a, b) => { const [x0, x1] = groupOrder(a), [y0, y1] = groupOrder(b); return x0 - y0 || x1 - y1; })
            .map(([key, ph]) => {
                // v2.30: título según el tipo de trabajo, o el que le puso el informe (traducido como un pie de foto)
                if (!key.startsWith('eq:')) {
                    const own = tx(`photo_title.${key}`, d.photo_titles?.[key], `título de fotos (${key})`);
                    const title = own ? customTitle(own) : photoSectionTitle(key, { job: isSurvey ? '' : jobType(d), modality: isSurvey ? '' : modality(d), survey: isSurvey });
                    return { category: key, title, photos: ph.map(({ rank, ...x }) => x) };
                }
                const el = elements[elIndex.get(key.slice(3))];
                // dentro de un equipo: primero la foto del equipo, luego la del nº de serie, luego el resto (orden estable)
                return { category: 'EQUIPMENT', element: { head: el.enHead, sub: el.enSub }, photos: ph.map((x, i) => ({ x, i })).sort((a, b) => a.x.rank - b.x.rank || a.i - b.i).map(({ x: { rank, ...x } }) => x) };
            }),
        result,
        // v2.21: firmas (cliente y técnico o encargado). Solo si se firmó: los informes de antes salen igual que siempre
        signatures: [['sign_client', 'Customer'], ['sign_staff', 'Technician / Site Lead']]
            .filter(([k]) => pdfKind === 'full' && visible(k) && isSigned(d[k]))
            .map(([k, who]) => ({ who, name: oneLine(d[k].name), role: oneLine(d[k].role), signedText: signedText(d[k].at), sig: { v: d[k].v, w: d[k].w, h: d[k].h, d: d[k].d } })),
        warnings: [...warnings],
        fileName: pdfFileName({ kind: report.type, internal, caseNo: (d.ns_case ?? '').trim(), siteCode, siteName, number: report.number ?? '',
            variant: pdfKind === 'photos' ? 'PHOTOS' : pdfKind === 'equipment' && oneEl ? `PHOTOS - ${elements[elIndex.get(oneEl)].enHead.toUpperCase()}` : '' }),
    };
}
// v2.21: firmas (sin depender del panel de firma: este archivo también se usa fuera del navegador)
const isSigned = (s) => !!(s && typeof s.d === 'string' && /\d/.test(s.d));
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** «December 3, 2026, 12:40» (hora del dispositivo que genera el informe). */
export function signedText(iso) {
    const t = new Date(iso || '');
    if (Number.isNaN(+t)) return '';
    return `${t.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}, ${t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}
const signLine = (s) => `${s.who}: ${s.name}${s.role ? ` (${s.role})` : ''}${s.signedText ? ` – signed ${s.signedText}` : ''}`;
/**
 * Nombre del PDF. «REPORT - FR01 - Sirena.pdf»; la versión interna lleva _FULL.
 * v2.22.1: la interna (la que va a NetSuite) lleva además el nº de Case: «REPORT CASE 11111 - Sirena_FULL.pdf».
 */
export function pdfFileName(m) {
    const prefix = m.kind === 'survey' ? 'SURVEY' : 'REPORT';
    const site = [m.siteCode, m.siteName].filter(Boolean).join(' - ') || m.number || '';
    const head = m.internal && m.caseNo ? `${prefix} CASE ${m.caseNo}` : prefix;
    return clean(`${head} - ${site}${m.variant ? ` - ${m.variant}` : ''}`) + (m.internal ? '_FULL' : '') + '.pdf';
}
// ---------- Email ----------
export function emailSubject(m) {
    // v2.19: con nº de Case, delante: así se encuentra luego en el correo y en NetSuite
    return `${m.caseNo ? `[Case ${m.caseNo}] ` : ''}${[m.title, m.client, [m.siteCode, m.siteName].filter(Boolean).join(' '), m.dateText].filter(Boolean).join(' – ')}`;
}
function blockToText(b) {
    if (b.type === 'p')
        return b.text;
    if (b.type === 'box') // v2.22: una tarea del informe interno
        return [`── ${b.head} · ${b.badge.toUpperCase()} ──`, b.title, ...b.rows.map(([k, v]) => `${k}: ${v}`), ...b.paras].join('\n');
    if (b.type === 'bullets')
        return b.items.map((i) => `• ${i}`).join('\n');
    return b.rows.map(([k, v]) => `${k}: ${v}`).join('\n');
}
export function emailBody(m, opts) {
    const L = [];
    L.push('Hello,', '');
    L.push(`Please find below the ${m.title.toLowerCase()} for site ${m.siteLine}.${opts.pdfAttached ? ' The full PDF report is attached.' : ''}`, '');
    L.push(`Report reference: ${m.number}`);
    if (m.contract)
        L.push(`Contract: ${m.contract}`);
    if (m.caseNo)
        L.push(`Case: ${m.caseNo}`);
    if (m.dateText)
        L.push(`Date: ${m.dateText}${m.timeText ? ` (${m.timeText})` : ''}`);
    if (m.address)
        L.push(`Address: ${m.address}`);
    if (m.gps)
        L.push(`GPS: ${m.gps}`);
    if (m.technicians)
        L.push(`Technicians: ${m.technicians}`);
    if (m.supervisor)
        L.push(`Supervisor: ${m.supervisor}`);
    if (m.equipment.length) {
        L.push('', 'EQUIPMENT');
        m.equipment.forEach((e) => L.push(`• ${e.label}${e.value ? ` – ${e.value}` : ''}`));
    }
    if (m.network.length) {
        L.push('', 'NETWORK CONFIGURATION');
        m.network.forEach(([k, v]) => L.push(`${k}: ${v}`));
    }
    for (const s of m.sections) {
        L.push('', s.title.toUpperCase());
        s.blocks.forEach((b) => L.push(blockToText(b)));
    }
    if (m.summary.length) {
        L.push('', 'TECHNICAL SUMMARY');
        m.summary.forEach(([k, v]) => L.push(`${k}: ${v}`));
    }
    if (m.signatures?.length) {
        L.push('', 'SIGN-OFF');
        m.signatures.forEach((s) => L.push(signLine(s)));
        if (opts.pdfAttached) L.push('The signatures are on the last page of the PDF.');
    }
    L.push('', 'Best regards,');
    if (opts.signature)
        L.push(opts.signature);
    return plainMarks(L.join('\n')); // v2.24: **negrita** → *negrita*, __subrayado__ → _subrayado_ (texto plano)
}
// ---------- WhatsApp (compacto) ----------
export function whatsappText(m) {
    const L = [];
    L.push(`*${m.title} – ${m.siteLine}*`);
    L.push(`Ref: ${m.number}${m.contract ? ` | Contract: ${m.contract}` : ''}${m.caseNo ? ` | Case: ${m.caseNo}` : ''}`);
    if (m.dateText)
        L.push(`Date: ${m.dateText}${m.timeText ? ` (${m.timeText})` : ''}`);
    if (m.address)
        L.push(`Address: ${m.address}`);
    if (m.gps)
        L.push(`GPS: ${m.gps}`);
    if (m.technicians)
        L.push(`Team: ${m.technicians}`);
    L.push('');
    if (m.kind === 'survey') {
        const pick = (k) => m.summary.find(([a]) => a === k)?.[1];
        const work = [
            pick('Scope') && `Scope: ${pick('Scope')}`,
            pick('Existing installation') && `Existing: ${pick('Existing installation')}`,
            pick('Service interruption') && `Service interruption: ${pick('Service interruption')}`,
            pick('Installation') && `Antenna${pick('Additional antennas') ? ' 1' : ''}: ${pick('Installation')}`,
            pick('Additional antennas') && `Additional antennas: ${pick('Additional antennas')}`,
            pick('Total antennas') && `Total antennas: ${pick('Total antennas')}`,
            pick('Location') && `Location: ${pick('Location')}`,
            pick('Mount') && `Mount: ${pick('Mount')}`,
            pick('Proposed route') && `Proposed route: ${pick('Proposed route')}`,
            pick('Cable') && `Cable: ${pick('Cable')}`,
            pick('Access') && `Access: ${pick('Access')}`,
        ].filter(Boolean);
        if (work.length) {
            L.push('*Survey*');
            work.forEach((w) => L.push(`• ${w}`));
        }
        const left = m.sections.find((s) => s.title.includes('Materials left on site'));
        const leftItems = left?.blocks.find((b) => b.type === 'bullets');
        if (leftItems?.items.length) {
            L.push('', '*Left on site*');
            leftItems.items.forEach((i) => L.push(`• ${i}`));
            left.blocks.filter((b) => b.type === 'kv').forEach((b) => b.rows.forEach(([k, v]) => L.push(`${k}: ${v}`)));
        }
        const mat = m.sections.find((s) => s.title.includes('Materials to be supplied'));
        const matItems = mat?.blocks.find((b) => b.type === 'bullets');
        if (matItems?.items.length) {
            L.push('', '*To be supplied*');
            matItems.items.forEach((i) => L.push(`• ${i}`));
        }
    }
    else {
        if (m.equipment.length) {
            L.push('*Equipment*');
            m.equipment.forEach((e) => L.push(`• ${e.label}${e.value ? ` – ${e.value}` : ''}`));
        }
        const tests = m.sections.filter((s) => s.group === '3');
        if (tests.length) {
            L.push('', '*Tests*');
            tests.forEach((s) => {
                L.push(`_${s.title.replace(/^[\d.]+\s*/, '')}_`);
                s.blocks.forEach((b) => {
                    if (b.type === 'p' && !b.bold)
                        L.push(`• ${b.text}`);
                    if (b.type === 'bullets')
                        b.items.forEach((i) => L.push(`• ${i}`));
                    if (b.type === 'kv')
                        b.rows.forEach(([k, v]) => L.push(`• ${k}: ${v}`));
                });
            });
        }
        const res = m.sections.find((s) => s.group === '4');
        res?.blocks.forEach((b) => { if (b.type === 'p')
            L.push(b.text); });
    }
    if (m.result)
        L.push('', `*Result:* ${m.result}`);
    if (m.incidentsBrief?.length) {
        L.push('', '*Issues*');
        m.incidentsBrief.forEach((x) => L.push(`• ${x}`));
    }
    if (m.signatures?.length) {
        L.push('', '*Signed off*');
        m.signatures.forEach((s) => L.push(`• ${s.who}: ${s.name}${s.role ? ` (${s.role})` : ''}`));
    }
    return plainMarks(L.join('\n')); // v2.24: *negrita*; WhatsApp no tiene subrayado → _cursiva_
}
