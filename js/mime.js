// v2.19: mensaje de correo MIME (RFC 2822 / 2045) para la Gmail API. Sin dependencias: se prueba en Node.
const enc = new TextEncoder();
export function bytesToB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
const wrap76 = (b64) => b64.replace(/.{76}(?=.)/g, '$&\r\n');
const ascii = (s) => /^[\x20-\x7e]*$/.test(s);
/** Cabecera con acentos: =?UTF-8?B?…?= (en trozos para no pasar de 75 caracteres por palabra). */
export function encodeHeader(s) {
  s = String(s || '').replace(/[\r\n]+/g, ' ');
  if (ascii(s)) return s;
  const out = [];
  let chunk = '';
  for (const ch of s) {
    if (enc.encode(chunk + ch).length > 45) { out.push(chunk); chunk = ''; }
    chunk += ch;
  }
  if (chunk) out.push(chunk);
  return out.map((c) => `=?UTF-8?B?${bytesToB64(enc.encode(c))}?=`).join('\r\n ');
}
const cleanList = (s) => String(s || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean).join(', ');
// Nombre de archivo: ASCII tal cual; con acentos, versión sin acentos + la exacta en UTF-8 (RFC 2231)
const asciiName = (n) => n.normalize('NFD').replace(/[^\x20-\x7e]/g, '');
const fileParam = (name, key = 'filename') => {
  const n = String(name || 'file').replace(/["\r\n\\]/g, '_');
  return ascii(n) ? `${key}="${n}"` : `${key}="${asciiName(n)}"; ${key}*=UTF-8''${encodeURIComponent(n)}`;
};

/**
 * Construye el mensaje. attachments: [{ name, mime, bytes: Uint8Array }]. Devuelve texto ASCII (todo va codificado).
 */
export function buildMime({ from, to, cc, bcc, subject, body, attachments = [], boundary }) {
  const head = [
    from ? `From: ${from}` : null,
    `To: ${cleanList(to)}`,
    cleanList(cc) ? `Cc: ${cleanList(cc)}` : null,
    cleanList(bcc) ? `Bcc: ${cleanList(bcc)}` : null,
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
  ].filter(Boolean);
  const text = ['Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(bytesToB64(enc.encode(String(body || '').replace(/\r?\n/g, '\r\n'))))];
  if (!attachments.length) return [...head, ...text, ''].join('\r\n');
  const b = boundary || `fr_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const parts = [`--${b}`, ...text];
  for (const a of attachments) {
    parts.push(`--${b}`, `Content-Type: ${a.mime || 'application/octet-stream'}; ${fileParam(a.name, 'name')}`,
      `Content-Disposition: attachment; ${fileParam(a.name)}`, 'Content-Transfer-Encoding: base64', '', wrap76(bytesToB64(a.bytes)));
  }
  parts.push(`--${b}--`, '');
  return [...head, `Content-Type: multipart/mixed; boundary="${b}"`, '', ...parts].join('\r\n');
}
