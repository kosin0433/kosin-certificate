// 신청함. 게시판에서 불러온 신청과 직접 넣은 신청을 로그인한 계정의 드라이브에 저장합니다. 주민등록번호 뒷자리는 가린 채로 둡니다.
import * as G from './google.js';

const readJson = async (role) => { const f = await G.findByRole(role); return f ? JSON.parse(await (await G.download(f.id)).text()) : []; };
const writeJson = (role, name, data) => G.saveAsset(role, name, new Blob([JSON.stringify(data)], { type: 'application/json' }));

// ---- 전화, 카톡, 메모로 받아 직접 넣은 신청
let manual = [];
export const manualList = () => manual;
export async function loadManual() { manual = await readJson('inbox-manual'); }
/** 다른 창에서 넣은 것을 덮어쓰지 않게 드라이브의 것을 다시 읽어 고칩니다. */
async function changeManual(fn) {
  await loadManual();
  const next = fn(manual);
  await writeJson('inbox-manual', '직접 넣은 신청(웹).json', next);
  manual = next;
}
export const saveManual = (x) => changeManual((list) => (list.some((y) => y.source === x.source) ? list.map((y) => (y.source === x.source ? x : y)) : [x, ...list]));

// ---- 게시판에서 불러온 신청. 다시 불러와도 앞의 것은 남고, 같은 글은 새로 읽은 내용으로 바꿉니다.
let board = []; // 드라이브에 저장된 것
let waiting = []; // 아직 저장하지 않은 것
let removed = new Set(); // 지운 글의 주소. 다시 불러와도 넣지 않습니다.
let turn = Promise.resolve(); // 저장은 한 번에 하나씩
const inTurn = (fn) => { const p = turn.then(fn); turn = p.catch(() => {}); return p; };
const serial = (x) => Number(x.source.match(/(\d+)\D*$/)?.[1]) || 0;
/** 게시판 글은 글 고유번호로 견줍니다. www 가 붙거나 주소 모양이 달라도 같은 글입니다. */
export const postKey = (url) => (/^https?:/.test(url) ? `글${url.match(/(\d+)\D*$/)?.[1] || url}` : url);
const clock = (v) => /\d:\d\d/.test(v || ''); // 날짜만 온 것이 전에 읽은 시각을 지우지 않게
const merge = (old, add) => { // 글 하나에 한 줄. 새로 온 것이 앞의 것을 대신하고, 번호나 내용이 없으면(제목만 온 경우) 전에 읽은 것을 둡니다.
  const map = new Map(); const gone = new Set([...removed].map(postKey));
  for (const x of [...old, ...add]) {
    const k = postKey(x.source); const was = map.get(k);
    map.set(k, was ? { ...x, source: was.source, no: x.no || was.no, text: x.text || was.text, title: x.title || was.title, writer: x.writer || was.writer || '', when: clock(x.when) || !clock(was.when) ? x.when || was.when : was.when, changed: x.changed || was.changed } : x);
  }
  return [...map.values()].filter((x) => !gone.has(postKey(x.source))).sort((a, b) => serial(b) - serial(a)); // 새 글이 위
};
export const boardList = () => merge(board, waiting);
export const unsaved = () => waiting.length > 0;
export const addBoard = (items) => { waiting = merge(waiting, items); };
const readBoard = async () => { const [gone, list, bin] = await Promise.all(['inbox-hidden', 'inbox-board', 'inbox-trash'].map(readJson)); removed = new Set(gone); board = list; trash = bin; };
const saveBoard = async (next) => { await writeJson('inbox-board', '게시판 신청(웹).json', next); board = next; };
const saveRemoved = async (next) => { await writeJson('inbox-hidden', '지운 게시판 신청(웹).json', [...next]); removed = next; };
const saveTrash = async (next) => { await writeJson('inbox-trash', '신청함 휴지통(웹).json', next); trash = next; };
/** 드라이브의 것을 다시 읽어 합칩니다. 저장하지 못하면 이 창에는 그대로 남습니다. */
export const syncBoard = () => inTurn(async () => {
  await readBoard();
  const now = waiting; const next = merge(board, now);
  if (now.length && JSON.stringify(next) !== JSON.stringify(board)) await saveBoard(next);
  board = next; waiting = waiting.filter((x) => !now.includes(x));
});

