// 교회 직인 모음. 직인 그림은 저장소에 두지 않고, 로그인한 계정의 구글 드라이브에만 둡니다.
// 목록 파일 하나와 그림 묶음 여러 개로 나누어, 필요한 교회의 묶음만 내려받습니다.
import * as G from './google.js';
import { readAsset } from './render.js';

const PART = 2_500_000; // 한 묶음의 크기(글자 수). 드라이브 한 번 올리기 한도(5MB)보다 작게.
const json = (o) => new Blob([JSON.stringify(o)], { type: 'application/json' });
const parts = new Map(); // 내려받은 묶음
let index = null;

export const churchKey = (s) => String(s || '').replace(/대한예수교장[로노]회/, '').replace(/[([].*?[)\]]/g, '').replace(/[\s()[\]]/g, '').replace(/교회$/, '');
export const presbyteryKey = (s) => String(s || '').replace(/[([].*?[)\]]/g, '').replace(/\s/g, '').replace(/노회$/, '');
const tabKey = (s) => churchKey(s).replace(/\d+$/, '');
export const count = () => index?.items.length || 0;
export const reset = () => { index = null; parts.clear(); };

export async function load() {
  const f = await G.findByRole('seals');
  index = f ? JSON.parse(await (await G.download(f.id)).text()) : null;
}
/** 준비한 직인 모음 파일을 드라이브에 올립니다. 묶음을 모두 올린 뒤에 목록을 바꾸므로 도중에 끊겨도 앞의 것이 남습니다. */
export async function savePack(file, progress) {
  let pack;
  try { pack = JSON.parse(await file.text()); } catch { pack = null; }
  if (pack?.kind !== 'kosin-church-seals' || !pack.items?.length) throw new Error('교회 직인 모음 파일이 아닙니다.');
  const items = []; const groups = [[]]; let size = 0;
  for (const { png, ...info } of pack.items) {
    if (size && size + png.length > PART) { groups.push([]); size = 0; }
    size += png.length;
    items.push({ ...info, at: groups.at(-1).push(png) - 1, part: groups.length - 1 });
  }
  const parent = await G.rootFolder(); const ids = [];
  for (const [i, g] of groups.entries()) {
    progress?.(i + 1, groups.length);
    ids.push((await G.upload({ name: `교회 직인 묶음 ${i + 1}(웹).json`, blob: json(g), parent, role: 'seal-part' })).id);
  }
  const own = (index?.items || []).filter((x) => x.own);
  const next = { items: [...own, ...items.map((x) => ({ ...x, part: ids[x.part] }))] };
  await G.saveAsset('seals', '교회 직인 목록(웹).json', json(next));
  index = next; parts.clear();
  return items.length;
}
/** 직접 올린 직인을 그 교회의 직인으로 저장합니다. 다음부터 이 직인이 먼저 쓰입니다. */
export async function saveOwn({ church, presbytery, pastor, addr }, asset) {
  const { id } = await G.upload({ name: `교회 직인_${churchKey(church)}(웹)`, blob: new Blob([asset.bytes], { type: asset.mime }), parent: await G.rootFolder(), role: 'seal-own' });
  await load(); // 그 사이 다른 창에서 저장한 것을 지우지 않도록 다시 읽는다
  const item = { tab: '직접 저장한 직인', church, presbytery, pastor: pastor || '', addr: addr || '', file: id, own: true };
  const same = (x) => x.own && churchKey(x.church) === churchKey(church) && presbyteryKey(x.presbytery) === presbyteryKey(presbytery);
  const next = { items: [item, ...(index?.items || []).filter((x) => !same(x))] };
  await G.saveAsset('seals', '교회 직인 목록(웹).json', json(next));
  index = next;
  return item;
}
export async function image(item) {
  if (item.file) return readAsset(await G.download(item.file));
  if (!parts.has(item.part)) {
    const p = G.download(item.part).then((b) => b.text()).then(JSON.parse);
    parts.set(item.part, p); p.catch(() => parts.delete(item.part));
  }
  const s = atob((await parts.get(item.part))[item.at]);
  return { mime: 'image/png', bytes: Uint8Array.from(s, (c) => c.charCodeAt(0)) };
}
/** 이름과 노회가 모두 맞는 직인이 하나뿐일 때만 auto 로 돌려줍니다. 나머지는 사람이 고릅니다. */
export function find({ church, presbytery }) {
  const k = churchKey(church); const p = presbyteryKey(presbytery);
  if (!index || !k) return { auto: null, list: [] };
  const all = index.items.map((x) => ({ x, name: churchKey(x.church) === k, tab: tabKey(x.tab) === k, pres: Boolean(p) && presbyteryKey(x.presbytery) === p })).filter((m) => m.name || m.tab);
  all.sort((a, b) => (b.name - a.name) || (b.pres - a.pres));
  const sure = all.filter((m) => m.name && m.pres);
  const auto = sure.find((m) => m.x.own) || (sure.length === 1 ? sure[0] : null);
  return { auto: auto?.x || null, list: all.map((m) => m.x) };
}
export function searchAll(q) {
  const k = churchKey(q);
  return index && k.length ? index.items.filter((x) => churchKey(x.church).includes(k) || churchKey(x.tab).includes(k)) : [];
}
