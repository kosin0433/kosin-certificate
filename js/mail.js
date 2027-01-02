import { api } from './google.js';

const utf8 = (s) => new TextEncoder().encode(s);
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fold = (s) => s.replace(/.{76}/g, '$&\r\n');
/** 한글 제목을 글자 중간에서 끊지 않고 나눠 적습니다. */
function header(s) {
  const parts = [];
  let cur = '';
  for (const ch of s.replace(/[\r\n]+/g, ' ')) { if (utf8(cur + ch).length > 42) { parts.push(cur); cur = ''; } cur += ch; }
  parts.push(cur);
  return parts.map((p) => `=?UTF-8?B?${b64(utf8(p))}?=`).join('\r\n ');
}
/** 한 사람에게만 보냅니다. 쉼표나 줄바꿈이 든 주소는 받지 않습니다. */
export const validEmail = (s) => /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(s);

export function buildMime({ to, subject, body, files }) {
  if (!validEmail(to)) throw new Error('이메일 주소를 확인해 주세요.');
  const B = `k${crypto.randomUUID()}`;
  const out = [`To: ${to}`, `Subject: ${header(subject)}`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${B}"`, '',
    `--${B}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', fold(b64(utf8(body)))];
  for (const f of files) {
    out.push(`--${B}`, `Content-Type: ${f.mime || 'application/pdf'}`, `Content-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      'Content-Transfer-Encoding: base64', '', fold(b64(f.bytes)));
  }
  out.push(`--${B}--`, '');
  return out.join('\r\n');
}

export async function sendMail(m) {
  const size = m.files.reduce((n, f) => n + f.bytes.length, 0);
  if (size > 17e6) throw new Error('첨부 파일이 너무 큽니다. 두 번에 나눠 보내 주세요.');
  // /upload/gmail 주소는 메일을 보내 놓고도 브라우저가 답을 읽지 못하게 막으므로(CORS) 쓰지 않습니다.
  const raw = b64(utf8(buildMime(m))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return api('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', json: { raw } });
}
