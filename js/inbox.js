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
let removed = new Set(); // 지운 글의 주소. 내용은 두지 않으며, 다시 불러와도 넣지 않습니다.
let turn = Promise.resolve(); // 저장은 한 번에 하나씩
const inTurn = (fn) => { const p = turn.then(fn); turn = p.catch(() => {}); return p; };
const serial = (x) => Number(x.source.match(/(\d+)\D*$/)?.[1]) || 0;
const merge = (old, add) => { // 새로 읽은 것에 글 번호가 없으면 전에 읽은 번호를 둡니다.
  const map = new Map(old.map((x) => [x.source, x]));
  for (const x of add) map.set(x.source, { ...x, no: x.no || map.get(x.source)?.no || '' });
  return [...map.values()].filter((x) => !removed.has(x.source)).sort((a, b) => serial(b) - serial(a)); // 새 글이 위
};
export const boardList = () => merge(board, waiting);
/** 신청함에 있거나 지운 글의 번호. 불러올 때 이 글들은 다시 읽지 않습니다. */
export const knownPosts = () => [...new Set([...removed, ...boardList().map((x) => x.source)])].map((u) => u.match(/(\d+)\D*$/)?.[1]).filter(Boolean);
/** 이미 있는 글에 빠져 있던 게시판 번호를 채웁니다. */
export const addNumbers = (old) => { const no = new Map(old.filter((x) => x.no).map((x) => [x.source, x.no])); addBoard(boardList().filter((x) => no.has(x.source) && x.no !== no.get(x.source)).map((x) => ({ ...x, no: no.get(x.source) }))); };
export const addBoard = (items) => { waiting = merge(waiting, items); };
const readBoard = async () => { removed = new Set(await readJson('inbox-hidden')); board = await readJson('inbox-board'); };
/** 드라이브의 것을 다시 읽어 합칩니다. 저장하지 못하면 이 창에는 그대로 남습니다. */
export const syncBoard = () => inTurn(async () => {
  await readBoard();
  const now = waiting; const next = merge(board, now);
  if (now.length && JSON.stringify(next) !== JSON.stringify(board)) await writeJson('inbox-board', '게시판 신청(웹).json', next);
  board = next; waiting = waiting.filter((x) => !now.includes(x));
});
/** 고른 신청을 신청함에서 지웁니다. 홈페이지의 글과 발급대장은 그대로입니다. */
export const remove = (sources) => inTurn(async () => {
  const gone = new Set(sources);
  if (manual.some((x) => gone.has(x.source))) await changeManual((list) => list.filter((x) => !gone.has(x.source)));
  await readBoard();
  const posts = [...board, ...waiting].filter((x) => gone.has(x.source)).map((x) => x.source);
  if (!posts.length) return;
  const all = new Set([...removed, ...posts]);
  await writeJson('inbox-hidden', '지운 게시판 신청(웹).json', [...all]); removed = all;
  waiting = waiting.filter((x) => !gone.has(x.source));
  const next = board.filter((x) => !gone.has(x.source));
  await writeJson('inbox-board', '게시판 신청(웹).json', next); board = next;
});
