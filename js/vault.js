// 전체 주민등록번호 보관함. 로그인한 계정의 드라이브에 암호화한 파일 하나로만 둡니다.
// 비밀번호와 풀린 내용은 이 창의 메모리에만 있고, 비밀번호를 잊으면 아무도 열 수 없습니다.
// 한 번 열면 이 브라우저(IndexedDB)가 꺼내 볼 수 없는 열쇠를 기억해 다음부터 저절로 엽니다. 번호와 비밀번호는 기억하지 않습니다.
import * as G from './google.js';
import { churchKey, presbyteryKey } from './seals.js';

const ROUNDS = 600_000;
const ROLE = 'vault';
const enc = new TextEncoder();
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

let file = null; // 드라이브 파일
let box = null; // 암호화된 내용
let key = null;
/** {n 이름, c 교회, p 노회, h 앞 7자리, b 뒷자리 7자리(있을 때만), x 옛 대장에 서로 다른 번호가 있었음}. 새 기록이 먼저. */
let people = [];

export const exists = () => Boolean(box);
export const isOpen = () => Boolean(key);
export const list = () => people;
export const lock = () => { key = null; people = []; };

export const nameKey = (v) => String(v || '').trim().replace(/(\S.*\S)\s*(?:담임|위임|전임|부|원로|은퇴)?\s*(?:목사|장로|전도사|강도사|선교사|집사|권사)님?$/, '$1').replace(/\s/g, '');
const same = (a, b) => nameKey(a.n) === nameKey(b.n) && a.h.slice(0, 6) === b.h.slice(0, 6);
export const sameChurch = (x, church, presbytery) => {
  const p = presbyteryKey(presbytery); const q = presbyteryKey(x.p);
  return Boolean(churchKey(church)) && churchKey(x.c) === churchKey(church) && (!p || !q || p === q);
};

const derive = async (password, salt, rounds) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds },
  await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const decrypt = async (b, k) => JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(b.iv) }, k, unb64(b.data))));
const fetchBox = async () => { file = await G.findByRole(ROLE); return file ? JSON.parse(await (await G.download(file.id)).text()) : null; };

// ---- 이 컴퓨터의 이 브라우저에만 기억하는 열쇠 (extractable: false). 못 써도 비밀번호로 열면 되므로 오류는 넘깁니다.
const mem = (mode, fn) => new Promise((ok, no) => {
  const o = indexedDB.open('kosin-cert', 1); o.onupgradeneeded = () => o.result.createObjectStore('key'); o.onerror = () => no(o.error); o.onblocked = no;
  o.onsuccess = () => { const t = o.result.transaction('key', mode); const r = fn(t.objectStore('key')); t.oncomplete = () => { o.result.close(); ok(r.result); }; t.onabort = () => { o.result.close(); no(t.error); }; };
});
const remember = () => mem('readwrite', (s) => s.put({ salt: box.salt, key }, 'vault')).catch(() => {});
/** 이 컴퓨터에서 저절로 열리지 않게 하고 잠급니다. */
export async function forget() { lock(); await mem('readwrite', (s) => s.delete('vault')); }

/** 보관함을 찾고, 이 컴퓨터가 열쇠를 기억하면 바로 엽니다. */
export async function load() {
  lock(); box = await fetchBox(); if (!box) return;
  const kept = await mem('readonly', (s) => s.get('vault')).catch(() => null); if (kept?.salt !== box.salt) return;
  try { people = await decrypt(box, kept.key); key = kept.key; } catch { lock(); }
}