// ---- 휴지통. 지운 신청은 내용까지 여기에 두었다가 되돌리거나 완전히 지웁니다.
let trash = [];
export const trashList = () => trash;
/** 내용 없이 주소만 남은, 완전히 지운 게시판 글의 수 */
export const goneCount = () => [...removed].filter((u) => !trash.some((x) => x.source === u)).length;
/** 고른 신청을 휴지통으로 옮깁니다. 홈페이지의 글과 발급대장은 그대로입니다. 도중에 끊겨도 잃지 않게 휴지통에 먼저 적습니다. */
export const remove = (sources) => inTurn(async () => {
  const gone = new Set(sources);
  await Promise.all([readBoard(), loadManual()]);
  const posts = merge(board, waiting).filter((x) => gone.has(x.source)); const mine = manual.filter((x) => gone.has(x.source));
  if (!posts.length && !mine.length) return;
  const at = new Date().toISOString();
  await saveTrash([...[...mine, ...posts].map((x) => ({ ...x, trashed: at })), ...trash.filter((x) => !gone.has(x.source))]);
  if (mine.length) await changeManual((list) => list.filter((x) => !gone.has(x.source)));
  if (!posts.length) return;
  await saveRemoved(new Set([...removed, ...posts.map((x) => x.source)]));
  waiting = waiting.filter((x) => !gone.has(x.source));
  await saveBoard(board.filter((x) => !gone.has(x.source)));
});
/** 휴지통에서 신청함으로 되돌립니다. 되돌릴 곳에 먼저 적고 휴지통에서 뺍니다. */
export const restore = (sources) => inTurn(async () => {
  const back = new Set(sources); await readBoard();
  const items = trash.filter((x) => back.has(x.source)).map(({ trashed, ...x }) => x); const mine = items.filter((x) => x.manual); const posts = items.filter((x) => !x.manual);
  if (mine.length) await changeManual((list) => [...mine.filter((x) => !list.some((y) => y.source === x.source)), ...list].sort((a, b) => (a.when < b.when ? 1 : -1)));
  if (posts.length) { await saveRemoved(new Set([...removed].filter((u) => !back.has(u)))); await saveBoard(merge(posts, board)); }
  await saveTrash(trash.filter((x) => !back.has(x.source)));
});
/** 휴지통에서 완전히 지웁니다. 게시판 글은 주소만 남겨 다시 들어오지 않게 합니다. */
export const purge = (sources) => inTurn(async () => { const gone = new Set(sources); await readBoard(); await saveTrash(trash.filter((x) => !gone.has(x.source))); });
/** 완전히 지운 게시판 글도 목록에서 다시 불러올 수 있게 합니다. */
export const forgetGone = () => inTurn(async () => { await readBoard(); await saveRemoved(new Set([...removed].filter((u) => trash.some((x) => x.source === u)))); });

// ---- 보는 순서. desc 새 신청이 위로, asc 오래된 신청이 위로. 고른 것은 드라이브에 두어 다음에도 씁니다.
let order = 'desc';
export const currentOrder = () => order;
export async function loadOrder() { const [v] = await readJson('inbox-order'); order = v === 'asc' ? 'asc' : 'desc'; }
export const setOrder = (v) => { order = v; return inTurn(() => writeJson('inbox-order', '신청함 순서(웹).json', [v])); };
/** 들어온 순서로 늘어놓습니다. 게시판 글끼리는 글 번호 순서, 직접 넣은 신청은 넣은 때에 맞춰 그 사이에 넣습니다. at 은 견줄 수 있는 때를 줍니다. */
export function inOrder(list, at) {
  const posts = list.filter((x) => !x.manual).sort((a, b) => serial(a) - serial(b)); const mine = list.filter((x) => x.manual).sort((a, b) => (a.when < b.when ? -1 : a.when > b.when ? 1 : 0)); const out = [];
  for (const p of posts) { while (at(p) && mine.length && at(mine[0]) < at(p)) out.push(mine.shift()); out.push(p); }
  out.push(...mine); return order === 'asc' ? out : out.reverse();
}
