// 구글 로그인과 API 호출. 접근 토큰은 이 파일의 변수에만 두고 어디에도 저장하지 않습니다.
import { CONFIG } from './config.js';

const FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const MAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
let token = null;
let expires = 0;
let granted = new Set();
let account = '';

export const configured = () => Boolean(CONFIG.clientId);
export const signedIn = () => Boolean(token) && Date.now() < expires;
export const currentAccount = () => account;
/** 메일 보내기를 허락받았는지. 시간이 끝나도 허락은 남아 있습니다. */
export const canMail = () => granted.has(MAIL_SCOPE);

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = ok;
    s.onerror = () => no(new Error('구글 로그인 화면을 불러오지 못했습니다.'));
    document.head.append(s);
  });
}
/** 로그인 창이 팝업 차단에 걸리지 않도록 미리 불러 둡니다. */
export const warmUp = () => (configured() ? loadGis() : Promise.resolve());

async function requestToken(scope, prompt) {
  await loadGis();
  const r = await new Promise((ok, no) => {
    window.google.accounts.oauth2.initTokenClient({
      client_id: CONFIG.clientId, scope, login_hint: account || undefined, callback: ok,
      error_callback: (e) => no(new Error(e.type === 'popup_closed' ? '로그인 창이 닫혔습니다.' : '로그인 창을 열지 못했습니다. 팝업 차단을 풀어 주세요.')),
    }).requestAccessToken(prompt === undefined ? undefined : { prompt });
  });
  if (r.error) throw new Error('구글 로그인을 마치지 못했습니다.');
  const scopes = new Set(r.scope.split(' '));
  if (!scope.split(' ').every((s) => scopes.has(s))) throw new Error('구글 화면에서 권한 칸에 체크해 주세요.');
  const before = account;
  token = r.access_token;
  expires = Date.now() + (Number(r.expires_in) - 60) * 1000;
  granted = scopes;
  account = (await api('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).user.emailAddress;
  if (before && before !== account) {
    signOut();
    throw new Error('처음과 다른 구글 계정입니다. 다시 로그인해 주세요.');
  }
}
// ---- 쓰는 동안 로그인 이어 가기
// 구글 로그인은 1시간이면 끝나고, 새로 받으려면 사용자가 무언가를 누른 때여야 합니다. 그래서 끝나기 전에 단추를 누르면 그때 새로 받습니다.
// 이미 허락한 계정이면 구글 창이 잠깐 떴다가 저절로 닫힙니다.
const SOON = 15 * 60 * 1000; let waitUntil = 0;
/** 로그인했던 적이 있는 창에서 남은 시간(밀리초). 로그인한 적이 없으면 null */
export const timeLeft = () => (account ? Math.max(0, token ? expires - Date.now() : 0) : null);
/** 곧 끝나거나 끝났으면 새로 받습니다. 아직 시간이 남았는데 못 받은 것은 그냥 넘어갑니다. now: 남은 시간과 상관없이 받기 */
export async function keepAlive(now = false) {
  const left = timeLeft(); if (left === null) return;
  if (!now && left && (left > SOON || Date.now() < waitUntil || navigator.userActivation?.isActive === false)) return;
  try { await requestToken([...granted].filter((s) => s === FILE_SCOPE || s === MAIL_SCOPE).join(' ') || FILE_SCOPE, ''); channel?.postMessage({ type: 'renew', token, expires, account, granted: [...granted] }); } catch (e) {
    if (now || !signedIn()) throw e; waitUntil = Date.now() + 3 * 60 * 1000;
  }
}
export const signIn = () => requestToken(FILE_SCOPE);
export const allowMail = () => requestToken(`${FILE_SCOPE} ${MAIL_SCOPE}`);

const forget = () => { token = null; expires = 0; granted = new Set(); account = ''; };
export function signOut() {
  if (token) { window.google?.accounts?.oauth2?.revoke?.(token); channel?.postMessage({ type: 'bye' }); }
  forget();
}

// ---- 창 사이의 로그인 이어받기
// 게시판 북마크는 새 창을 엽니다. 같은 사이트의 로그인된 창이 열려 있으면 그 창이 메모리에 든 토큰을 건네줍니다.
// BroadcastChannel 은 같은 주소의 창끼리만 통하고, 어디에도 저장되지 않습니다.
const me = crypto.randomUUID();
const channel = window.BroadcastChannel ? new BroadcastChannel('kosin-cert-login') : null;
let borrowed = null;
let onSignOut = null;
channel?.addEventListener('message', ({ data }) => {
  if (data.type === 'ask' && signedIn()) channel.postMessage({ type: 'give', to: data.from, token, expires, account, granted: [...granted] });
  if (data.type === 'give' && data.to === me && borrowed && !signedIn()) { ({ token, expires, account } = data); granted = new Set(data.granted); borrowed(true); }
  if (data.type === 'renew' && account && account === data.account && data.expires > expires) { ({ token, expires } = data); granted = new Set(data.granted); }
  if (data.type === 'bye' && account) { forget(); onSignOut?.(); }
});
/** 다른 창에 로그인이 있으면 이어받고 true. 없으면 잠깐 기다렸다가 false. */
export async function borrow(signedOut) {
  onSignOut = signedOut;
  if (!channel || !configured()) return false;
  const got = await new Promise((ok) => { borrowed = ok; channel.postMessage({ type: 'ask', from: me }); setTimeout(ok, 700, false); });
  borrowed = null;
  return got;
}

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function api(url, { method = 'GET', json, body, type, as = 'json' } = {}) {
  if (!signedIn()) { token = null; throw new ApiError(401, '로그인 시간이 끝났습니다. 다시 로그인해 주세요.'); }
  const headers = { Authorization: `Bearer ${token}` };
  if (json) { body = JSON.stringify(json); headers['Content-Type'] = 'application/json'; } else if (type) headers['Content-Type'] = type;
  let r;
  try { r = await fetch(url, { method, headers, body, referrerPolicy: 'no-referrer' }); } catch { throw new ApiError(0, '인터넷 연결이 끊겼습니다.'); }
  if (r.status === 401) { token = null; throw new ApiError(401, '로그인 시간이 끝났습니다. 다시 로그인해 주세요.'); }
  if (!r.ok) {
    const e = await r.json().catch(() => null);
    throw new ApiError(r.status, `구글 오류 ${r.status}: ${e?.error?.message || '알 수 없는 오류'}`);
  }
  return as === 'blob' ? r.blob() : r.status === 204 ? null : r.json();
}

// ---- 드라이브: 이 프로그램이 만든 파일만 보입니다 (drive.file 권한)
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';

export async function findByRole(role) {
  const q = `appProperties has { key='kosinCert' and value='${role}' } and trashed=false`;
  const r = await api(`${DRIVE}?${new URLSearchParams({ q, orderBy: 'createdTime', fields: 'files(id,name,mimeType,webViewLink,modifiedTime)' })}`);
  return r.files[0] || null;
}
export async function ensureFolder(role, name, parent) {
  const found = await findByRole(role);
  if (found) return found.id;
  return (await api(`${DRIVE}?fields=id`, { method: 'POST', json: { name, mimeType: FOLDER, appProperties: { kosinCert: role }, ...(parent ? { parents: [parent] } : {}) } })).id;
}
export const rootFolder = () => ensureFolder('root', '증명서 발급(웹)');

export async function upload({ name, blob, parent, role, replaceId }) {
  const boundary = `b${crypto.randomUUID()}`;
  const meta = replaceId ? { name } : { name, ...(parent ? { parents: [parent] } : {}), ...(role ? { appProperties: { kosinCert: role } } : {}) };
  const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${blob.type}\r\n\r\n`, blob, `\r\n--${boundary}--`]);
  return api(`https://www.googleapis.com/upload/drive/v3/files${replaceId ? `/${replaceId}` : ''}?uploadType=multipart&fields=id,name,webViewLink`,
    { method: replaceId ? 'PATCH' : 'POST', body, type: `multipart/related; boundary=${boundary}` });
}
export const rename = (id, name) => api(`${DRIVE}/${encodeURIComponent(id)}?fields=id`, { method: 'PATCH', json: { name } });
/** 드라이브 휴지통으로 옮깁니다. 30일 안에는 드라이브에서 되살릴 수 있습니다. */
export const trash = (id) => api(`${DRIVE}/${encodeURIComponent(id)}?fields=id`, { method: 'PATCH', json: { trashed: true } });
export async function saveAsset(role, name, blob) {
  const old = await findByRole(role);
  return upload({ name, blob, role, replaceId: old?.id, parent: old ? undefined : await rootFolder() });
}
export const download = (id) => api(`${DRIVE}/${encodeURIComponent(id)}?alt=media`, { as: 'blob' });