async function store(next) {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // 저장할 때마다 새로 만듦
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(next))));
  const sealed = { ...box, iv: b64(iv), data: b64(data) };
  file = await G.saveAsset(ROLE, '전체 주민번호 보관함(암호화).json', new Blob([JSON.stringify(sealed)], { type: 'application/json' }));
  box = sealed; people = next;
}
export async function create(password) {
  if (await fetchBox()) { await load(); throw new Error('이미 보관함이 있습니다. 그 비밀번호로 열어 주세요.'); }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const head = { kind: 'kosin-vault', v: 1, rounds: ROUNDS, salt: b64(salt) };
  key = await derive(password, salt, ROUNDS); box = head;
  try { await store([]); } catch (e) { key = null; box = null; throw e; }
  await remember();
}
export async function unlock(password) {
  const b = await fetchBox();
  if (!b) { box = null; throw new Error('보관함이 없습니다. 설정에서 먼저 만들어 주세요.'); }
  const k = await derive(password, unb64(b.salt), b.rounds);
  let got;
  try { got = await decrypt(b, k); } catch { throw new Error('비밀번호가 맞지 않습니다.'); }
  box = b; key = k; people = got; await remember();
}
/** 다른 창에서 그 사이 저장했을 수 있으므로 드라이브의 것을 다시 읽어 고칩니다. */
async function change(fn) {
  if (!key) throw new Error('보관함이 잠겨 있습니다.');
  const b = await fetchBox();
  let now;
  try { now = await decrypt(b, key); } catch { lock(); throw new Error('보관함이 바뀌었습니다. 비밀번호로 다시 열어 주세요.'); }
  box = b;
  await store(fn(now));
}
export const put = ({ n, c, p, full }) => {
  const d = String(full).replace(/\D/g, ''); const x = { n, c, p, h: d.slice(0, 7), b: d.slice(6) };
  return change((now) => [x, ...now.filter((y) => !same(x, y))]);
};
export const remove = (x) => change((now) => now.filter((y) => !same(x, y)));

const okBirth = (s) => { const m = Number(s.slice(2, 4)); const d = Number(s.slice(4, 6)); return m >= 1 && m <= 12 && d >= 1 && d <= 31; };
/** 예전 발급대장(해마다 탭 하나)에서 이름, 교회, 노회, 주민번호만 읽습니다. 새 해와 아래쪽 줄이 먼저입니다. */
export function readOld(buf) {
  const wb = window.XLSX.read(buf); const year = (s) => Number(s.match(/20\d\d/)?.[0] || 0);
  const out = new Map();
  for (const sheet of [...wb.SheetNames].sort((a, b) => year(b) - year(a))) {
    const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, raw: false, defval: '' });
    const at = rows.slice(0, 30).findIndex((r) => r.some((v) => /^주민(등록)?번호/.test(String(v).replace(/\s/g, ''))));
    if (at < 0) continue;
    const head = rows[at].map((v) => String(v).replace(/\s/g, '')); const col = (re) => head.findIndex((v) => re.test(v));
    const c = { n: col(/^(대표자|성명|이름)/), c: col(/^교회/), p: col(/^노회/), r: col(/^주민(등록)?번호/) };
    if (c.n < 0 || c.c < 0) continue;
    for (const r of rows.slice(at + 1).reverse()) {
      const m = String(r[c.r]).trim().match(/^(\d{6})\s*[-–—]?\s*([1-8])(\d{6})?(?!\d)/);
      const n = nameKey(r[c.n]);
      if (!m || !n || !okBirth(m[1])) continue;
      const x = { n, c: String(r[c.c]).trim(), p: c.p < 0 ? '' : String(r[c.p]).trim(), h: m[1] + m[2] }; if (m[3]) x.b = m[2] + m[3];
      const id = n + m[1]; const old = out.get(id);
      if (!old) out.set(id, x);
      else if (x.b && !old.b) Object.assign(old, { h: x.h, b: x.b });
      else if (x.b && x.b !== old.b) old.x = true;
    }
  }
  if (!out.size) throw new Error('이 파일에서 이름과 주민번호 칸을 찾지 못했습니다. 예전 발급대장 엑셀 파일을 골라 주세요.');
  return [...out.values()];
}
/** 이미 있는 분은 그대로 두고, 전체 번호가 없던 분만 채웁니다. */
export async function merge(found) {
  const before = people.length;
  await change((now) => {
    const id = (x) => nameKey(x.n) + x.h.slice(0, 6); const map = new Map(now.map((x) => [id(x), { ...x }]));
    for (const x of found) { const y = map.get(id(x)); if (!y) map.set(id(x), x); else if (x.b && !y.b) Object.assign(y, { h: x.h, b: x.b, ...(x.x ? { x: true } : {}) }); }
    return [...map.values()];
  });
  return people.length - before;
}
