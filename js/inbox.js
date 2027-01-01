// 신청함: 게시판에서 한꺼번에 가져온 신청 글. 신청 내용은 이 창의 메모리에만 두고 따로 저장하지 않습니다.
import * as G from './google.js';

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
