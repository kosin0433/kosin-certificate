// 신청함: 게시판에서 한꺼번에 가져온 신청 글과 구글 신청서로 들어온 신청.
// 신청 내용은 이 창의 메모리에만 두고 따로 저장하지 않습니다.
import * as G from './google.js';
import { TYPES } from './certs.js';

const FORMS = 'https://forms.googleapis.com/v1/forms';
const TITLE = '고신총회 증명서 신청서';
const text = (required, paragraph = false) => ({ required, textQuestion: { paragraph } });
const choice = (type, values, required = true) => ({ required, choiceQuestion: { type, options: values.map((value) => ({ value })) } });
/** label 은 신청 글을 읽을 때 쓰는 칸 이름입니다. */
export const QUESTIONS = [
  { title: '신청하시는 분 성함', label: '신청인', question: text(true) },
  { title: '연락처 (휴대전화)', label: '연락처', question: text(true) },
  { title: '신청할 증명서', label: '신청증명서', question: choice('CHECKBOX', TYPES.map((t) => `${t}증명서`)) },
  { title: '소속 노회', label: '노회명', question: text(true) },
  { title: '교회 이름', label: '교회명', question: text(true) },
  { title: '증명서에 들어갈 분의 성명', label: '대표자성명', question: text(true) },
  { title: '그분의 직위 (예: 담임목사)', label: '직위', question: text(true) },
  { title: '그분의 주민등록번호 앞 7자리 (예: 700203-1)', label: '주민등록번호', description: '뒷번호 여섯 자리는 적지 마세요. 증명서에는 700203-1****** 모양으로 나옵니다.', question: text(true) },
  { title: '그분의 주소 (재직·경력증명서일 때)', label: '본인주소', question: text(false) },
  { title: '용도 (제출할 곳)', label: '용도', question: text(true) },
  { title: '부수', label: '부수', question: text(true) },
  { title: '받는 방법', label: '수신방법', description: '여러 개 고를 수 있습니다.', question: choice('CHECKBOX', ['이메일 (PDF)', '우편', '팩스']) },
  { title: '받을 이메일', label: '이메일', question: text(false) },
  { title: '받을 팩스번호', label: '팩스번호', question: text(false) },
  { title: '우편으로 받을 우편번호', label: '우편번호', question: text(false) },
  { title: '우편으로 받을 주소', label: '우편주소', question: text(false) },
  { title: '더 적을 내용 (경력, 안수일 등)', label: '더 적은 내용', question: text(false, true) },
  { title: '개인정보 수집 동의', label: '개인정보 동의', description: '적어 주신 내용은 증명서 발급과 신청자 확인에만 씁니다.', question: choice('CHECKBOX', ['동의합니다']) },
];

export async function findForm() {
  const f = await G.findByRole('form');
  return f ? { id: f.id, edit: `https://docs.google.com/forms/d/${f.id}/edit`, ...(await describe(f.id)) } : null;
}
async function describe(id) {
  const f = await G.api(`${FORMS}/${id}`);
  const labels = {};
  for (const i of f.items || []) {
    const q = i.questionItem?.question?.questionId;
    if (q) labels[q] = QUESTIONS.find((x) => x.title === i.title)?.label || i.title;
  }
  return { url: f.responderUri, labels };
}
/** 신청서를 만들고, 주소를 아는 사람은 누구나 신청할 수 있게 엽니다. 끝까지 만들어진 뒤에만 표시를 붙이므로 도중에 끊기면 다시 만들면 됩니다. */
export async function createForm() {
  const { formId } = await G.api(FORMS, { method: 'POST', json: { info: { title: TITLE, documentTitle: `${TITLE}(웹)` } } });
  await G.api(`${FORMS}/${formId}:batchUpdate`, { method: 'POST', json: { requests: [
    { updateFormInfo: { info: { description: '대한예수교장로회 고신총회 증명서를 신청하는 곳입니다.\n업무 시간은 월요일부터 금요일, 오전 9시부터 오후 4시까지입니다. 신청하신 분을 확인한 뒤 발급합니다.' }, updateMask: 'description' } },
    ...QUESTIONS.map(({ title, description, question }, index) => ({ createItem: { item: { title, ...(description ? { description } : {}), questionItem: { question } }, location: { index } } })),
  ] } });
  await G.api(`${FORMS}/${formId}:setPublishSettings`, { method: 'POST', json: { publishSettings: { publishState: { isPublished: true, isAcceptingResponses: true } } } });
  await G.api(`https://www.googleapis.com/drive/v3/files/${formId}/permissions?fields=id`, { method: 'POST', json: { type: 'anyone', role: 'reader', view: 'published' } });
  await G.api(`https://www.googleapis.com/drive/v3/files/${formId}?fields=id`, { method: 'PATCH', json: { appProperties: { kosinCert: 'form' } } });
  return findForm();
}
export async function responses(form) {
  const all = []; let page = '';
  do {
    const r = await G.api(`${FORMS}/${form.id}/responses?${new URLSearchParams({ pageSize: '1000', ...(page ? { pageToken: page } : {}) })}`);
    all.push(...(r.responses || [])); page = r.nextPageToken || '';
  } while (page);
  const order = Object.keys(form.labels);
  return all.map((r) => ({
    kind: '신청서', source: `신청서:${r.responseId}`, when: r.createTime,
    text: order.filter((q) => r.answers?.[q]).map((q) => `${form.labels[q]} : ${r.answers[q].textAnswers.answers.map((a) => a.value).join(', ').replace(/\s*\n\s*/g, ' ')}`).join('\n'),
  })).sort((a, b) => b.when.localeCompare(a.when));
}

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
