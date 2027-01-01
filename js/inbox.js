// 신청함. 게시판 신청은 이 창의 메모리에만 두고, 직접 넣은 신청은 로그인한 계정의 드라이브에 저장합니다.
import * as G from './google.js';

// ---- 전화, 카톡, 메모로 받아 직접 넣은 신청
let manual = [];
export const manualList = () => manual;
export async function loadManual() {
  const f = await G.findByRole('inbox-manual');
  manual = f ? JSON.parse(await (await G.download(f.id)).text()) : [];
}
/** 다른 창에서 넣은 것을 덮어쓰지 않게 드라이브의 것을 다시 읽어 고칩니다. */
async function changeManual(fn) {
  await loadManual();
  const next = fn(manual);
  await G.saveAsset('inbox-manual', '직접 넣은 신청(웹).json', new Blob([JSON.stringify(next)], { type: 'application/json' }));
  manual = next;
}
export const saveManual = (x) => changeManual((list) => (list.some((y) => y.source === x.source) ? list.map((y) => (y.source === x.source ? x : y)) : [x, ...list]));
export const removeManual = (source) => changeManual((list) => list.filter((y) => y.source !== source));

// ---- 숨긴 신청: 신청 내용은 두지 않고 어느 신청인지(글 주소나 접수 번호)만 적습니다.
let hidden = new Set();
export const isHidden = (source) => hidden.has(source);
export async function loadHidden() {
  const f = await G.findByRole('inbox-hidden');
  hidden = new Set(f ? JSON.parse(await (await G.download(f.id)).text()) : []);
}
export async function setHidden(source, on) {
  await loadHidden();
  if (on) hidden.add(source); else hidden.delete(source);
  await G.saveAsset('inbox-hidden', '숨긴 신청(웹).json', new Blob([JSON.stringify([...hidden])], { type: 'application/json' }));
}
