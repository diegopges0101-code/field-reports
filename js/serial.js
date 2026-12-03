// v2.18: leer el número de serie de la foto de la etiqueta.
// 1) Código de barras / QR de la etiqueta, en el propio móvil (BarcodeDetector: Chrome en Android, sin conexión).
// 2) Si no hay código o el navegador no sabe leerlos (iPhone), el texto de la foto con el OCR de Google Drive (Code.gs 2.8.0).
// Nunca se inventa: si hay dudas, se pregunta; si no se lee nada, se dice.

const BAD = /^(?:\d[\d.,-]*(?:V|VAC|VDC|W|A|MA|HZ|MM|CM|M|KG|G|DB|DBM|GHZ|MHZ)|HTTPS?|WWW|STARLINK|MODEL|MADE|CHINA)$/i;
const clean = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').replace(/^-+|-+$/g, '');
const okToken = (v) => v.length >= 6 && v.length <= 32 && /\d/.test(v) && !BAD.test(v) && !/^\d{1,4}-\d{1,2}-\d{1,2}$/.test(v);

/**
 * Posibles números de serie y de kit en un texto (OCR o código leído). Devuelve [{ value, kind: 'serial'|'kit', score }],
 * de más a menos probable. score >= 7: el texto dice qué es («S/N: …», «KIT…», o es el código entero de un código de barras).
 */
export function serialCandidates(text, { fromCode = false } = {}) {
  const out = new Map();
  const add = (raw, kind, score) => {
    const v = clean(raw);
    if (!okToken(v)) return;
    const k = /^KIT[A-Z0-9]{5,}$/.test(v) ? 'kit' : kind;
    const cur = out.get(v);
    if (!cur || cur.score < score) out.set(v, { value: v, kind: k, score });
  };
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  lines.forEach((l, i) => {
    // «S/N: X», «SN X», «Serial No. X», «Serial Number: X», «SER# X»
    const m = l.match(/(?:^|[^A-Z])(?:S\s*\/\s*N|S\.?N\.?|SER(?:IAL)?(?:\s*(?:NO|NUMBER|NUM|#))?)\s*[.:#]?\s*:?\s*([A-Z0-9][A-Z0-9 -]{4,40})/i);
    if (m) add(m[1].trim().split(/\s{2,}|\s(?=[A-Z]{2,}\s*:)/)[0].replace(/\s+/g, ''), 'serial', 10);
    else if (/^(?:S\s*\/\s*N|SN|SERIAL(?:\s*(?:NO|NUMBER))?)\.?\s*:?$/i.test(l) && lines[i + 1]) add(lines[i + 1].split(/\s+/)[0], 'serial', 9);
    const k = l.match(/\bKIT\s*(?:NO|NUMBER|#)?\s*[.:#]?\s*(KIT[A-Z0-9]{5,}|[A-Z0-9]{6,})/i);
    if (k) add(/^KIT/i.test(k[1]) ? k[1] : `KIT${k[1]}`, 'kit', 9);
    l.split(/[\s,;|]+/).forEach((t) => {
      const v = clean(t);
      if (/^KIT[A-Z0-9]{6,}$/.test(v)) add(v, 'kit', 8);
      else if (fromCode && lines.length === 1 && l.split(/\s+/).length === 1) add(v, 'serial', 8); // un código de barras con un solo valor
      else if (v.length >= 8 && /[A-Z]/.test(v)) add(v, 'serial', 3);
      else if (/^\d{10,}$/.test(v)) add(v, 'serial', 2);
    });
  });
  // URL de un QR: los valores de sus parámetros
  if (fromCode && /^https?:\/\//i.test(String(text))) {
    try { new URL(text).searchParams.forEach((val, key) => add(val, /kit/i.test(key) ? 'kit' : 'serial', /s(?:erial)?n|serial/i.test(key) ? 9 : 4)); } catch { /* */ }
  }
  return [...out.values()].sort((a, b) => b.score - a.score || b.value.length - a.value.length);
}

/** Códigos de barras / QR de la imagen, si el navegador sabe leerlos. */
async function readCodes(dataUrl) {
  if (typeof BarcodeDetector === 'undefined') return null;
  try {
    const formats = await BarcodeDetector.getSupportedFormats();
    if (!formats.length) return null;
    const img = await createImageBitmap(await (await fetch(dataUrl)).blob());
    const found = await new BarcodeDetector({ formats }).detect(img);
    return found.map((c) => c.rawValue).filter(Boolean);
  } catch { return null; }
}

/**
 * Lee la foto. readTextOnServer(dataUrl) → texto (o lanza). Devuelve { candidates, source: 'code'|'ocr'|null, error }.
 */
export async function readSerial(dataUrl, readTextOnServer) {
  const codes = await readCodes(dataUrl);
  if (codes?.length) {
    const c = codes.flatMap((v) => serialCandidates(v, { fromCode: true }));
    if (c.some((x) => x.score >= 7)) return { candidates: dedupe(c), source: 'code' };
  }
  if (!readTextOnServer) return { candidates: [], source: null };
  try {
    const text = await readTextOnServer(dataUrl);
    return { candidates: serialCandidates(text), source: 'ocr' };
  } catch (e) {
    return { candidates: [], source: null, error: e };
  }
}
const dedupe = (list) => [...new Map(list.sort((a, b) => b.score - a.score).map((x) => [x.value, x])).values()];
