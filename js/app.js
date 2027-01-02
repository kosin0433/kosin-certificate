import { TYPES, CERTS, roleName, MAX_CAREER, fieldsFor, prepare, missing, maskRrn, rrnHead, rrnOrOne, fullRrn, churchFull, presbyteryFull, DENOM, withoutDenom, printedChurch } from './certs.js';
import { preview, makePdf, withoutLetterhead, joinPdf, readAsset } from './render.js';
import * as G from './google.js';
import { Ledger, DEFAULTS, TakenError, GoneError, REDONE, pad, parseNumber } from './ledger.js';
import { parseApplication, hideRrn, bookmarklet, listen } from './apply.js';
import { drawPdf } from './pdfview.js';
import { guess, inferWho } from './guess.js';
import { measureTilt, rotate } from './straighten.js';
import { readScan, sealSize } from './scan.js';
import { parseAddressBook, search } from './address.js';
import { METHODS, PAPER, onPaper, asPdf, blankPost, splitZip, destText, methodsOf, emailOf, postOf, remaining, sentAt, sentChange, askChange, dropChange, LABELS, perPage, labelPages, place, addressSheet } from './delivery.js';
import * as Vault from './vault.js';
import * as Inbox from './inbox.js';
import * as Seals from './seals.js';
import { sendMail, validEmail } from './mail.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const blankForm = () => ({ role: '담임목사', sex: '남', ordTitle: '목사', career: [{ from: '', to: '', what: '' }], purpose: '', copies: '1', methods: ['이메일'], email: '', fax: '', post: blankPost(), source: '' });

const S = { types: new Set(['소속']), shown: '소속', form: blankForm(), images: {}, book: [], ledger: null, settings: { ...DEFAULTS }, jobs: [], busy: false, rows: [] };

// ---------------------------------------------------------------- 알림
function notice(msg, error = false) {
  $('notice').hidden = !msg; $('notice').textContent = msg; $('notice').classList.toggle('error', error);
}
/** 한 번에 하나씩만 실행합니다. 두 번 눌러도 두 번 발급되지 않습니다. */
async function run(msg, fn) {
  if (S.busy) return;
  S.busy = true; document.body.style.cursor = 'progress'; syncButtons();
  if (msg) notice(msg);
  try { await G.keepAlive(); const m = await fn(); notice(typeof m === 'string' ? m : ''); } catch (e) { console.error(e.message); notice(e.message, true); }
  S.busy = false; document.body.style.cursor = ''; syncLogin(); syncButtons();
}
const locked = () => S.jobs.length > 0;
/** 로그인하기 전에는 로그인 화면만 보입니다. 로그인 시간이 끝난 때에는 적던 것을 잃지 않게 그대로 둡니다. */
const shut = () => document.body.classList.contains('shut');
function enter() { document.body.classList.remove('shut'); const f = S.held; S.held = null; if (f) { f(); return $('notice').textContent; } return ''; }
function leave() { for (const d of document.querySelectorAll('dialog[open]')) d.close(); document.body.classList.add('shut'); }
function syncButtons() {
  $('approve').disabled = S.busy || (locked() && S.jobs.every((j) => j.done));
  $('approve').textContent = locked() && !S.jobs.every((j) => j.done) ? '이어서 발급' : '승인하고 발급';
  $('gateLogin').disabled = S.busy; $('draft').disabled = S.busy; $('reset').disabled = S.busy;
  for (const e of document.querySelectorAll('.form input, .form select, .form textarea, .form .chips button, .form .hit, .form .career button, #readApply')) e.disabled = S.busy || locked();
  if (S.again?.same) $('certNo').disabled = true;
}

// ---------------------------------------------------------------- 날짜
function today() {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()).split('-').map(Number);
  return new Date(y, m - 1, d);
}
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const stamp = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' }).format(new Date());

// ---------------------------------------------------------------- 입력 칸
function field(f) {
  const v = S.form[f.key] ?? f.default ?? '';
  const set = (e) => { S.form[f.key] = e.target.value; later(); };
  if (f.type === 'career') return careerField();
  if (f.type === 'image') return sealField(f);
  let input;
  if (f.options) { input = el('select', {}, ...f.options.map((o) => el('option', { value: o, textContent: o }))); input.value = v; } else if (f.type === 'textarea') input = el('textarea', { rows: 4, value: v });
  else input = el('input', { value: f.key === 'rrn' ? rrnHead(v) : v, placeholder: f.placeholder || '', autocomplete: 'off' });
  input.name = f.key;
  input.oninput = set;
  if (f.key === 'rrn') {
    input.inputMode = 'numeric'; input.placeholder = '8001011';
    const hint = el('p', { id: 'rrnHint', className: 'hint' });
    input.oninput = () => { input.value = rrnHead(input.value); S.form.rrnAuto = input.value.length === 6; S.form.rrn = rrnOrOne(input.value); S.form.rrnFrom = ''; S.form.rrnPick = null; hint.textContent = rrnNote(); drawPick(pick); later(); };
    input.onchange = () => { input.value = S.form.rrn; later(); }; // 적는 동안에는 일곱째 숫자를 이어서 칠 수 있게 두고, 칸을 벗어날 때 1을 보여 줌
    const pick = el('div', { id: 'rrnPick' });
    hint.textContent = rrnNote(); drawPick(pick);
    return el('div', {}, el('label', {}, f.label, input), hint, pick);
  }
  if (f.key === 'church') return churchField(f, input);
  return el('label', { className: /addr|Addr|fact/.test(f.key) ? 'wide' : '' }, f.label, input);
}
// ---------------------------------------------------------------- 전에 발급한 기록에서 주민등록번호(가림) 가져오기
const rrnNote = () => S.form.rrnFrom || (S.form.rrnAuto ? '뒷자리 첫 숫자에 1을 넣었습니다. 여자는 2, 2000년 이후 출생은 남 3, 여 4로 고쳐 주세요.' : '');
const squash = (v) => String(v || '').replace(/\s/g, '');
/** 전에 발급한 분들. 발급대장의 새 기록이 먼저이고, 열려 있으면 보관함도 봅니다. h 는 번호 앞 7자리 */
const pastRecords = () => [...S.rows.filter((r) => !['취소', REDONE].includes(r.상태)).map((r) => ({
  n: r.성명, c: r.교회명, p: r.노회, h: /^\d{6}-[1-8]\*{6}$/.test(r['주민등록번호(가림)']) ? rrnHead(r['주민등록번호(가림)']) : '', r: r.비고.match(/직위: ([^/]+?)(?: \/|$)/)?.[1] || '', at: [r.교회명, r.비고.match(/주소록 이름: (.+)$/)?.[1]], from: `발급대장의 ${r.발급번호}호(${r.교회명})` })),
...Vault.list().map((x) => ({ ...x, r: '', at: [x.c], from: `보관함(${x.c})` }))];
/**
 * 이름과 생년월일이 같은 기록이 있으면 일곱째 숫자를 채웁니다. 생년월일이 없으면 이름, 교회, 노회가 같은 사람이 한 명일 때만 채우고, 여럿이거나 이름만 같으면 고르게 합니다.
 * 직접 적은 번호는 바꾸지 않습니다.
 */
function recall() {
  const f = S.form; const box = document.querySelector('[name=rrn]');
  if (locked() || !box || (document.activeElement === box && box.value && !f.rrnFrom) || $('useFull').checked) return;
  const birth = f.rrnAuto ? f.rrn.slice(0, 6) : ''; const key = [f.name, f.church, f.presbytery, birth].map(squash).join('|');
  if (f.rrnKey === key) return;
  f.rrnPick = null;
  if (f.rrnFrom && !birth) Object.assign(f, { rrn: '', rrnFrom: '' }); // 이름이나 교회를 고치면 앞사람 번호를 비움
  f.rrnKey = key;
  if (squash(f.name) && (birth || !f.rrn)) {
    const named = pastRecords().filter((x) => x.h).filter((x) => Vault.nameKey(x.n) === Vault.nameKey(f.name));
    const old = named.filter((x) => (birth ? x.h.startsWith(birth) : x.at.some((c) => Vault.sameChurch({ c, p: x.p }, f.church, f.presbytery))));
    const people = (list) => [...new Map([...list].reverse().map((x) => [x.h.slice(0, 6), x])).values()].reverse(); // 한 사람에 새 기록 하나
    if (new Set(old.map((x) => x.h.slice(0, 6))).size > 1) Object.assign(f, { rrnFrom: '이름과 교회가 같은 분이 둘 이상 있습니다. 맞는 분을 눌러 주세요.', rrnPick: { list: people(old) } });
    else if (old.length) Object.assign(f, { rrn: old[0].h, rrnFrom: `${old[0].from} 기록에서 가져왔습니다. 다르면 고쳐 주세요.`, rrnAuto: false });
    else if (!birth) {
      const shut = Vault.exists() && !Vault.isOpen();
      f.rrnPick = { list: people(named).slice(0, 10), shut };
      f.rrnFrom = [named.length ? '이름은 같지만 교회나 노회가 다른 기록입니다. 맞는 분이 있으면 눌러 주세요.' : '생년월일이 없고, 발급대장에서도 전에 발급한 기록을 찾지 못했습니다.',
        shut ? '예전 대장의 기록은 보관함을 열면 찾습니다.' : !Vault.exists() ? '설정에서 보관함을 만들고 예전 발급대장을 넣으면 거기서도 찾습니다.' : ''].filter(Boolean).join(' ');
    }
  }
  box.value = f.rrn || ''; $('rrnHint').textContent = rrnNote(); drawPick($('rrnPick'));
  if (document.activeElement === box) box.select(); // 바로 고쳐 칠 수 있게
}
// ---------------------------------------------------------------- 전체 번호 보관함
const masked = (x) => `${x.n} ${maskRrn(x.h)} ${[x.c, x.p].filter(Boolean).join(', ')}`;
/** 주민등록번호 칸 아래에 고를 사람과 보관함 열기를 보여 줍니다. */
function drawPick(out) {
  const f = S.form; const { list = [], shut } = f.rrnPick || {};
  out.replaceChildren(...list.map((x) => el('button', { type: 'button', className: 'hit', textContent: `${maskRrn(x.h)} ${[x.at[0], x.p].filter(Boolean).join(', ')}`, onclick: () => {
    Object.assign(f, { rrn: x.h, rrnAuto: false, rrnPick: null, rrnFrom: `${x.from} 기록에서 고르셨습니다. 다르면 고쳐 주세요.` });
    document.querySelector('[name=rrn]').value = x.h; $('rrnHint').textContent = rrnNote(); drawPick(out); later();
  } })), ...(shut ? [unlocker('vaultPw3')] : []));
}
function unlocker(id, done) {
  const pw = el('input', { type: 'password', id, autocomplete: 'off' });
  const go = () => run('보관함을 여는 중입니다.', async () => { const v = pw.value; pw.value = ''; await Vault.unlock(v); S.form.rrnKey = ''; S.fullKey = ''; drawVault(); draw(); done?.(); return '보관함을 열었습니다. 이 컴퓨터에서는 다음부터 로그인만 하면 저절로 열립니다.'; });
  pw.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  return el('div', { className: 'unlock' }, el('label', {}, '보관함 비밀번호', pw), el('button', { type: 'button', textContent: '열기', onclick: go }));
}
/** 「전체 번호로 발급」을 켰을 때 그 한 사람의 뒷자리를 찾습니다. 이름, 생년월일, 교회가 모두 같은 한 명일 때만 저절로 채우고, 아니면 고르게 합니다. */
function recallFull() {
  const out = $('vaultBox'); const f = S.form; const input = $('rrnFull');
  if (!$('useFull').checked || locked()) return;
  const birth = rrnHead(f.rrn).slice(0, 6);
  const key = [!Vault.exists() ? '없음' : Vault.isOpen() ? '열림' : '잠김', ...(Vault.isOpen() ? [f.name, f.church, f.presbytery, birth] : [])].map(squash).join('|');
  if (S.fullKey === key) return;
  if (S.fullAuto && input.value === S.fullAuto) input.value = ''; // 사람이 바뀌면 앞사람 번호를 비움
  S.fullKey = key; S.fullAuto = '';
  const say = (t) => el('p', { className: 'hint', textContent: t });
  if (!Vault.exists()) { out.replaceChildren(say('설정에서 「전체 주민번호 보관함」을 만들면, 적은 번호를 저장해 두고 다음부터 불러옵니다.')); return; }
  if (!Vault.isOpen()) { out.replaceChildren(unlocker('vaultPw')); return; }
  if (!squash(f.name)) { out.replaceChildren(say('성명을 적으면 보관함에서 찾습니다.')); return; }
  const use = (x) => {
    f.rrn = x.h; f.rrnAuto = false; f.rrnFrom = ''; input.value = x.b; S.fullAuto = x.b;
    S.fullKey = ['열림', f.name, f.church, f.presbytery, x.h.slice(0, 6)].map(squash).join('|');
    const box = document.querySelector('[name=rrn]'); if (box) { box.value = x.h; $('rrnHint').textContent = ''; }
    out.replaceChildren(say(`보관함에서 가져왔습니다. (${[x.c, x.p].filter(Boolean).join(', ')})${x.x ? ' 예전 대장에 다른 번호도 있으니 꼭 확인해 주세요.' : ''}`)); later();
  };
  const near = Vault.list().filter((x) => x.b && Vault.nameKey(x.n) === Vault.nameKey(f.name) && (birth.length === 6 ? x.h.startsWith(birth) : Vault.sameChurch(x, f.church, f.presbytery)));
  if (near.length === 1 && birth.length === 6 && Vault.sameChurch(near[0], f.church, f.presbytery) && !input.value) { use(near[0]); return; }
  out.replaceChildren(...(near.length ? [say('보관함에서 찾았습니다. 맞는 분을 누르면 채워집니다.'), ...near.slice(0, 10).map((x) => el('button', { type: 'button', className: 'hit', textContent: masked(x), onclick: () => use(x) }))]
    : [say('보관된 번호가 없습니다. 뒷자리 7자리를 적으면 발급할 때 암호화해 저장합니다.')]));
}
/** 발급이 끝난 전체 번호를 보관합니다. 저장하지 못해도 발급은 끝난 것입니다. */
async function keepFull() {
  const k = S.keep; S.keep = null;
  if (!k || !Vault.exists()) return '';
  if (!Vault.isOpen()) return '\n보관함이 닫혀 있어 전체 번호는 저장하지 않았습니다.';
  const old = Vault.list().find((x) => x.b && Vault.nameKey(x.n) === Vault.nameKey(k.n) && x.h + x.b.slice(1) === k.full.replace(/\D/g, '') && Vault.sameChurch(x, k.c, k.p));
  if (old) return '';
  try { await Vault.put(k); drawVault(); return '\n전체 번호를 보관함에 저장했습니다.'; } catch (e) { return `\n전체 번호는 보관함에 저장하지 못했습니다. ${e.message}`; }
}
function drawVault() {
  const box = $('vaultPanel'); const all = Vault.list();
  $('stateVault').textContent = !G.signedIn() ? '로그인하면 쓸 수 있습니다.' : S.vaultError || (!Vault.exists() ? '아직 없습니다.' : !Vault.isOpen() ? '잠겨 있습니다.' : `열려 있습니다. ${all.length}명 (전체 번호 ${all.filter((x) => x.b).length}명)`);
  if (!G.signedIn() || S.vaultError) { box.replaceChildren(); return; }
  if (!Vault.exists()) {
    const [a, b] = ['vaultNew', 'vaultNew2'].map((id) => el('input', { type: 'password', id, autocomplete: 'off' }));
    box.replaceChildren(el('label', {}, '새 비밀번호 (8자 이상)', a), el('label', {}, '한 번 더', b), el('button', { type: 'button', id: 'vaultCreate', textContent: '보관함 만들기', onclick: () => run('보관함을 만드는 중입니다.', async () => {
      if (a.value.length < 8) throw new Error('비밀번호를 8자 이상으로 적어 주세요.');
      if (a.value !== b.value) throw new Error('두 비밀번호가 서로 다릅니다.');
      await Vault.create(a.value); S.fullKey = ''; drawVault(); draw(); return '보관함을 만들었습니다. 이 컴퓨터에서는 로그인만 하면 저절로 열립니다. 다른 컴퓨터에서는 비밀번호가 있어야 하니 따로 적어 두세요.';
    }) }));
    return;
  }
  if (!Vault.isOpen()) { box.replaceChildren(unlocker('vaultPw2')); return; }
  const file = el('input', { type: 'file', id: 'vaultImport', accept: '.xlsx,.xls' });
  file.onchange = () => file.files[0] && run('예전 발급대장을 읽는 중입니다. 잠시 걸립니다.', async () => {
    const found = Vault.readOld(await file.files[0].arrayBuffer()); file.value = '';
    const added = await Vault.merge(found); S.form.rrnKey = ''; S.fullKey = ''; drawVault(); draw();
    return `${found.length}명을 읽어 새로 ${added}명을 보관함에 넣었습니다. 전체 번호가 있는 분은 ${found.filter((x) => x.b).length}명입니다. 원본 파일은 그대로입니다.`;
  });
  const hits = el('div', { id: 'vaultHits' }); const q = el('input', { id: 'vaultQuery', autocomplete: 'off' });
  q.oninput = () => hits.replaceChildren(...(squash(q.value).length < 2 ? [] : Vault.list().filter((x) => x.n.includes(squash(q.value))).slice(0, 20).map((x) => el('p', {}, `${masked(x)}${x.b ? ' (전체 번호 있음)' : ''} `,
    el('button', { type: 'button', textContent: '지우기', onclick: () => window.confirm(`${masked(x)}\n이 분의 번호를 보관함에서 지울까요? 되돌릴 수 없습니다.`) && run('지우는 중입니다.', async () => { await Vault.remove(x); drawVault(); return '보관함에서 지웠습니다.'; }) })))));
  box.replaceChildren(el('label', {}, '예전 발급대장(엑셀)에서 가져오기', file), el('label', {}, '이름으로 찾아 지우기', q), hits,
    el('button', { type: 'button', textContent: '잠그기', onclick: () => run('', async () => { try { await Vault.forget(); } finally { S.fullKey = ''; drawVault(); draw(); } return '보관함을 잠갔습니다. 다음에는 비밀번호를 적어야 열립니다.'; }) }), el('p', { className: 'hint', textContent: '이 컴퓨터에서는 로그인하면 저절로 열립니다. 「잠그기」를 누르면 다시 비밀번호를 묻습니다. 다른 컴퓨터에서 열거나 브라우저 기록을 지운 뒤에는 비밀번호가 필요하니 꼭 적어 두세요.' }));
}
// ---------------------------------------------------------------- 교회 직인
let sealTurn = 0;
const sealFor = (f) => (Seals.churchKey(f.church) ? `${Seals.churchKey(f.church)}|${Seals.presbyteryKey(f.presbytery)}` : '');
const sealName = (x) => `${withoutDenom(x.church) || x.tab} (${[x.presbytery, x.pastor].filter(Boolean).join(', ')}${x.own ? ', 직접 저장한 직인' : x.tab ? `, 탭 「${x.tab}」` : ''})`;
const useSeal = (asset, text, own = false) => { Object.assign(S.form, { churchSeal: asset, churchRaw: null, sealText: text, sealOwn: own, sealKey: sealFor(S.form) }); drawSeal(); draw(); };
function sealField(f) {
  const input = el('input', { type: 'file', id: 'fileChurchSeal', accept: '.png,.jpg,.jpeg,.pdf' });
  input.onchange = () => input.files[0] && run('직인을 찾는 중입니다.', async () => {
    const a = await readAsset(input.files[0]); const cut = await readScan(a);
    if (cut) { await openTurn({ ...churchTurn(), raw: cut, several: cut.several }); return; }
    useSeal(a, `올린 파일: ${input.files[0].name}`, true);
  });
  const q = el('input', { id: 'sealQuery', placeholder: '교회 이름 일부', autocomplete: 'off' });
  q.oninput = () => showSeals(Seals.searchAll(q.value), q.value ? '이름에 그 글자가 든 직인입니다.' : '');
  const box = el('fieldset', { className: 'wide' }, el('legend', { textContent: f.label }), el('div', { id: 'sealNow' }), el('div', { id: 'sealHits' }),
    ...(Seals.count() ? [el('label', {}, '직인 모음에서 직접 찾기', q)] : []), el('label', {}, '파일로 넣기 (A4 용지에 찍어 스캔한 JPG, PNG, PDF 또는 직인만 든 그림)', input));
  queueMicrotask(() => { drawSeal(); matchSeal(true); });
  return box;
}
const thumb = (a) => el('img', { className: 'seal', alt: '직인', src: URL.createObjectURL(new Blob([a.bytes], { type: a.mime })), onload: (e) => URL.revokeObjectURL(e.target.src) });
function drawSeal() {
  const f = S.form; const box = $('sealNow');
  if (!box) return;
  const can = f.churchSeal && f.sealOwn && G.signedIn() && f.church?.trim() && f.presbytery?.trim();
  box.replaceChildren(...(f.churchSeal ? [thumb(f.churchSeal), el('p', { className: 'hint', textContent: `${f.sealText}\n교회 이름과 직인이 맞는지 꼭 확인해 주세요.` })] : [el('p', { className: 'hint', textContent: '아직 직인이 없습니다.' })]),
    ...(f.churchSeal ? [el('button', { type: 'button', id: 'churchTurn', textContent: '기울기 바로잡기', disabled: locked(), onclick: () => run('', () => openTurn({ ...churchTurn(), raw: f.churchRaw || f.churchSeal })) })] : []),
    ...(can ? [el('button', { type: 'button', textContent: '이 교회 직인으로 저장', onclick: () => run('직인을 저장하는 중입니다.', async () => { await keepSeal(f); return '저장했습니다. 다음부터 이 교회에는 이 직인이 저절로 들어갑니다.'; }) })] : []));
}
async function keepSeal(f) {
  const x = await Seals.saveOwn({ church: churchFull(f.church), presbytery: presbyteryFull(f.presbytery), pastor: f.name, addr: f.churchAddr }, f.churchSeal);
  f.sealOwn = false; f.sealText = sealName(x); drawSeal(); drawState();
}
/** 교회 직인을 바로잡아 이 증명서에 쓰고, 교회와 노회가 적혀 있으면 그 교회 직인으로 저장합니다. */
const churchTurn = () => {
  const f = S.form;
  return { title: `${f.church?.trim() ? churchFull(f.church) : '교회'} 직인 바로잡기`, save: async (a, raw) => {
    if (S.form !== f || locked()) throw new Error('그 사이에 다른 증명서로 바뀌었습니다. 창을 닫고 다시 해 주세요.');
    useSeal(a, '바로잡은 직인', true); f.churchRaw = raw;
    if (!G.signedIn()) return '이 증명서에만 씁니다. 로그인하고 저장하면 다음부터 저절로 들어갑니다.';
    if (!f.church?.trim() || !f.presbytery?.trim()) return '이 증명서에 씁니다. 교회와 노회를 적고 「이 교회 직인으로 저장」을 누르면 다음부터 저절로 들어갑니다.';
    await keepSeal(f); return '저장했습니다. 다음부터 이 교회에는 이 직인이 저절로 들어갑니다.';
  } };
};
function showSeals(list, text) {
  const box = $('sealHits');
  if (!box) return;
  const turnNow = ++sealTurn;
  box.replaceChildren(...(text ? [el('p', { className: 'hint', textContent: text })] : []), ...list.slice(0, 8).map((x) => {
    const b = el('button', { type: 'button', className: 'hit', textContent: sealName(x), onclick: () => run('', async () => useSeal(await Seals.image(x), sealName(x))) });
    Seals.image(x).then((a) => { if (turnNow === sealTurn) b.prepend(thumb(a)); }).catch(() => {});
    return b;
  }));
}
/** 교회나 노회가 바뀌면 앞 교회의 직인을 빼고 새로 찾습니다. */
async function matchSeal(redraw = false) {
  const f = S.form; const key = sealFor(f);
  if (locked() || !$('sealNow') || (!redraw && key === S.sealSeen)) return;
  S.sealSeen = key;
  if (f.churchSeal && f.sealKey && f.sealKey !== key) { f.churchSeal = null; drawSeal(); draw(); }
  if (!Seals.count() && !f.churchSeal && G.signedIn()) { showSeals([], '교회 직인 모음이 아직 없어서 저절로 넣지 못합니다. 설정에서 「교회 직인 모음 (교회직인.json)」을 한 번 올려 주세요.'); return; }
  if (!Seals.count() || !key || f.churchSeal) { showSeals([], ''); return; }
  const { auto, list } = Seals.find(f);
  showSeals(auto ? [] : list, auto ? '' : list.length ? '비슷한 직인이 있습니다. 맞는 것을 눌러 주세요.' : '직인 모음에 이 교회가 없습니다. 파일로 넣어 주세요.');
  if (!auto) return;
  try {
    const a = await Seals.image(auto);
    if (S.form === f && sealFor(f) === key && !f.churchSeal && !locked()) useSeal(a, sealName(auto));
  } catch (e) { notice(`직인을 가져오지 못했습니다. ${e.message}`, true); }
}
/** 주소록에서 찾는 이름과 증명서에 찍을 이름을 따로 둡니다. 찍을 이름은 고치기 전까지 찾는 이름을 따라갑니다. */
function churchField(f, input) {
  const form = S.form;
  const print = el('input', { name: 'churchPrint', autocomplete: 'off' });
  const denom = el('input', { type: 'checkbox', id: 'denom' }); const hint = el('p', { id: 'printHint', className: 'hint' });
  const sync = () => {
    if (document.activeElement !== print) print.value = printedChurch(form);
    print.placeholder = printedChurch(form); hint.textContent = form.printFrom || '';
    denom.checked = printedChurch(form) ? printedChurch(form).startsWith(DENOM) : !form.noDenom;
  };
  S.syncPrint = sync;
  input.oninput = () => { form.church = input.value; if (form.printAuto) Object.assign(form, { churchPrint: '', printFrom: '', printKey: '' }); sync(); showHits(); later(); };
  print.oninput = () => { form.churchPrint = print.value; form.printAuto = false; form.printFrom = ''; sync(); later(); };
  print.onblur = sync;
  denom.onchange = () => {
    const past = form.printPast || ''; const bare = withoutDenom(printedChurch(form));
    form.noDenom = !denom.checked;
    form.churchPrint = !bare ? '' : !denom.checked ? bare : past.startsWith(DENOM) && withoutDenom(past) === bare ? past : `${DENOM} ${bare}`; // 다시 켜면 (고신)까지 전에 찍은 대로
    form.printAuto = !bare; form.printFrom = '';
    sync(); later();
  };
  sync();
  const out = document.createDocumentFragment();
  out.append(el('label', {}, '교회명 (주소록에서 찾기)', input),
    el('div', { className: 'wide' }, el('label', {}, '증명서에 찍을 교회 이름 (고칠 수 있습니다)', print),
      el('label', { className: 'check' }, denom, ' 앞에 「대한예수교장로회」 붙이기'), hint));
  return out;
}
/** 전에 증명서에 찍은 교회 이름. 새 기록이 먼저입니다. 모양(대한예수교장로회, (고신))을 알 수 있는 기록만 씁니다. */
const pastNames = () => [
  ...S.rows.filter((r) => !['취소', REDONE, '작성중'].includes(r.상태)).map((r) => ({
    at: [r.교회명, r.비고.match(/주소록 이름: (.+)$/)?.[1]], p: r.노회, name: r.비고.match(/찍은 이름: ([^/]+?)(?: \/|$)/)?.[1] || (r.교회명.startsWith('(') ? DENOM + r.교회명 : ''), from: `발급대장의 ${r.발급번호}호` })),
  ...Vault.list().map((x) => ({ at: [x.c], p: x.p, name: x.c.startsWith(DENOM) ? x.c : '', from: '예전 발급대장' })),
  ...Seals.names().map((x) => ({ at: [x.church], p: x.presbytery, name: /^대한예수교장노회/.test(x.church) ? '' : x.church, from: '예전 직인증명서' })),
].filter((x) => x.name);
/** 그 교회에 전에 찍은 이름을 기본값으로 넣습니다. 직접 고친 이름은 바꾸지 않고, 이름이 같은 다른 노회의 교회와 섞지 않습니다. */
function recallChurch() {
  const f = S.form; if (locked() || f.printAuto === false) return;
  const k = Seals.churchKey(f.church); const p = Seals.presbyteryKey(f.presbytery);
  const key = [k, p, S.rows.length, Vault.list().length, Seals.count()].join('|'); if (f.printKey === key) return;
  const same = k ? pastNames().filter((x) => x.at.some((c) => Seals.churchKey(c) === k)) : [];
  const where = new Set(same.map((x) => Seals.presbyteryKey(x.p)).filter(Boolean));
  const mine = p ? same.filter((x) => Seals.presbyteryKey(x.p) === p) : where.size <= 1 ? same : [];
  const old = mine[0] || (p && !where.size ? same[0] : null);
  Object.assign(f, { printKey: key, printAuto: true, printPast: old?.name || '', churchPrint: old?.name || '',
    printFrom: old ? `${old.from}에 적힌 이름을 넣었습니다.` : !k ? '' : !p && where.size > 1 ? '이름이 같은 교회가 여러 노회에 있습니다. 소속노회를 적으면 전에 찍은 이름을 찾습니다.' : '' });
  S.syncPrint?.();
}
/** 증명서 이름이 주소록에서 찾은 이름과 다르면 발급대장 비고에 남깁니다. */
const differs = (f) => Boolean(f.church?.trim()) && withoutDenom(churchFull(f.church)) !== withoutDenom(printedChurch(f));
function careerField() {
  const box = el('div', { className: 'wide' }, el('label', { textContent: '경력 (시작 / 끝 / 교회와 직위)' }));
  S.form.career.forEach((c, i) => {
    const mk = (k, ph) => el('input', { value: c[k], placeholder: ph, ariaLabel: `경력 ${i + 1} ${ph}`, oninput: (e) => { c[k] = e.target.value; later(); } });
    box.append(el('div', { className: 'career' }, mk('from', '2001. 01. 01'), mk('to', '현재'), mk('what', '○○교회 담임목사'),
      el('button', { type: 'button', textContent: '빼기', onclick: () => { S.form.career.splice(i, 1); if (!S.form.career.length) S.form.career.push({ from: '', to: '', what: '' }); drawFields(); draw(); } })));
  });
  if (S.form.career.length < MAX_CAREER) box.append(el('button', { type: 'button', textContent: '경력 줄 더하기', onclick: () => { S.form.career.push({ from: '', to: '', what: '' }); drawFields(); } }));
  return box;
}
function drawTypes() {
  $('types').replaceChildren(...TYPES.map((t) => el('button', { type: 'button', textContent: t, ariaPressed: String(S.types.has(t)), onclick: () => {
    if (S.types.has(t) && S.types.size > 1) S.types.delete(t); else S.types.add(t);
    S.shown = S.types.has(t) ? t : [...S.types][0];
    drawTypes(); drawFields(); draw();
  } })));
}
function drawFields() {
  $('fields').replaceChildren(...fieldsFor(S.types).map(field));
  const f = S.form;
  const plain = (key, label, on = f, name = key) => el('label', {}, label, el('input', { name, value: on[key] || '', autocomplete: 'off', oninput: (e) => { on[key] = e.target.value; } }));
  const pick = METHODS.map((m) => el('label', { className: 'check' }, el('input', { type: 'checkbox', name: 'method', value: m, checked: f.methods.includes(m), onchange: (e) => {
    f.methods = METHODS.filter((x) => (x === m ? e.target.checked : f.methods.includes(x)));
    if (m === '우편' && e.target.checked) fillPost();
    drawFields(); draw();
  } }), ` ${m}`));
  const from = (t, kind) => el('button', { type: 'button', textContent: t, onclick: () => { fillPost(kind); drawFields(); } });
  const post = el('fieldset', { className: 'wide' }, el('legend', { textContent: '우편 받을 곳' }),
    el('div', { className: 'chips' }, from('교회 주소 넣기', 'church'), from('본인 주소 넣기', 'home')),
    el('div', { className: 'grid post' }, plain('zip', '우편번호', f.post, 'postZip'), plain('tel', '전화번호', f.post, 'postTel'),
      el('div', { className: 'wide' }, plain('addr', '주소', f.post, 'postAddr')), el('div', { className: 'wide' }, plain('to', '받는 사람', f.post, 'postTo'))));
  $('delivery').replaceChildren(plain('purpose', '용도'), plain('copies', '부수'),
    el('fieldset', { className: 'wide' }, el('legend', { textContent: '받는 방법 (여러 개 고를 수 있습니다)' }), el('div', { className: 'chips' }, ...pick)),
    ...(f.methods.includes('이메일') ? [plain('email', '받을 이메일')] : []), ...(f.methods.includes('팩스') ? [plain('fax', '받을 팩스번호')] : []),
    ...(f.methods.includes('우편') ? [post] : []));
  showHits();
  syncButtons();
}
/** 우편 주소 칸을 채웁니다. 손으로 적은 칸은 두고, 비었거나 자동으로 넣었던 칸만 바꿉니다. */
function fillPost(kind) {
  recallChurch(); const f = S.form;
  if (kind) { f.postKind = kind; f.post.addr = ''; f.post.zip = ''; }
  const home = f.postKind === 'home';
  const from = splitZip(home ? f.addr : f.churchAddr);
  const auto = { addr: from.addr, zip: from.zip || (home ? f.homeZip : f.churchZip) || '',
    to: [home ? '' : withoutDenom(printedChurch(f)), f.applicant || f.name].filter(Boolean).join(' '), tel: home ? '' : f.churchTel || '' };
  const was = f.postAuto || {};
  const own = (k) => f.post[k].trim() && f.post[k] !== was[k];
  const ownAddr = own('addr') && f.post.addr !== auto.addr;
  for (const k of Object.keys(auto)) if (!own(k) && !(k === 'zip' && ownAddr)) f.post[k] = auto[k];
  f.postAuto = auto;
}
function showHits() {
  const box = $('bookHits');
  const f = S.form;
  if (!S.book.length || !f.church || (f.church.trim().length < 2)) { box.replaceChildren(); return; }
  const hits = search(S.book, f);
  const buttons = [];
  for (const b of hits) {
    const people = [...b.people];
    if (b.pastor && !people.some((p) => p.name === b.pastor)) people.unshift({ name: b.pastor, role: '담임목사', addr: '' });
    if (!people.length) people.push({ name: '', role: '', addr: '' });
    for (const p of people) {
      buttons.push(el('button', { type: 'button', className: 'hit', textContent: `${presbyteryFull(b.presbytery)} ${withoutDenom(churchFull(b.name))} · ${p.name || '(담임 없음)'} ${p.role} · ${b.addr}`, onclick: () => {
        Object.assign(f, { church: b.name, presbytery: b.presbytery, churchAddr: b.addr, name: p.name, role: roleName(p.role || f.role), addr: p.addr });
        Object.assign(f, { churchZip: b.zip, churchTel: b.tel || '', homeZip: p.zip || '' });
        if (!f.fax || f.fax === f.faxAuto) { f.fax = b.fax; f.faxAuto = b.fax; }
        fillPost();
        drawFields(); draw(); box.replaceChildren();
      } }));
    }
  }
  box.replaceChildren(el('p', { className: 'hint', textContent: hits.length ? '주소록에서 찾았습니다. 맞는 줄을 누르면 채워집니다.' : '주소록에 없는 교회명입니다. 직접 적어 주세요.' }), ...buttons.slice(0, 15));
}

// ---------------------------------------------------------------- 증명서 번호
// 저절로 들어간 번호(S.auto)를 그대로 두면 겹칠 때 다음 번호로 넘어가고, 직접 고친 번호는 꼭 그 번호만 씁니다.
async function refreshNo() {
  if (!S.ledger || locked()) return;
  const year = today().getFullYear();
  const before = S.auto;
  S.auto = pad(year, await S.ledger.next(year));
  const box = $('certNo');
  if (!box.value.trim() || box.value.trim() === before) box.value = S.auto;
}
/** 고른 증명서마다 붙을 번호. 여러 건이면 적은 번호부터 차례로 붙습니다. */
function planned(type) {
  const p = parseNumber($('certNo').value);
  const i = TYPES.filter((t) => S.types.has(t)).indexOf(type);
  return p && i >= 0 && p.n + i <= 9999 ? pad(p.year, p.n + i) : '';
}

// ---------------------------------------------------------------- 미리보기
let timer; let turn = 0;
const later = () => { clearTimeout(timer); timer = setTimeout(draw, 200); };
const paperView = () => onPaper(S.form.methods) && (S.paperView || !asPdf(S.form.methods));
const imagesFor = (form, paper = paperView()) => ({ letterhead: paper ? null : S.images.letterhead, seal: S.images.seal, churchSeal: form.churchSeal });
async function draw() {
  recallChurch(); matchSeal(); recall(); recallFull();
  const me = ++turn;
  const types = TYPES.filter((t) => S.types.has(t));
  if (!S.types.has(S.shown)) [S.shown] = types;
  const both = onPaper(S.form.methods) && asPdf(S.form.methods);
  const view = (t, v) => el('button', { type: 'button', textContent: t, ariaPressed: String(paperView() === v), onclick: () => { S.paperView = v; draw(); } });
  $('paperNote').replaceChildren(...(both ? [el('span', { className: 'chips' }, view('PDF용 (레터지 있음)', false), view('인쇄용 (레터지 없음)', true))]
    : [paperView() ? '레터지 종이에 인쇄하므로 레터지 그림을 뺐습니다.' : 'PDF로 보내므로 레터지 그림이 들어갑니다.']));
  $('previewTabs').replaceChildren(...(types.length > 1 ? types.map((t) => el('button', { type: 'button', textContent: t, ariaPressed: String(t === S.shown), onclick: () => { S.shown = t; draw(); } })) : []));
  try {
    const job = S.jobs.find((j) => j.type === S.shown);
    const { svg, overflow } = await preview(S.shown, prepare(S.form, { rrnFull: typedFull() }), { number: job?.number || planned(S.shown), date: job?.date || issueDate(S.again), president: S.settings.총회장, images: imagesFor(S.form) });
    if (me !== turn) return;
    $('sheet').replaceChildren(svg, ...(overflow.length ? [el('p', { className: 'warn', textContent: '글이 칸보다 깁니다. 조금 줄여 주세요.' })] : []));
  } catch (e) { notice(e.message, true); }
}

// ---------------------------------------------------------------- 신청 글
function fillFrom(raw, url = '', at = '', post = {}) {
  if (locked()) { notice('지금 쓰던 증명서를 마치고 「새로 쓰기」를 누른 다음 신청 글을 가져와 주세요.', true); return; }
  const a = parseApplication(raw);
  $('applyText').value = a.text; $('applyWhen').textContent = at;
  S.again = null; drawAgain();
  S.form = { ...blankForm(), source: hideRrn(url) };
  for (const k of ['church', 'presbytery', 'name', 'churchAddr', 'addr', 'role', 'rrn', 'purpose', 'email', 'fax']) if (a[k]) S.form[k] = a[k];
  S.form.rrnAuto = S.form.rrn?.length === 6; S.form.rrn = rrnOrOne(S.form.rrn);
  if (a.copies && /\d/.test(a.copies)) S.form.copies = a.copies;
  if (a.sex) S.form.sex = a.sex.includes('여') ? '여' : '남';
  if (a.methods.length) S.form.methods = a.methods;
  if (a.postAddr) { const p = splitZip(a.postAddr); Object.assign(S.form.post, { addr: p.addr, zip: p.zip || a.zip || '' }); }
  S.form.applicant = a.asker || a.to || ''; S.form.post.tel = a.tel || '';
  if (a.postAddr) S.form.post.to = a.to || a.name || '';
  fillWho(a, post); fillPost();
  if (a.types.length) { S.types = new Set(a.types); [S.shown] = a.types; }
  clearFull(); showTab('make'); drawTypes(); drawFields(); draw();
  const only6 = S.form.rrnAuto ? '\n생년월일만 있어 주민등록번호 뒷자리 첫 숫자에 1을 넣었습니다.' : '';
  notice(S.form.church ? `신청 글에서 칸을 채웠습니다. 맞는지 확인해 주세요.${only6}` : '신청 글에서 교회명을 찾지 못했습니다. 칸을 직접 채워 주세요.', !S.form.church);
}
/** 글에 교회나 성명이 없으면 신청인을 보고 주소록에서 찾아 넣고, 짐작한 것임을 보여 줍니다. */
function fillWho(a, post) {
  const out = $('whoBox'); out.hidden = true; out.replaceChildren(); const w = inferWho(a, { ...post, book: S.book, records: pastRecords() }); if (!w) return;
  const f = S.form; const lack = [a.church ? '' : '교회', a.name ? '' : '성명'].filter(Boolean).join('와 '); const by = w.by;
  const put = (p) => {
    if (!a.church) f.church = p.church; if (!a.presbytery) f.presbytery = p.presbytery || ''; if (!a.name) f.name = p.name; if (!a.role && p.role) f.role = p.role;
    if (p.book) { if (!a.churchAddr) f.churchAddr = p.book.addr; Object.assign(f, { churchZip: p.book.zip, churchTel: p.book.tel || '' }); if (!f.fax) { f.fax = p.book.fax; f.faxAuto = p.book.fax; } }
    if (!a.addr && p.addr) f.addr = p.addr;
  };
  const say = (t, ...more) => { out.hidden = false; out.replaceChildren(el('p', { textContent: t }), ...more); };
  const line = (p) => `${[presbyteryFull(p.presbytery), p.church, p.name, p.role].filter(Boolean).join(' ')} (${p.from})`;
  const told = (p) => `신청 글에 ${lack} 정보가 없어 ${p.pastor ? `${by}으로 담임목사를 찾아` : `${by}(으)로 ${p.from}에서 찾아`} 넣었습니다. 본인의 증명서가 맞는지 꼭 확인해 주세요.`;
  if (w.found) { put(w.found); say(told(w.found)); return; }
  if (w.church) f.church = w.church;
  if (w.picks.length) say(`신청 글에 ${lack} 정보가 없습니다. ${by}(으)로 찾은 분이 여럿이니 맞는 분을 눌러 주세요.`, ...w.picks.map((p) => el('button', { type: 'button', className: 'hit', textContent: line(p), onclick: () => { put(p); fillPost(); drawFields(); draw(); say(told(p)); } })));
  else say(`신청 글에 ${lack} 정보가 없고, ${w.tried}(으)로도 주소록에서 찾지 못했습니다. 직접 적어 주세요.`);
}

// ---------------------------------------------------------------- 발급
function clearFull() { S.fullKey = ''; S.fullAuto = ''; $('vaultBox').replaceChildren(); $('useFull').checked = false; $('rrnFull').value = ''; $('fullBox').hidden = true; }
/** 위 칸의 생년월일 6자리와 여기 적은 뒷자리 7자리를 이은 번호. 다 적지 않았거나 서로 맞지 않으면 빈 값. */
const joined = () => { const head = rrnHead(S.form.rrn); const back = $('rrnFull').value; return head.length === 7 && /^[1-8]\d{6}$/.test(back) && back[0] === head[6] && back.slice(0, 6) !== head.slice(0, 6) ? fullRrn(head.slice(0, 6) + back) : ''; };
const typedFull = () => ($('useFull').checked ? joined() : '');
function readFull() {
  if (!$('useFull').checked) return '';
  const head = rrnHead(S.form.rrn); const back = $('rrnFull').value;
  if (head.length !== 7) throw new Error('위의 주민등록번호 칸에 생년월일 6자리를 먼저 적어 주세요.');
  if (back.length !== 7) throw new Error('주민등록번호 뒷자리 7자리를 적거나, 전체 번호 발급을 꺼 주세요.');
  if (back.slice(0, 6) === head.slice(0, 6) || !/^[1-8]/.test(back)) throw new Error('생년월일이 아니라 주민등록번호 뒷자리 7자리를 적어 주세요.');
  if (!joined()) throw new Error('위 칸의 일곱째 숫자와 뒷자리의 첫 숫자가 서로 다릅니다.');
  return joined();
}
const baseName = (type, form, number) => [number || '초안', withoutDenom(printedChurch(form)) || form.name, CERTS[type].file].filter(Boolean).join('_').replace(/[\\/:*?"<>|]/g, '');

function save(bytes, name, type = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const paperName = (name) => `인쇄용_${name}`;
const draftPdf = () => run('초안을 만드는 중입니다.', async () => {
  const type = S.shown;
  const job = S.jobs.find((j) => j.type === type);
  if (job?.bytes) { if (paperView()) save(job.paperBytes, paperName(job.name)); else save(job.bytes, job.name); return ''; }
  save(await makePdf(type, prepare(S.form, { rrnFull: typedFull() }), { number: '', date: issueDate(S.again), president: S.settings.총회장, images: imagesFor(S.form) }), `${baseName(type, S.form)}.pdf`);
  return '번호가 없는 초안입니다.';
});

async function startJobs() {
  if (!G.signedIn()) throw new Error('먼저 구글 로그인을 해 주세요.');
  if (!S.ledger) throw new Error('설정에서 발급대장을 먼저 만들어 주세요.');
  if (!S.images.letterhead || !S.images.seal) throw new Error('설정에서 레터지와 총회장 직인을 먼저 넣어 주세요.');
  if (!S.settings.총회장.trim()) throw new Error('설정에서 총회장 이름을 먼저 적어 주세요.');
  recall(); recallFull(); // 방금 고친 이름이 미리보기에 반영되기 전이라도 앞사람 번호로 나가지 않게
  const rrnFull = readFull();
  const types = TYPES.filter((t) => S.types.has(t));
  for (const t of types) { const m = missing(t, S.form); if (m.length) throw new Error(`${CERTS[t].file}에 빠진 칸이 있습니다: ${m.join(', ')}`); }
  const { methods, post } = S.form;
  if (!methods.length) throw new Error('받는 방법을 하나 이상 골라 주세요.');
  if (methods.includes('우편')) {
    const no = [['우편번호', post.zip], ['주소', post.addr], ['받는 사람', post.to]].filter(([, v]) => !v.trim()).map(([k]) => k);
    if (no.length) throw new Error(`우편 주소에 빠진 칸이 있습니다: ${no.join(', ')}`);
  }
  if (methods.includes('이메일') && S.form.email.trim() && !validEmail(S.form.email.trim())) throw new Error('받을 이메일 주소를 확인해 주세요.');
  if (S.again) {
    if (S.again.same === null) $('againBox').scrollIntoView({ block: 'center' });
    if (S.again.same === null) throw new Error('원래 발급에 문제가 있었는지 골라 주세요. 위의 두 가지 가운데 하나를 누르면 됩니다.');
    if (types.length > 1) throw new Error('다시 발급은 증명서를 한 종류씩만 할 수 있습니다. 증명서 종류를 하나만 골라 주세요.');
    await S.ledger.checkOld(S.again.row);
  }
  const again = S.again && { ...S.again };
  if ($('certNo').value.trim() && !parseNumber($('certNo').value)) throw new Error('증명서 번호는 2027-0001처럼 적어 주세요.');
  await refreshNo(); draw();
  const manual = !again?.same && $('certNo').value.trim() !== S.auto;
  const numbers = types.map(planned);
  if (numbers.includes('')) throw new Error('증명서 번호는 2027-0001처럼 적어 주세요. 끝 번호는 9999까지입니다.');
  if (manual) {
    const { year } = parseNumber(numbers[0]);
    const used = await S.ledger.used(year);
    const taken = numbers.filter((x) => used.has(parseNumber(x).n));
    if (taken.length) throw new Error(`${taken.join(', ')}호는 이미 쓴 번호입니다. 다른 번호를 적어 주세요.`);
  }
  const who = `${printedChurch(S.form)} ${S.form.name}`.trim(); const same = again ? [] : recentSame(S.form, types);

  if (!window.confirm(`${again ? again.same ? `${again.row.발급번호}호를 번호와 발급일(${ymd(issueDate(again))})은 그대로 두고 고쳐서 발급합니다. 앞의 파일은 드라이브 휴지통으로 옮깁니다.\n` : `${again.row.발급번호}호는 그대로 두고, 새 번호와 오늘 날짜로 발급합니다.\n` : ''}${who}\n${types.map((t, i) => `${numbers[i]}호 ${CERTS[t].file}`).join('\n')}\n\n${[[methods.filter((m) => PAPER.includes(m)), '레터지 종이에 인쇄'], [methods.filter((m) => !PAPER.includes(m)), '레터지가 들어간 PDF']].filter(([m]) => m.length).map(([m, t]) => `${m.join(', ')}: ${t}`).join('\n')}\n${same.length ? `\n주의: 같은 분께 이미 발급한 것이 있습니다. ${same.map((r) => `${r.발급번호}호 ${CERTS[r.종류].file} (${r.발급일})`).join(', ')}\n신청이 두 번 들어온 것이 아닌지 확인해 주세요.\n` : ''}${types.length}건을 승인하고 이 번호로 발급할까요?`)) return false;
  const form = { ...S.form, methods: [...methods], post: { ...post }, career: S.form.career.map((c) => ({ ...c })) };
  const common = { form, rrnFull, date: issueDate(again), president: S.settings.총회장, images: imagesFor(form, false), paperImages: imagesFor(form, true) };
  S.jobs = types.map((type, i) => ({ type, uid: crypto.randomUUID(), want: manual ? parseNumber(numbers[i]) : null, again, ...common }));
  S.again = null; drawAgain();
  S.keep = rrnFull && types.some((t) => CERTS[t].fields.some((x) => x.key === 'rrn')) ? { n: form.name.trim(), c: withoutDenom(churchFull(form.church)), p: presbyteryFull(form.presbytery || form.ordPresbytery), full: rrnFull } : null;
  clearFull();
  return true;
}
async function issue(j) {
  const f = j.form;
  const hasRrn = CERTS[j.type].fields.some((x) => x.key === 'rrn');
  if (!j.number) {
    // 글이 칸을 넘치면 번호를 받기 전에 멈춥니다.
    await makePdf(j.type, prepare(f), { ...j, number: '0000-0000' });
    const record = {
      발급일: ymd(j.date), 종류: j.type, 교회명: withoutDenom(printedChurch(f)), 노회: presbyteryFull(f.presbytery || f.ordPresbytery), 성명: f.name,
      '주민등록번호(가림)': hasRrn ? maskRrn(f.rrn) : '', 용도: f.purpose, 부수: f.copies, 받는방법: f.methods.join(', '), 받는곳: destText(f), 승인일시: stamp(), 승인자: G.currentAccount(),
      신청글: f.source, 비고: [j.again ? (j.again.same ? `${ymd(today())}에 고쳐서 발급` : `${j.again.row.발급번호}호를 다시 발급`) : '', j.rrnFull && hasRrn ? '전체 번호로 발급' : '', f.role && CERTS[j.type].fields.some((x) => x.key === 'role') ? `직위: ${f.role.replace(/\//g, ' ')}` : '', printedChurch(f) ? `찍은 이름: ${printedChurch(f).replace(/\//g, ' ')}` : '', differs(f) ? `주소록 이름: ${withoutDenom(churchFull(f.church))}` : ''].filter(Boolean).join(' / '), 처리ID: j.uid };
    try { j.number = j.again?.same ? await S.ledger.again(j.again.row, record) : await S.ledger.claim(j.want?.year || j.date.getFullYear(), record, j.want?.n); } catch (e) {
      if (!(e instanceof TakenError)) throw e;
      j.want = null; // 확인한 뒤 그 사이에 다른 곳에서 쓴 경우
      throw new Error(`${e.message} 방금 다른 곳에서 쓴 것 같습니다. 이어서 발급하면 다음 빈 번호가 붙습니다.`);
    }
    if (j === S.jobs[0]) $('certNo').value = j.number;
  }
  j.name = `${baseName(j.type, f, j.number)}.pdf`;
  j.full = Boolean(j.rrnFull && hasRrn);
  const masked = await makePdf(j.type, prepare(f), j);
  const out = prepare(f, { rrnFull: j.full ? j.rrnFull : '' });
  const paper = { ...j, images: j.paperImages };
  j.bytes = j.full ? await makePdf(j.type, out, j) : masked;
  j.paperBytes = await makePdf(j.type, out, paper);
  j.paperSvg = (await preview(j.type, out, paper)).svg;
  if (!j.link) {
    const folder = await G.ensureFolder(`type-${j.type}`, CERTS[j.type].file, await G.rootFolder());
    j.link = (await G.upload({ name: j.name, blob: new Blob([masked], { type: 'application/pdf' }), parent: folder, role: `cert-${j.uid}` })).webViewLink;
  }
  if (!j.formSaved) { await keepForm(j).catch(() => {}); j.formSaved = true; } // 못 남겨도 발급은 되어야 함
  if (onPaper(f.methods) && !j.paperSaved) { // 나중에 발급대장에서 다시 인쇄할 수 있게
    const bytes = j.full ? await makePdf(j.type, prepare(f), paper) : j.paperBytes;
    const folder = await G.ensureFolder(`type-${j.type}`, CERTS[j.type].file, await G.rootFolder());
    await G.upload({ name: paperName(j.name), blob: new Blob([bytes], { type: 'application/pdf' }), parent: folder, role: `print-${j.uid}` });
    j.paperSaved = true;
  }
  await S.ledger.update(j.uid, { 상태: '발급', PDF: j.link });
  if (j.again?.same) { await S.ledger.retire(j.again.row, j.number, ymd(today())); j.oldLeft = !(await dropOldFiles(j.again.row)); } else if (j.again) await S.ledger.noteNew(j.again.row, j.number, ymd(today())); // 새 번호면 두 증명서를 모두 그대로 보관
  j.done = true; j.rrnFull = '';
}
const approve = () => run('발급하는 중입니다. 창을 닫지 마세요.', async () => {
  if (!S.jobs.length && !(await startJobs())) return '';
  syncButtons();
  try { for (const j of S.jobs) if (!j.done) await issue(j); } catch (e) {
    if (e instanceof GoneError) { S.jobs = []; throw e; }
    throw new Error(`${e.message}\n「이어서 발급」을 누르면 이미 받은 번호는 그대로 두고 계속합니다.`);
  } finally { drawResult(); draw(); }
  await readRows().catch(() => {}); // 못 읽어도 발급은 끝난 것
  return `${S.jobs.length}건을 발급했습니다.${S.jobs.some((j) => j.oldLeft) ? '\n앞의 잘못된 파일을 드라이브 휴지통으로 옮기지 못했습니다. 드라이브에서 직접 지워 주세요.' : ''}${await keepFull()}`;
});
async function printJobs(jobs) {
  await Promise.all(jobs.flatMap((j) => [...j.paperSvg.querySelectorAll('image')]).map((i) => { const p = new Image(); p.src = i.getAttribute('href'); return p.decode(); }));
  printNodes(jobs.map((j) => j.paperSvg.cloneNode(true)));
}
function printNodes(nodes) {
  $('print').replaceChildren(...nodes);
  document.body.classList.add('printing');
  window.addEventListener('afterprint', () => { document.body.classList.remove('printing'); $('print').replaceChildren(); }, { once: true });
  window.print();
}
function drawResult() {
  const done = S.jobs.filter((j) => j.done);
  if (!S.jobs.length) { $('result').replaceChildren(); return; }
  const text = `신청하신 ${done.map((j) => CERTS[j.type].file).join(', ')}가 발급되었습니다. ${[['이메일', '이메일'], ['팩스', '팩스'], ['우편', '우편으']].filter(([m]) => S.form.methods.includes(m)).map(([, t]) => `${t}로`).join(', ')}`.replace(/로$/, '로 보내드렸습니다.').trim();
  const paper = onPaper(S.form.methods);
  const pdf = asPdf(S.form.methods);
  $('result').replaceChildren(
    el('strong', { textContent: '발급 결과' }),
    el('ul', {}, ...S.jobs.map((j) => el('li', {}, `${j.number ? `${j.number}호` : '번호 없음'} ${CERTS[j.type].file} `, ...(j.done ? [el('button', { type: 'button', textContent: 'PDF 받기', onclick: () => save(j.bytes, j.name) }), ' ', el('button', { type: 'button', textContent: '인쇄용 PDF (레터지 없음)', onclick: () => save(j.paperBytes, paperName(j.name)) }), el('button', { type: 'button', textContent: '다시 발급', onclick: () => startAgain({ 처리ID: j.uid, 발급번호: j.number, 종류: j.type, 발급일: ymd(j.date) }, null, S.form) })] : ['(아직 끝나지 않음)'])))),
    el('div', { className: 'actions' },
      ...(done.length ? [el('button', { type: 'button', className: paper ? 'primary' : '', textContent: '레터지 종이에 인쇄하기', onclick: () => run('', () => printJobs(done)) }),
        el('button', { type: 'button', className: pdf ? 'primary' : '', textContent: '이메일 보내기', onclick: () => openMail({ to: S.form.methods.includes('이메일') ? S.form.email : '', church: printedChurch(S.form), purpose: S.form.purpose, files: done.map((j) => ({ name: j.name, bytes: j.bytes, uid: j.uid, number: j.number, type: j.type, full: j.full })) }) }),
        ...(S.form.methods.includes('우편') ? [el('button', { type: 'button', textContent: '우편 주소 라벨', onclick: () => openLabels([{ ...S.form.post, numbers: done.map((j) => j.number) }]) })] : []),
        el('button', { type: 'button', textContent: '게시판 댓글 문구 복사', onclick: () => run('', async () => { await navigator.clipboard.writeText(text); return '댓글 문구를 복사했습니다.'; }) })] : [])),
    ...(done.length ? [el('p', { className: 'hint', textContent: '인쇄할 때는 용지 A4, 배율 100%(기본값)로 두세요. 레터지 종이에 맞는 실제 크기로 나옵니다.' })] : []),
    ...(done.length === S.jobs.length ? [el('div', { className: 'actions finish' }, el('button', { type: 'button', id: 'finish', className: 'primary', textContent: '완료', onclick: finish }), el('span', { className: 'hint', textContent: '칸을 모두 비우고 신청함으로 갑니다.' }))] : []));
}
/** 쓰던 내용을 비웁니다. 끝나지 않은 발급이 있으면 비우지 않습니다. */
function clearAll() {
  if (S.jobs.some((j) => !j.done) && S.jobs.length) { notice('아직 끝나지 않은 발급이 있습니다. 「이어서 발급」을 먼저 눌러 주세요.', true); return false; }
  S.jobs = []; S.again = null; drawAgain(); S.form = blankForm(); S.types = new Set(['소속']); S.shown = '소속'; $('certNo').value = '';
  $('applyText').value = ''; $('applyWhen').textContent = ''; $('whoBox').hidden = true; clearFull(); drawResult(); drawTypes(); drawFields(); draw(); notice('');
  return true;
}
function reset() {
  if (clearAll() && S.ledger && G.signedIn()) run('', async () => { await refreshNo(); draw(); });
}
// ---- 다시 발급
const FORM_KEYS = ['church', 'churchPrint', 'noDenom', 'presbytery', 'name', 'sex', 'addr', 'role', 'churchAddr', 'rrn', 'ordTitle', 'ordDate', 'ordPresbytery', 'career', 'payYear', 'payAmount', 'fact', 'purpose', 'copies', 'methods', 'email', 'fax', 'post', 'source', 'applicant', 'churchZip', 'churchTel', 'homeZip'];
/** 고쳐서 다시 발급할 수 있게 적은 내용을 드라이브에 남깁니다. 주민등록번호는 앞 7자리까지만 들어갑니다. */
async function keepForm(j) {
  const f = { ...Object.fromEntries(FORM_KEYS.filter((k) => j.form[k] !== undefined).map((k) => [k, j.form[k]])), churchPrint: printedChurch(j.form), rrn: rrnHead(j.form.rrn) };
  await G.upload({ name: `${j.name.replace(/\.pdf$/, '')}.json`, blob: new Blob([hideRrn(JSON.stringify(f))], { type: 'application/json' }), parent: await G.ensureFolder('forms', '다시 발급용 내용', await G.rootFolder()), role: `form-${j.uid}` });
}
/** 고친 것만 남도록 잘못된 앞의 파일을 드라이브 휴지통으로 옮깁니다. 옮기지 못한 파일이 있으면 false */
async function dropOldFiles(r) {
  let ok = true;
  for (const k of ['cert', 'print', 'form']) try { const f = await G.findByRole(`${k}-${r.처리ID}`); if (f) await G.trash(f.id); } catch { ok = false; }
  return ok;
}
/** 같은 번호로 고칠 때는 처음 발급일, 아니면 오늘 */
const issueDate = (again) => { const m = again?.same && again.row.발급일?.match(/^(\d{4})-(\d\d)-(\d\d)$/); return m ? new Date(Number(m[1]), m[2] - 1, Number(m[3])) : today(); };
/** 앞에 발급한 내용. 남겨 둔 것이 없으면(이 기능이 생기기 전) 발급대장과 주소록에서 찾을 수 있는 것만 채웁니다. */
async function pastForm(r) {
  const file = await G.findByRole(`form-${r.처리ID}`);
  if (file) return { form: { ...JSON.parse(await (await G.download(file.id)).text()), printAuto: false }, whole: true };
  const note = (re) => r.비고.match(re)?.[1] || ''; const church = note(/주소록 이름: (.+)$/) || r.교회명; const print = note(/찍은 이름: ([^/]+?)(?: \/|$)/);
  const b = S.book.find((x) => Seals.churchKey(x.name) === Seals.churchKey(church) && Seals.presbyteryKey(x.presbytery) === Seals.presbyteryKey(r.노회));
  const p = b?.people.find((x) => x.name === r.성명);
  return { whole: false, form: { church, presbytery: r.노회, name: r.성명, rrn: rrnHead(r['주민등록번호(가림)']), role: note(/직위: ([^/]+?)(?: \/|$)/) || '담임목사', purpose: r.용도, copies: r.부수 || '1', methods: methodsOf(r), email: emailOf(r), fax: r.받는곳.match(/^팩스: (.*)$/m)?.[1] || '', source: r.신청글,
    ...(postOf(r) ? { post: postOf(r) } : {}), ...(print ? { churchPrint: print, printAuto: false } : {}), ...(b ? { churchAddr: b.addr, churchZip: b.zip, churchTel: b.tel || '' } : {}), ...(p?.addr ? { addr: p.addr } : {}) } };
}
/** 전체 번호가 든 PDF는 발급한 화면에만 있으므로 떠나기 전에 묻습니다. */
const leaveFull = () => !S.jobs.some((j) => j.full) || window.confirm('전체 번호가 든 PDF는 이 화면을 떠나면 다시 받을 수 없습니다. 인쇄하거나 보내셨으면 확인을 눌러 주세요.');
/** r: 앞의 발급대장 줄, same: 문제가 있어 같은 번호로 고치면 true, 새 번호로 하나 더 내면 false, form: 방금 발급한 화면에서 누르면 그 내용 그대로 */
function startAgain(r, same = null, form = null) {
  if (S.busy || !leaveFull()) return;
  if (!form && !locked() && (S.form.church || S.form.name) && !window.confirm('증명서 만들기에 쓰던 내용을 지우고 이 증명서를 불러올까요?')) return;
  if (!clearAll()) return;
  run('앞에 발급한 내용을 불러오는 중입니다.', async () => {
    r = S.rows.find((x) => x.처리ID === r.처리ID) || r; const past = form ? { form, whole: true } : await pastForm(r);
    // 발급한 뒤에 더하거나 뺀 받는 방법과 주소는 발급대장에만 있음
    if (r.받는방법) past.form = { ...past.form, methods: methodsOf(r), ...(emailOf(r) ? { email: emailOf(r) } : {}), ...(faxOf(r) ? { fax: faxOf(r) } : {}), ...(postOf(r) ? { post: postOf(r) } : {}) };
    S.form = { ...blankForm(), ...past.form }; S.types = new Set([r.종류]); S.shown = r.종류; S.again = { row: r, same };
    await refreshNo(); if (same) $('certNo').value = r.발급번호; drawAgain(); showTab('make'); drawTypes(); drawFields(); draw(); $('againBox').scrollIntoView({ block: 'center' });
    return `${r.발급번호}호의 내용을 불러왔습니다. ${same === null ? '원래 발급에 문제가 있었는지 고르고, ' : ''}${same === false ? '내용을 확인한' : '잘못된 곳을 고친'} 뒤 「승인하고 발급」을 눌러 주세요.${past.whole ? '' : '\n예전에 발급한 것이라 발급대장에 있는 내용만 채웠습니다. 빈칸과 주소를 확인해 주세요.'}`;
  });
}
function drawAgain() {
  const a = S.again; $('againBox').hidden = !a; if (!a) return;
  const pick = (same, text) => el('label', {}, el('input', { type: 'radio', name: 'again', value: same ? 'same' : 'new', checked: a.same === same, onchange: () => { a.same = same; $('certNo').value = same ? a.row.발급번호 : S.auto || ''; syncButtons(); draw(); } }), text);
  $('againTitle').textContent = `${a.row.발급번호}호를 다시 발급합니다. 원래 발급에 문제가 있었나요?`;
  $('againPick').replaceChildren(pick(true, `문제가 있어 고칩니다. 번호와 발급일은 그대로 (${a.row.발급번호}호, ${ymd(issueDate({ row: a.row, same: true }))})`), pick(false, `문제는 없습니다. 새 번호와 오늘 날짜로 (${S.auto || '다음 번호'}호)`));
}
/** 이미 발급한 것을 다시 낼 때, 원래 발급에 문제가 있었는지 먼저 묻습니다. 있었으면 같은 번호와 발급일로 고친 것만, 없었으면 새 번호와 날짜로 둘 다 남깁니다. fresh: 신청함에서 열었을 때 새 증명서를 만드는 일 */
function askAgain(rows, fresh = null, now = null) {
  const go = (f) => () => { $('doneDialog').close(); f(); }; const b = (t, f, c = '') => el('button', { type: 'button', textContent: t, className: c, onclick: f });
  $('doneHint').textContent = '왼쪽은 처음 발급한 증명서입니다.';
  const late = now?.changed && rows.every((r) => when(now.changed) >= r.승인일시); $('doneChanged').hidden = !late; $('doneChanged').open = false; // 발급한 뒤에 신청자가 글을 고친 경우
  if (late) { $('doneChangedAt').textContent = `발급한 뒤에 신청 글이 바뀌었습니다 (${when(now.changed).slice(5, 10).replace('-', '.')}). 눌러서 새 글을 확인해 주세요.`; $('doneChangedText').textContent = now.text; }
  // 한 신청으로 여러 장을 발급했으면 함께 보냅니다. 같은 종류가 둘이면 어느 것을 보낼지 알 수 없으므로 고르게 합니다.
  let all = rows.length > 1 && new Set(rows.map((r) => r.종류)).size === rows.length;
  const item = (r) => {
    const list = () => (all ? [...rows].sort((a, b) => a.발급번호.localeCompare(b.발급번호)) : [r]); const p = postOf(r) || guessPost(r); const fax = { v: faxOf(r) || '' };
    const fill = (at, k, t, name) => el('label', {}, t, el('input', { name, value: at[k], autocomplete: 'off', oninput: (e) => { at[k] = e.target.value; } }));
    const form = (hint, fields, text, missing, act) => { const warn = el('p', { className: 'warn', role: 'alert' }); return el('div', { className: 'same', hidden: true }, el('p', { className: 'hint', textContent: hint }), el('div', { className: 'grid' }, ...fields), warn, el('div', { className: 'actions' }, b(text, () => { const no = missing(); warn.textContent = no.length ? `빠진 칸이 있습니다: ${no.join(', ')}` : ''; if (!no.length) go(act)(); }, 'primary'))); };
    const post = form('받을 주소를 확인해 주세요. 인쇄용 PDF는 레터지 종이에 배율 100%로 인쇄하세요.', [['zip', '우편번호'], ['to', '받는 사람'], ['addr', '주소'], ['tel', '전화번호']].map(([k, t]) => fill(p, k, t, `post-${k}`)), '인쇄용 PDF와 주소 라벨 만들기',
      () => [['우편번호', p.zip], ['주소', p.addr], ['받는 사람', p.to]].filter(([, v]) => !v.trim()).map(([k]) => k), () => sendAs(list(), '우편', { post: p }));
    const faxForm = form('받을 번호를 확인해 주세요. 인쇄용 PDF를 레터지 종이에 인쇄해 팩스로 보내세요.', [fill(fax, 'v', '팩스번호', 'post-fax')], '팩스로 보낼 PDF 만들기', () => (fax.v.trim() ? [] : ['팩스번호']), () => sendAs(list(), '팩스', { fax: fax.v }));
    const open = (x) => () => { post.hidden = x !== post; faxForm.hidden = x !== faxForm; x.querySelector('input').focus(); };
    const did = (m) => (m === '게시판' ? '올림' : '보냄'); const way = (m, t, f) => b(`${t} ${sentAt(r, m) ? '다시 보내기' : '보내기'}`, f, 'primary'); const left = remaining(r);
    return el('div', { className: 'doneItem' }, el('strong', { textContent: `${r.발급번호}호 ${CERTS[r.종류]?.file || r.종류}` }), el('p', { textContent: [[r.교회명, r.성명].filter(Boolean).join(' '), `${r.발급일} 발급`, Number(r.부수) > 1 ? `${r.부수}부` : ''].filter(Boolean).join(' · ') }),
      el('ul', { className: 'ways' }, ...methodsOf(r).map((m) => el('li', {}, `${m}: ${left.includes(m) ? (sentAt(r, m) ? `다시 ${m === '게시판' ? '올릴' : '보낼'} 것` : `아직 안 ${did(m)}`) : sentAt(r, m) ? `${sentAt(r, m).slice(0, 10)} ${did(m)}` : '요청 취소함'} `, ...(left.includes(m) && methodsOf(r).length > 1 ? [b(`${m} 요청 취소`, go(() => changeRow(r, `${r.발급번호}호를 ${m}(으)로는 보내지 않는 것으로 적을까요? 증명서는 그대로입니다.`, dropChange(stamp(), m))))] : [])))),
      el('h3', { textContent: '이 증명서를 그대로 보내기' }), ...(rows.length > 1 ? [el('label', { className: 'check' }, el('input', { type: 'checkbox', name: 'together', checked: all, onchange: (e) => { all = e.target.checked; } }), `이 신청의 ${rows.length}장 모두 함께 보내기`)] : []),
      el('div', { className: 'actions' }, way('이메일', '이메일로', go(() => mailRow(list()))), way('우편', '우편으로', open(post)), way('게시판', '게시판으로', go(() => sendAs(list(), '게시판'))), way('팩스', '팩스로', open(faxForm))), post, faxForm,
      el('div', { className: 'actions' }, b('PDF 받기', go(() => certRow(r))), b('인쇄용 PDF (레터지 없음)', go(() => paperRow(r)))),
      el('p', { className: 'hint', textContent: `내용, 번호, 발급일이 처음과 같습니다.${fullIssued(r) ? '\n다만 처음에는 전체 주민등록번호로 발급했고, 드라이브에 둔 이 파일은 뒷자리가 가려져 있습니다. 전체 번호가 필요하면 「문제가 있어 고쳐서 발급」을 눌러 전체 번호로 다시 만들어 주세요.' : ''}` }),
      el('h3', { textContent: '다시 발급하기' }), el('div', { className: 'actions' }, b('문제가 있어 고쳐서 발급', go(() => startAgain(r, true))), b('문제는 없고 새로 발급', go(() => startAgain(r, false)))),
      el('p', { className: 'hint', textContent: '고쳐서 발급하면 번호와 발급일은 그대로이고 고친 것만 남습니다. 새로 발급하면 새 번호와 오늘 날짜가 들어가고 둘 다 보관합니다.' }));
  };
  const show = (r) => {
    $('donePick').replaceChildren(...(rows.length > 1 ? rows.map((x) => el('button', { type: 'button', textContent: `${x.발급번호} ${x.종류}`, ariaPressed: String(x === r), onclick: () => show(x) })) : []));
    $('doneList').replaceChildren(item(r)); viewOld(r);
  };
  show(rows[0]);
  $('doneNew').hidden = !fresh; $('doneNew').onclick = fresh && go(fresh); $('doneDialog').showModal();
}
/** 처음 발급한 파일을 드라이브에서 받아 그대로 보여 줍니다. 못 보여 줘도 다시 발급은 할 수 있습니다. */
let viewing = 0;
async function viewOld(r) {
  const me = ++viewing; const say = (t, c = 'hint') => $('doneView').replaceChildren(el('p', { className: c, textContent: t })); say('원래 증명서를 불러오는 중입니다.');
  try {
    const f = await G.findByRole(`cert-${r.처리ID}`); if (!f) throw new Error('드라이브에서 이 증명서 파일을 찾지 못했습니다.');
    const canvas = await drawPdf(new Uint8Array(await (await G.download(f.id)).arrayBuffer())); if (me === viewing) $('doneView').replaceChildren(canvas);
  } catch (e) { if (me === viewing) say(`원래 증명서를 보여 주지 못했습니다. ${e.message}`, 'warn'); }
}
/** 이 신청 글로 이미 발급한 증명서 */
const issuedFor = (source) => (source ? S.rows.filter((r) => Inbox.postKey(r.신청글) === Inbox.postKey(source) && ['발급', '일부 발송', '발송'].includes(r.상태)) : []);
const fromPost = (source, make) => {
  const rows = issuedFor(source); if (!rows.length) { make(); return; }
  askAgain(rows, () => { // 종류를 더 달라고 한 경우: 이미 발급한 종류는 빼고 남은 것만 골라 둡니다.
    make(); const rest = [...S.types].filter((t) => !rows.some((r) => r.종류 === t)); if (S.form.source !== hideRrn(source) || rest.length === S.types.size) return;
    if (!rest.length) { notice('신청 글에 적힌 종류는 이미 모두 발급했습니다. 증명서 종류에서 더 필요한 것을 누르고, 이미 발급한 것은 한 번 눌러 빼 주세요.', true); $('types').scrollIntoView({ block: 'center' }); return; }
    S.types = new Set(rest); [S.shown] = rest; drawTypes(); drawFields(); draw(); notice(`이미 발급한 ${rows.map((r) => CERTS[r.종류]?.file || r.종류).join(', ')}는 빼고 골랐습니다. 맞는지 확인해 주세요.`);
  }, inBoard(source));
};
/** 같은 분께 30일 안에 발급한 같은 종류의 증명서. 신청을 두 번 올렸을 때 알아차리게 합니다. */
const recentSame = (f, types) => { const from = new Date(today()); from.setDate(from.getDate() - 30); return S.rows.filter((r) => types.includes(r.종류) && ['발급', '일부 발송', '발송'].includes(r.상태) && r.발급일 >= ymd(from) && r.성명.trim() === f.name.trim() && Seals.churchKey(r.교회명) === Seals.churchKey(withoutDenom(printedChurch(f)))); };
/** 발급과 보내기를 마친 뒤: 칸을 비우고 신청함으로 갑니다. */
function finish() {
  if (S.busy) return;
  const told = S.jobs.map((j) => `${j.number}호`).join(', ');
  if (!leaveFull() || !clearAll()) return;
  showTab('inbox', false); window.scrollTo(0, 0);
  run('신청함을 새로 읽는 중입니다.', async () => { await refreshNo(); draw(); await loadInbox(); return `${told} 발급을 마쳤습니다.`; });
}

// ---------------------------------------------------------------- 이메일
let mail = null;
const permitOld = () => S.permit && when(S.permit.modifiedTime).slice(0, 4) < stamp().slice(0, 4);
const permitText = () => `${when(S.permit.modifiedTime).slice(0, 10).replaceAll('-', '.')}에 올린 파일${permitOld() ? '입니다. 해가 바뀌었으니 새 허가증인지 확인해 주세요.' : '입니다.'}`;
const listFiles = () => { $('mailFiles').textContent = [...mail.files.map((f) => f.name), ...($('mailPermit').checked ? ['법인설립허가증'] : [])].join(', '); };
/** 기부금영수증용 소속증명서이거나, 전에 허가증과 함께 보낸 것을 다시 보낼 때 */
const wantsPermit = (m) => (/기부/.test(m.purpose || '') && m.files.some((f) => f.type === '소속')) || m.files.some((f) => /법인설립허가증 함께/.test(S.rows.find((r) => r.처리ID === f.uid)?.발송기록 || ''));
function showPermit(on) {
  $('mailPermit').disabled = !S.permit; $('mailPermit').checked = Boolean(S.permit) && on; $('mailPermitAdd').hidden = Boolean(S.permit) && !permitOld();
  $('mailPermitNote').textContent = S.permit ? permitText() : '올려 둔 법인설립허가증이 없습니다. 아래에서 파일을 고르면 저장되고 이 메일에 바로 붙습니다.'; $('mailPermitNote').className = !S.permit || permitOld() ? 'warn' : 'hint';
}
/** 메일 창에서 바로 허가증 올리기 */
async function addPermit(file) {
  $('mailError').textContent = ''; $('mailSend').disabled = true; $('mailPermitNote').textContent = '허가증을 저장하는 중입니다.';
  try { await G.keepAlive(); await pickPermit(file); showPermit(true); } catch (e) { showPermit($('mailPermit').checked); $('mailError').textContent = `허가증을 저장하지 못했습니다. ${e.message}`; } finally { listFiles(); $('mailSend').disabled = false; $('mailPermitFile').value = ''; }
}
function openMail(m) {
  mail = m;
  // 기부금영수증용 소속증명서에는 미리 체크해 둡니다. 보내기 전에 끌 수 있습니다.
  showPermit(wantsPermit(m));
  if (!S.permit && G.signedIn()) G.findByRole('permit').then((f) => { if (f && !S.permit) { S.permit = f; drawState(); if (mail === m) { showPermit(wantsPermit(m)); listFiles(); } } }).catch(() => {}); // 다른 창에서 올린 경우
  const fill = (s) => s.replaceAll('{교회명}', withoutDenom(m.church)).replaceAll('{종류}', m.files.map((f) => CERTS[f.type].file).join(', ')).replaceAll('{번호}', m.files.map((f) => `${f.number}호`).join(', '));
  $('mailTo').value = (m.to || '').trim(); $('mailSubject').value = fill(S.settings.메일제목).trim(); $('mailBody').value = fill(S.settings.메일본문);
  listFiles(); $('mailWarn').hidden = !m.files.some((f) => f.full); $('mailError').textContent = '';
  $('mailSend').disabled = false; labelSend(); $('mailDialog').showModal();
}
const labelSend = () => { const to = $('mailTo').value.trim(); $('mailSend').textContent = validEmail(to) ? `${to} 로 보내기` : '보내기'; };
/** 보낼 때 드라이브에서 지금 올려 둔 것을 받습니다. */
async function permitFile() {
  try { const a = await readAsset(await G.download(S.permit.id)); return { ...a, name: `법인설립허가증.${{ 'application/pdf': 'pdf', 'image/png': 'png' }[a.mime] || 'jpg'}` }; } catch (e) { throw new Error(`법인설립허가증을 가져오지 못해 메일을 보내지 않았습니다. ${e.message}`); }
}
async function send() {
  const to = $('mailTo').value.trim();
  const m = mail; const permit = $('mailPermit').checked;
  $('mailError').textContent = '';
  if (!validEmail(to)) { $('mailError').textContent = '이메일 주소를 확인해 주세요. 한 번에 한 곳으로만 보냅니다.'; return; }
  $('mailSend').disabled = true;
  try {
    await (G.canMail() ? G.keepAlive() : G.allowMail());
    await sendMail({ to, subject: $('mailSubject').value, body: $('mailBody').value, files: permit ? [...m.files, await permitFile()] : m.files });
  } catch (e) {
    $('mailError').textContent = e.status === 0 ? '인터넷이 끊겨 보냈는지 알 수 없습니다. 지메일 보낸편지함을 먼저 확인해 주세요.' : e.message;
    $('mailSend').disabled = false; return;
  }
  $('mailDialog').close();
  await run('발송 기록을 남기는 중입니다.', async () => {
    try { for (const f of m.files) await S.ledger.update(f.uid, sentChange(stamp(), '이메일', permit ? `${to} (법인설립허가증 함께)` : to, `이메일: ${to}`)); } catch (e) { throw new Error(`메일은 보냈지만 발급대장에 적지 못했습니다. 다시 보내지 마세요. (${e.message})`); }
    if (!$('tab-ledger').hidden) await loadRows();
    return `${to} 로 보냈습니다.`;
  });
}

// ---------------------------------------------------------------- 우편 라벨
let labels = [];
function openLabels(list) {
  labels = list.map((p) => ({ ...p, on: true }));
  $('labelList').replaceChildren(...(labels.length ? labels.map((p) => {
    const c = el('input', { type: 'checkbox', checked: true, onchange: (e) => { p.on = e.target.checked; viewLabels(); } });
    const text = el('span'); const say = () => { text.textContent = `(${p.zip}) ${p.addr}\n${p.to} ${p.tel}\n${p.numbers.map((n) => `${n}호`).join(', ')}`; }; say();
    const edit = el('div', { className: 'grid labelEdit', hidden: labels.length > 1 }, ...[['zip', '우편번호'], ['to', '받는 사람'], ['addr', '주소'], ['tel', '전화번호']].map(([k, t]) => el('label', {}, t, el('input', { value: p[k], autocomplete: 'off', oninput: (e) => { p[k] = e.target.value.trim(); say(); viewLabels(); } }))));
    return el('div', { className: 'labelItem' }, el('div', { className: 'labelHead' }, el('label', { className: 'check' }, c, text), el('button', { type: 'button', textContent: '고치기', onclick: () => { edit.hidden = !edit.hidden; if (!edit.hidden) edit.querySelector('input').focus(); } })), edit);
  }) : [el('p', { className: 'hint', textContent: '아직 보내지 않은 우편이 없습니다.' })]));
  $('labelError').textContent = ''; $('labelStart').value = 1;
  for (const id of ['labelPrint', 'labelExcel', 'labelCopy']) $(id).disabled = !labels.length;
  $('labelDialog').showModal(); viewLabels();
}
function labelStart() {
  const kind = $('labelKind').value; const start = Number($('labelStart').value);
  if (!Number.isInteger(start) || start < 1 || start > perPage(kind)) throw new Error(`시작 칸은 1부터 ${perPage(kind)}까지 적어 주세요.`);
  return start;
}
/** 인쇄할 때와 같은 쪽을 줄여서 보여 줍니다. 빈 칸에는 번호를 적습니다. */
function viewLabels() {
  const view = $('labelView'); const kind = $('labelKind').value; const list = labels.filter((p) => p.on); $('labelError').textContent = '';
  if (!list.length) { view.replaceChildren(); return; }
  let start; try { start = labelStart(); } catch (e) { view.replaceChildren(); $('labelError').textContent = e.message; return; }
  const pages = labelPages(list, kind, start, $('labelTel').checked); const sheets = pages.map((page) => el('div', { className: 'sheet' }, page)); view.replaceChildren(...sheets);
  const scale = Math.min(1, (view.clientWidth - 20) / pages[0].offsetWidth);
  pages.forEach((page, n) => {
    for (let k = 0; k < perPage(kind); k += 1) { const at = n * perPage(kind) + k + 1; if (at < start || at >= start + list.length) { const c = el('div', { className: 'cell', textContent: k + 1 }); Object.assign(c.style, place(kind, k)); page.append(c); } }
    page.style.transform = `scale(${scale})`; Object.assign(sheets[n].style, { width: `${page.offsetWidth * scale}px`, height: `${page.offsetHeight * scale}px` });
  });
  const cut = [...view.querySelectorAll('.label')].filter((x) => x.scrollHeight > x.clientHeight + 1 || x.scrollWidth > x.clientWidth + 1); // 칸을 넘쳐 잘리는 라벨
  for (const x of cut) x.classList.add('cut');
  if (cut.length) $('labelError').textContent = `붉은 테두리의 라벨 ${cut.length}개는 글자가 칸을 넘칩니다. 칸이 큰 용지를 골라 주세요.`;
  const first = view.querySelector('.label'); view.scrollTop = Math.max(0, first.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop - 10);
}
/** 같은 곳으로 가는 증명서는 봉투 하나이므로 라벨도 하나로 묶습니다. */
function pendingLabels(rows) {
  const map = new Map();
  for (const r of rows) {
    const p = postOf(r);
    if (!p) continue;
    const key = JSON.stringify(p);
    if (!map.has(key)) map.set(key, { ...p, numbers: [] });
    map.get(key).numbers.push(r.발급번호);
  }
  return [...map.values()];
}
const withLabels = (fn) => async () => {
  const list = labels.filter((p) => p.on);
  $('labelError').textContent = list.length ? '' : '주소를 하나 이상 골라 주세요.';
  if (list.length) try { await fn(list); } catch (e) { $('labelError').textContent = e.message; }
};
$('labelKind').replaceChildren(...Object.keys(LABELS).map((k) => el('option', { value: k, textContent: k })));
$('labelKind').value = Object.keys(LABELS)[1];
$('labelKind').onchange = viewLabels; $('labelTel').onchange = viewLabels; $('labelStart').oninput = viewLabels;
$('labelPrint').onclick = withLabels((list) => {
  const pages = labelPages(list, $('labelKind').value, labelStart(), $('labelTel').checked);
  $('labelDialog').close(); printNodes(pages);
});
$('labelExcel').onclick = withLabels((list) => {
  save(addressSheet(list), `우체국주소_${ymd(today())}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const none = list.filter((p) => !p.tel).length; if (none) $('labelError').textContent = `엑셀을 받았습니다. 전화번호가 빈 곳이 ${none}건 있습니다. 위에서 적고 다시 받으셔도 됩니다.`;
});
$('labelCopy').onclick = withLabels(async (list) => { await navigator.clipboard.writeText(list.map((p) => [`(${p.zip}) ${p.addr}`, p.to, p.tel].filter(Boolean).join('\n')).join('\n\n')); $('labelDialog').close(); notice('주소를 복사했습니다.'); });

// ---------------------------------------------------------------- 발급대장 화면
const readRows = async () => { S.rows = S.ledger ? (await S.ledger.rows()).reverse() : []; S.form.rrnKey = ''; }; // 새 기록이 먼저
async function loadRows() {
  await readRows();
  drawRows();
}
function drawRows() {
  const q = $('ledgerQuery').value.trim();
  // 같은 번호로 고친 것은 고친 것만 보입니다. 앞의 줄은 구글 시트에만 남습니다.
  const list = S.rows.filter((r) => r.상태 !== REDONE || movedTo(r)).filter((r) => !q || [r.발급번호, r.교회명, r.성명, r.노회, r.종류].some((v) => v.includes(q))).slice(0, 200);
  $('ledgerEmpty').textContent = !S.ledger ? '로그인하고 발급대장을 만들면 여기에 나옵니다.' : list.length ? '' : '해당하는 발급 기록이 없습니다.';
  $('ledgerRows').replaceChildren(...list.map((r) => {
    const b = (t, f) => el('button', { type: 'button', textContent: t, onclick: f });
    const act = [];
    if (/^https:\/\/(drive|docs)\.google\.com\//.test(r.PDF)) act.push(el('a', { href: r.PDF, target: '_blank', rel: 'noopener noreferrer', textContent: 'PDF' }));
    if (['발급', '일부 발송', '발송'].includes(r.상태)) {
      if (onPaper(methodsOf(r))) act.push(b('인쇄용', () => paperRow(r)));
      if (postOf(r)) act.push(b('라벨', () => openLabels(pendingLabels([r]))));
      act.push(b('이메일', () => mailRow([r])));
      for (const m of remaining(r)) act.push(b(`${m} 완료`, () => changeRow(r, `${r.발급번호}호를 ${m}(으)로 보낸 것으로 적을까요?`, sentChange(stamp(), m))));
    }
    if (r.상태 === REDONE && onPaper(methodsOf(r))) act.push(b('인쇄용', () => paperRow(r)));
    if (['발급', '일부 발송', '발송'].includes(r.상태)) act.push(b('다시 발급·보내기', () => askAgain([r])));
    if (!['취소', REDONE].includes(r.상태)) act.push(b('취소', () => changeRow(r, `${r.발급번호}호를 취소할까요? 이 번호는 다시 쓰지 않습니다.`, { 상태: '취소' })));
    return el('tr', { className: r.상태 === '취소' ? 'void' : '' }, ...[r.발급번호, r.발급일, r.종류, r.교회명, r.성명, r.받는방법, r.상태 === REDONE ? '보관' : r.상태, r.발송기록].map((v, i) => (i === 6 && v && v !== '취소' ? el('td', {}, el('span', { className: `st ${['발송', '보관'].includes(v) ? 'ok' : ''}`, textContent: v }), ...(movedTo(r) ? [el('span', { className: 'moved', textContent: `새 번호 ${movedTo(r)}` })] : [])) : el('td', { textContent: v }))), el('td', {}, ...act));
  }));
}
/** 새 번호로 하나 더 발급한 앞의 증명서이면 그 새 번호 */
const movedTo = (r) => { const n = r.상태 !== '취소' ? r.비고.match(/(\d{4}-\d{4})호로 다시 발급/)?.[1] : ''; return n && n !== r.발급번호 ? n : ''; };
const changeRow = (r, ask, change) => window.confirm(ask) && run('발급대장을 고치는 중입니다.', async () => { await S.ledger.update(r.처리ID, change); await loadRows(); return '발급대장을 고쳤습니다.'; });
/** 레터지 그림이 없는 PDF. 게시판이나 이메일로만 발급해 따로 둔 것이 없으면 처음 파일에서 레터지만 뺍니다. */
async function paperFile(r) {
  const get = async (f) => new Uint8Array(await (await G.download(f.id)).arrayBuffer());
  const f = await G.findByRole(`print-${r.처리ID}`); if (f) return { name: f.name, bytes: await get(f) };
  const c = await G.findByRole(`cert-${r.처리ID}`); if (!c) throw new Error('드라이브에서 이 증명서 파일을 찾지 못했습니다.');
  return { name: paperName(c.name), bytes: await withoutLetterhead(await get(c)) };
}
const fullIssued = (r) => r.비고.includes('전체 번호'); const faxOf = (r) => r.받는곳.match(/^팩스: (.*)$/m)?.[1];
const maskedNote = (r) => (fullIssued(r) ? ' 드라이브에 둔 파일이라 주민등록번호가 가려져 있습니다.' : '');
const paperRow = (r) => run('인쇄용 PDF를 가져오는 중입니다.', async () => {
  const f = await paperFile(r); save(f.bytes, f.name);
  return `레터지 그림이 없는 인쇄용 PDF입니다. 배율 100%로 인쇄하세요.${maskedNote(r)}`;
});
/** 우편 주소를 적어 둔 것이 없을 때 주소록의 교회 주소 */
function guessPost(r) {
  const church = r.비고.match(/주소록 이름: (.+)$/)?.[1] || r.교회명;
  const b = S.book.find((x) => Seals.churchKey(x.name) === Seals.churchKey(church) && Seals.presbyteryKey(x.presbytery) === Seals.presbyteryKey(r.노회)); const at = splitZip(b?.addr || '');
  return { zip: at.zip || b?.zip || '', addr: at.addr, to: [r.교회명, r.성명].filter(Boolean).join(' '), tel: b?.tel || '' };
}
const certFile = async (r) => {
  const f = await G.findByRole(`cert-${r.처리ID}`); if (!f) throw new Error('드라이브에서 이 증명서 파일을 찾지 못했습니다.');
  return { name: f.name, bytes: new Uint8Array(await (await G.download(f.id)).arrayBuffer()) };
};
/** 이미 발급한 것을 우편, 팩스, 게시판으로도 보냄: 알맞은 PDF를 받고, 대장에 그 방법과 받는 곳을 더하고, 우편이면 라벨 창을 엽니다. */
const sendAs = (list, method, { post = blankPost(), fax = '' } = {}) => run(`${method}(으)로 보낼 것을 준비하는 중입니다.`, async () => {
  const files = []; for (const r of list) files.push(await (PAPER.includes(method) ? paperFile : certFile)(r));
  const line = destText({ methods: [method], post, fax }); for (const r of list) await S.ledger.update(r.처리ID, askChange(stamp(), method, line));
  await loadRows();
  if (files.length > 1 && PAPER.includes(method)) save(await joinPdf(files.map((f) => f.bytes)), files[0].name.replace(/\.pdf$/, ` 외 ${files.length - 1}건.pdf`)); else for (const f of files) save(f.bytes, f.name);
  if (method === '우편') openLabels([{ ...post, numbers: list.map((r) => r.발급번호) }]);
  return `${{ 우편: '인쇄용 PDF를 받았습니다. 레터지 종이에 배율 100%로 인쇄하세요.', 팩스: '인쇄용 PDF를 받았습니다. 레터지 종이에 인쇄해 팩스로 보내세요.', 게시판: '레터지가 들어간 PDF를 받았습니다. 게시판에 올려 주세요.' }[method]} 보내신 뒤에는 발급대장에서 「${method} 완료」를 눌러 주세요.${list.map(maskedNote).find(Boolean) || ''}`;
});
const certRow = (r) => run('PDF를 가져오는 중입니다.', async () => {
  const f = await certFile(r); save(f.bytes, f.name);
  return `${r.발급번호}호를 처음 발급한 그대로 받았습니다.${maskedNote(r)}`;
});
const mailRow = (list) => run('PDF를 가져오는 중입니다.', async () => {
  const files = []; for (const r of list) files.push({ ...(await certFile(r)), uid: r.처리ID, number: r.발급번호, type: r.종류 });
  const [r] = list; openMail({ to: list.map(emailOf).find(Boolean) || '', church: r.교회명 || r.성명, purpose: list.map((x) => x.용도).join(' '), files });
  return (list.map(maskedNote).find(Boolean) || '').trim();
});

// ---------------------------------------------------------------- 신청함
S.picked = new Set(); S.reader = null; S.reading = null;
const READ_MOST = 10; // 한 번에 읽는 게시판 글 수. js/collect.js 의 MOST 와 같게 둡니다.
async function loadInbox() {
  if (!G.signedIn()) { drawInbox(); return; }
  await loadRows(); await Inbox.loadManual(); await Inbox.syncBoard();
  drawInbox();
}
const when = (v) => (/^\d{4}-\d\d-\d\dT/.test(v) && !Number.isNaN(Date.parse(v)) ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' }).format(new Date(v)) : v);
const dots = (v) => when(v).replace(/^(\d{4})-(\d\d)-(\d\d)/, '$1.$2.$3');
/** 증명서 만들기에 보여 줄 신청한 때 */
const whenText = (x) => (x?.when ? `${x.manual ? '신청함에 넣은 때' : '게시판에 신청한 때'}: ${dots(x.when)}` : '');
function drawInbox() {
  const bin = $('inboxTrash').checked; const gone = Inbox.goneCount();
  $('inboxTrashText').textContent = `휴지통 보기${Inbox.trashList().length ? ` (${Inbox.trashList().length})` : ''}`;
  $('inboxForget').hidden = !bin || !gone; $('inboxForget').textContent = `완전히 지운 글 ${gone}건 다시 불러올 수 있게 하기`;
  $('inboxOrder').value = Inbox.currentOrder();
  const all = Inbox.inOrder(bin ? Inbox.trashList() : [...Inbox.manualList(), ...Inbox.boardList()], (x) => dots(x.when).match(/^\d{4}\..*/)?.[0] || '').map((x) => ({ ...x, a: parseApplication(x.text), done: S.rows.filter((r) => Inbox.postKey(r.신청글) === Inbox.postKey(x.source) && !['취소', REDONE, '작성중'].includes(r.상태)).map((r) => r.발급번호) }));
  const past = pastRecords(); for (const x of all) if (x.text && !x.manual) { const w = inferWho(x.a, { title: x.title, writer: x.writer, book: S.book, records: past }); if (w) { x.church = x.a.church ? '' : w.found?.church || w.church; x.name = x.a.name ? '' : w.found?.name || ''; } }
  const list = all.filter((x) => !$('inboxNew').checked || !x.done.length);
  S.shownInbox = list.map((x) => x.source); S.picked = new Set(S.shownInbox.filter((k) => S.picked.has(k))); // 보이지 않는 것은 지워지지 않게
  $('inboxHint').textContent = bin ? `지운 신청 ${all.length}건 가운데 ${list.length}건을 보여 줍니다.\n되돌리면 신청함으로 돌아갑니다. 완전히 지우면 되돌릴 수 없습니다.` : ['kosin.org의 증명서신청 목록에서 북마크를 누르면 제목이 들어옵니다. 읽을 글을 체크해 읽어 오세요. 한 번에 10건까지 하나씩 천천히 읽습니다. 신청자가 글을 고쳤으면 「다시 읽기」를 누르세요. 앞의 내용은 새 내용으로 바뀝니다.',
    all.length ? `신청 ${all.length}건 가운데 ${list.length}건을 보여 줍니다.` : '아직 불러온 신청이 없습니다.'].join('\n');
  const b = (t, f) => el('button', { type: 'button', textContent: t, onclick: f });
  $('inboxRows').replaceChildren(...list.map((x) => el('tr', {},
    ...[dots(x.when) + (x.manual ? ' 넣음' : ''), x.by ? `${x.kind} (${x.by})` : x.no ? `${x.kind} ${x.no}번` : x.kind, x.title || '', x.a.asker || x.a.to || x.writer || '', x.a.church || x.church || '', x.a.name || x.name || '', x.a.types.join(', '), x.a.methods.join(', '),
      bin ? `${when(x.trashed).slice(5).replace('-', '.')} 지움` : !x.text ? `읽기 전${x.replied ? ' (댓글 있음)' : ''}` : `${x.done.length ? '발급 완료' : '새 신청'}${x.changed ? ` (${when(x.changed).slice(5, 10).replace('-', '.')} 내용 바뀜)` : ''}`].map((v, i) => {
      const td = i === 8 ? el('td', {}, el('span', { className: `st ${bin || x.done.length ? 'ok' : x.text ? '' : 'wait'}`, textContent: v })) : el('td', { textContent: v }); td.dataset.name = ['신청한 때', '어디서', '제목', '신청인', '교회', '성명', '증명서', '받는 방법', '상태'][i];
      if (i === 3 && !x.a.asker && !x.a.to && x.writer) td.append(el('span', { className: 'maybe', textContent: '작성자', title: '글에 신청인이 없어 게시판 작성자를 보입니다. 별명일 수 있습니다.' }));
      if ((i === 4 && x.church) || (i === 5 && x.name)) td.append(el('span', { className: 'maybe', textContent: '추정', title: '글에 없어 신청인, 대표자, 작성자, 제목으로 찾은 것입니다.' }));
      if (i === 8 && x.done.length) { td.title = `${x.done.join(', ')}호`; td.className = 'done'; }
      if (i === 0) { const c = el('input', { type: 'checkbox', checked: S.picked.has(x.source), onchange: () => { if (c.checked) S.picked.add(x.source); else S.picked.delete(x.source); syncPicked(); } }); c.setAttribute('aria-label', `${x.a.church || ''} ${x.a.name || ''} 신청 고르기`); td.prepend(c); }
      return td;
    }),
    bin ? el('td', {}, b('되돌리기', () => restoreInbox([x.source])), b('완전히 지우기', () => purgeInbox([x.source], [x.a.church, x.a.name].filter(Boolean).join(' ')))) : el('td', {}, x.text ? b('이 신청으로 만들기', () => fromPost(x.source, () => fillFrom(x.text, x.source, whenText(x), x.manual ? {} : { title: x.title, writer: x.writer }))) : b('글 읽어 오기', () => readPosts([x.source])), ...(x.text && !x.manual ? [b('다시 읽기', () => readPosts([x.source]))] : []), ...(x.manual ? [b('고치기', () => openManual(x))] : []), b('지우기', () => removeInbox([x.source], [x.a.church, x.a.name].filter(Boolean).join(' ')))))));
  syncPicked();
}
/** 읽어 올 글. 고른 것 가운데 안 읽은 글이 있으면 그것만, 모두 읽은 글이면 다시 읽어 바뀐 내용을 받습니다. */
const pickedPosts = () => { const spot = new Map((S.shownInbox || []).map((k, i) => [k, i])); const list = Inbox.boardList().filter((x) => S.picked.has(x.source)).sort((a, b) => (spot.get(a.source) ?? 1e9) - (spot.get(b.source) ?? 1e9)); // 보이는 순서대로
  const fresh = list.filter((x) => !x.text); return (fresh.length ? fresh : list).map((x) => x.source); };
function syncPicked() {
  const n = S.picked.size; const total = S.shownInbox.length; const unread = pickedPosts().length;
  $('inboxRead').disabled = !unread || Boolean(S.reading); $('inboxRead').textContent = S.reading ? `읽는 중입니다 (${S.reading.n}/${S.reading.all})` : unread ? `고른 글 ${Math.min(unread, READ_MOST)}건 ${inBoard(pickedPosts()[0]).text ? '다시 읽기' : '읽어 오기'}` : '고른 글 읽어 오기';
  if (S.reading) { // 읽는 동안은 안내 창이 다른 작업을 막음
    const { n, all } = S.reading; $('readCount').textContent = `${all}건 가운데 ${n}건을 읽었습니다.`; $('readBar').max = all; $('readBar').value = n;
    if (!$('readDialog').open) $('readDialog').showModal();
  } else $('readDialog').close();
  const bin = $('inboxTrash').checked; $('inboxRead').hidden = bin; $('inboxRestore').hidden = !bin; $('inboxRestore').disabled = !n; $('inboxRestore').textContent = n ? `고른 신청 ${n}건 되돌리기` : '고른 신청 되돌리기';
  $('inboxDelete').disabled = !n; $('inboxDelete').textContent = `고른 신청 ${n ? `${n}건 ` : ''}${bin ? '완전히 지우기' : '지우기'}`;
  $('inboxPick').checked = Boolean(n) && n === total; $('inboxPick').indeterminate = n > 0 && n < total; $('inboxPick').disabled = !total;
}
function removeInbox(sources, who = '') {
  if (G.timeLeft() === null) { notice('먼저 구글 로그인을 해 주세요. 지운 것을 드라이브에 적어 두어야 다시 들어오지 않습니다.', true); return; }
  if (sources.length) run('휴지통으로 옮기는 중입니다.', async () => { try { await Inbox.remove(sources); } finally { drawInbox(); } return `${who ? `${who} 신청을` : `신청 ${sources.length}건을`} 휴지통으로 옮겼습니다. 「휴지통 보기」에서 되돌릴 수 있습니다.`; });
}
const restoreInbox = (sources) => sources.length && run('되돌리는 중입니다.', async () => { try { await Inbox.restore(sources); } finally { drawInbox(); } return `신청 ${sources.length}건을 신청함으로 되돌렸습니다.`; });
function purgeInbox(sources, who = '') {
  if (!sources.length || !window.confirm(`${who ? `${who} 신청을` : `고른 신청 ${sources.length}건을`} 완전히 지울까요?\n\n되돌릴 수 없습니다. 홈페이지의 글과 발급대장은 그대로 남습니다.`)) return;
  run('지우는 중입니다.', async () => { try { await Inbox.purge(sources); } finally { drawInbox(); } return `신청 ${sources.length}건을 완전히 지웠습니다.`; });
}
// ---- 전화, 카톡, 메모로 받은 신청 직접 넣기. [칸, 이름, 저장할 때 쓰는 이름(신청 글을 읽는 것과 같은 이름)]
const MANUAL = [['church', '교회', '교회명'], ['presbytery', '노회', '노회명'], ['name', '성명 (증명서에 들어갈 분)', '대표자성명'], ['role', '직위', '직위'], ['rrn', '생년월일 6자리 (뒷자리 첫 숫자까지 적어도 됩니다)', '주민등록번호'], ['purpose', '용도', '용도'],
  ['copies', '부수', '부수'], ['to', '신청인 (다른 분이면)', '신청인'], ['tel', '연락처', '연락처'], ['email', '이메일', '이메일'], ['fax', '팩스', '팩스번호'], ['zip', '우편번호', '우편번호'], ['postAddr', '우편 주소', '우편주소'], ['memo', '메모', '메모']];
const lineOf = (text, label) => text.split('\n').find((l) => l.startsWith(`${label} : `))?.slice(label.length + 3) || '';
function drawManual(a) {
  const checks = (title, name, list, on) => el('fieldset', { className: 'wide' }, el('legend', { textContent: title }), el('div', { className: 'chips' }, ...list.map((v) => el('label', { className: 'check' }, el('input', { type: 'checkbox', name, value: v, checked: on.includes(v) }), v))));
  const field = ([k, t]) => {
    const input = el('input', { name: `m-${k}`, value: a[k] || '', autocomplete: 'off' }); const why = a.why?.[k];
    if (!why) return el('label', { className: /Addr|memo/.test(k) ? 'wide' : '' }, t, input);
    const note = el('span', { className: 'guess', textContent: why }); const label = el('label', { className: 'guessed' }, t, input, note);
    input.oninput = () => { label.className = ''; note.remove(); }; // 직접 고치면 짐작 표시를 지움
    return label;
  };
  $('manualFields').replaceChildren(checks('증명서', 'm-types', TYPES, a.types || []), ...MANUAL.slice(0, 7).map(field), checks('받는 방법', 'm-methods', METHODS, a.methods || []), ...MANUAL.slice(7).map(field));
}
/** 카톡이나 메모 글을 읽어 칸을 채웁니다. 글에 없는 것은 주소록과 전에 발급한 기록에서 찾습니다. */
function readManual() {
  const raw = $('manualRaw').value; $('manualError').textContent = '';
  if (!raw.trim()) { $('manualError').textContent = '카톡이나 메모 글을 먼저 붙여 넣어 주세요.'; return; }
  const a = guess(raw, { book: S.book, records: pastRecords() }); drawManual(a);
  const miss = [['church', '교회'], ['name', '성명'], ['rrn', '생년월일']].filter(([k]) => !a[k]).map(([, t]) => t);
  if (!a.types.length) miss.unshift('증명서 종류'); if (!a.methods.length) miss.push('받는 방법');
  $('manualError').textContent = [miss.length ? `글에서 찾지 못한 것: ${miss.join(', ')}. 아는 대로 적어 주세요.` : '', !a.rrn && Vault.exists() && !Vault.isOpen() ? '생년월일은 보관함을 열면 예전 대장에서도 찾습니다.' : ''].filter(Boolean).join(' ');
}
function openManual(x) {
  if (G.timeLeft() === null) { notice('먼저 구글 로그인을 해 주세요. 직접 넣은 신청은 구글 드라이브에 저장됩니다.', true); return; }
  S.manual = x || null;
  $('manualTitle').textContent = x ? '신청 고치기' : '신청 직접 넣기'; $('manualSave').textContent = x ? '저장' : '신청함에 넣기';
  $('manualHow').value = x?.kind || '전화'; $('manualBy').value = x?.by || ''; $('manualRaw').value = ''; $('manualError').textContent = '';
  const a = x ? parseApplication(x.text) : { copies: '1' };
  drawManual(x ? { ...Object.fromEntries(MANUAL.map(([k, , label]) => [k, lineOf(x.text, label)])), types: a.types, methods: lineOf(x.text, '수신방법') ? a.methods : [] } : a);
  $('manualDialog').showModal();
}
async function saveManual() {
  const val = (k) => hideRrn(document.querySelector(`[name=m-${k}]`).value).replace(/\s+/g, ' ').trim();
  const on = (k) => [...document.querySelectorAll(`[name=m-${k}]:checked`)].map((e) => e.value);
  $('manualError').textContent = '';
  if (!val('church') && !val('name')) { $('manualError').textContent = '교회나 성명을 적어 주세요.'; return; }
  const row = ([k, , label]) => (val(k) ? `${label} : ${val(k)}` : '');
  const text = [on('types').length ? `신청증명서 : ${on('types').join(', ')}` : '', on('methods').length ? `수신방법 : ${on('methods').join(', ')}` : '', ...MANUAL.map(row)].filter(Boolean).join('\n');
  const old = S.manual;
  $('manualSave').disabled = true;
  try {
    await G.keepAlive(); await Inbox.saveManual({ manual: true, kind: $('manualHow').value, by: $('manualBy').value.trim(), when: old?.when || new Date().toISOString(), source: old?.source || `직접:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, text });
    $('manualDialog').close(); drawInbox(); notice(old ? '신청을 고쳤습니다.' : '신청함에 넣었습니다.');
  } catch (e) { $('manualError').textContent = `저장하지 못했습니다. ${e.message}`; } finally { $('manualSave').disabled = false; }
}
/** 게시판 목록에서는 제목만 옵니다. 홈페이지가 막지 않도록 내용은 고른 글만 읽습니다. */
const saveBoard = async () => { if (G.signedIn()) try { await Inbox.syncBoard(); } catch (e) { notice(`드라이브에 저장하지 못했습니다. 「화면 새로 고침」을 눌러 주세요. ${e.message}`, true); } drawInbox(); };
async function receiveList(items, { old, open, tell }) {
  clearInterval(S.reading?.clock); S.reader = { open, tell, urls: new Map(items.map((x) => [Inbox.postKey(x.source), x.source])) }; S.reading = null; $('inboxTrash').checked = false; showTab('inbox');
  await borrowed; if (G.signedIn()) await Inbox.syncBoard().catch(() => {}); // 드라이브의 신청함을 먼저 읽어야 이미 있거나 지운 글을 압니다
  const have = new Set(Inbox.boardList().map((x) => Inbox.postKey(x.source))); Inbox.addBoard(items);
  const now = Inbox.boardList().filter((x) => S.reader.urls.has(Inbox.postKey(x.source))); const fresh = now.filter((x) => !have.has(Inbox.postKey(x.source))).length;
  const say = () => (old ? notice('예전 북마크는 글을 한꺼번에 많이 읽어 홈페이지가 막을 수 있습니다. 예전 북마크를 지우고, 설정에서 새 북마크를 끌어다 놓아 주세요.', true)
    : notice([`게시판 목록에서 제목 ${now.length}건을 가져왔습니다.`, fresh ? `새 글은 ${fresh}건입니다.` : '새로 올라온 글은 없습니다.', now.some((x) => !x.text) ? '읽을 글을 체크하고 「고른 글 읽어 오기」를 눌러 주세요. 게시판 창은 닫지 말아 주세요.' : '', now.length && now.every((x) => !x.no) ? '게시판 번호는 목록에서 찾지 못했습니다.' : ''].filter(Boolean).join(' ')));
  if (shut()) { S.held = say; if (!S.busy) notice(`게시판 목록에서 제목 ${now.length}건을 가져왔습니다. 로그인하면 신청함에 보입니다.`); } else say();
  await saveBoard();
}
const TICK = 1000;
/** 읽는 동안 게시판 창이 살아 있는지 1초마다 묻습니다. 대답이 없으면 기다리지 않고 멈춘 것을 알립니다. */
function watchRead() {
  const job = S.reading; if (!job) return;
  const open = S.reader.open(); job.quiet += 1;
  if (open && job.quiet <= job.limit) { S.reader.tell('kosin-tick'); return; }
  S.reader.gone = true;
  stopRead(`게시판 창이 ${open ? '대답하지 않아' : '닫혀서'} 읽기가 멈췄습니다.`, '게시판 목록을 다시 열고 북마크를 누른 다음 「고른 글 읽어 오기」를 눌러 주세요.');
}
/** 읽기를 그만둡니다. 읽은 글은 그대로 두고, 못 읽은 글은 체크해 둡니다. */
function stopRead(why, next, error = true) {
  const job = S.reading; if (!job) return;
  clearInterval(job.clock); S.reading = null; if (S.reader.open()) S.reader.tell('kosin-stop');
  for (const u of job.urls) { const x = inBoard(u); if (x && !x.text) S.picked.add(x.source); }
  drawInbox(); saveBoard();
  notice(`${why} ${job.all}건 가운데 ${job.n}건을 읽었습니다.${job.n < job.all ? ` ${next}` : ''}`, error);
}
function readPosts(sources) {
  const can = S.reader && !S.reader.gone && S.reader.open(); const urls = sources.map((u) => S.reader?.urls.get(Inbox.postKey(u))).filter(Boolean).slice(0, READ_MOST);
  if (S.reading) { notice('앞서 고른 글을 아직 읽는 중입니다. 멈춘 것 같으면 「읽기 취소」를 누르고 다시 읽어 주세요.', true); return; }
  if (!can || !urls.length) { notice('이 글이 보이는 게시판 목록을 열고 북마크를 다시 눌러 주세요. 그다음에 읽을 수 있습니다.', true); return; }
  const id = Date.now(); S.reading = { id, n: 0, all: urls.length, skipped: sources.length - urls.length, urls, quiet: 0, limit: 30, clock: setInterval(watchRead, TICK) };
  S.reader.tell('kosin-read', { urls, id }); drawInbox();
  notice(`글 ${urls.length}건을 하나씩 천천히 읽는 중입니다. 게시판 창을 닫지 말아 주세요.`);
}
/** 전에 읽은 내용과 다르면 언제 바뀐 것을 알았는지 적습니다. */
const inBoard = (url) => Inbox.boardList().find((y) => Inbox.postKey(y.source) === Inbox.postKey(url));
const markChanged = (x) => { const was = inBoard(x.source)?.text; return was && was !== x.text ? { ...x, changed: new Date().toISOString() } : x; };
function receivePosts(items, { left, stopped, id }) {
  const got = items.filter((x) => x.text).map(markChanged);
  if (id && S.reading?.id !== id) { if (got.length) { Inbox.addBoard(got); saveBoard(); } return; } // 취소한 뒤에 늦게 온 글
  const job = S.reading || { n: 0, all: items.length + left, skipped: 0 };
  job.n += got.length; job.dayOnly = (job.dayOnly || 0) + got.filter((x) => !/\d:\d\d/.test(x.when)).length; job.changed = (job.changed || 0) + got.filter((x) => x.changed).length; Inbox.addBoard(got); for (const k of [...S.picked]) if (got.some((x) => Inbox.postKey(x.source) === Inbox.postKey(k))) S.picked.delete(k);
  job.quiet = 0; if (stopped || !left) { clearInterval(job.clock); S.reading = null; }
  if (stopped) notice(`홈페이지가 답하지 않아(${stopped}) 바로 멈췄습니다. ${job.n}건은 읽었습니다. 잇달아 누르지 말고 한참 뒤에 다시 해 주세요.`, true);
  else if (left) notice(`글을 천천히 읽는 중입니다. ${job.all}건 가운데 ${job.all - left}건을 마쳤습니다.`);
  else notice([`글 ${job.n}건을 읽었습니다.`, job.changed ? `${job.changed}건은 신청 내용이 바뀌어 새 내용으로 고쳤습니다.` : '', job.n < job.all ? `${job.all - job.n}건은 내용을 찾지 못했습니다.` : '', job.skipped ? `한 번에 ${READ_MOST}건까지, 지금 연 목록의 글만 읽습니다. 나머지는 잠시 뒤에 해 주세요.` : '', job.dayOnly ? `${job.dayOnly}건은 글에서 신청한 시각을 찾지 못했습니다.` : ''].filter(Boolean).join(' '), job.n < job.all);
  drawInbox(); saveBoard(); // 도중에 창을 닫아도 남도록 읽을 때마다 저장
}
/** 글 하나를 연 화면에서 누른 경우. 신청함에 있는 글이면 지금 내용으로 바꿔 둡니다. 일부만 골라 온 것이면 두지 않습니다. */
function receiveOne(raw, url, at, post = {}) {
  if (shut()) { S.held = () => receiveOne(raw, url, at, post); if (!S.busy) notice('신청 글을 받았습니다. 로그인하면 칸에 채웁니다.'); return; }
  const x = inBoard(url); const text = hideRrn(raw);
  if (x && x.text !== text && (!x.text || parseApplication(text).count >= parseApplication(x.text).count)) { Inbox.addBoard([markChanged({ ...x, text })]); if (G.signedIn()) Inbox.syncBoard().catch(() => {}); }
  if (x && at && x.when !== at) { Inbox.addBoard([{ ...inBoard(url), when: at }]); if (G.signedIn()) Inbox.syncBoard().catch(() => {}); }
  fromPost(/\d/.test(url) ? url : '', () => fillFrom(raw, url, whenText({ when: at || x?.when }), { title: post.title || x?.title || '', writer: post.writer || x?.writer || '' }));
}

// ---------------------------------------------------------------- 설정
const ASSETS = { letterhead: ['Letterhead', '레터지'], seal: ['Seal', '총회장 직인'] };
async function pickAsset(role, file) {
  const a = await readAsset(file);
  if (role === 'seal') { const cut = await readScan(a); if (cut) { await openTurn({ ...presidentTurn, raw: cut, several: cut.several }); return ''; } }
  if (G.signedIn()) await G.saveAsset(role, `${ASSETS[role][1]}(웹)`, new Blob([a.bytes], { type: a.mime }));
  if (role === 'seal') { S.sealRaw = null; if (G.signedIn()) await G.saveAsset('sealRaw', '총회장 직인 원본(웹)', new Blob([a.bytes], { type: a.mime })); } // 새 직인이면 돌리기 전 그림도 새것으로
  S.images[role] = a; drawState(); draw();
  return G.signedIn() ? '드라이브에 저장했습니다.' : '이 창을 닫을 때까지만 씁니다. 로그인하고 넣으면 저장됩니다.';
}
/** 직인 바로 세우기. 늘 처음 넣은 그림에서 돌리므로 여러 번 고쳐도 흐려지지 않습니다. */
let turning = null;
const drawTurn = () => { const d = Number($('turnDeg').value); $('turnImage').style.transform = `rotate(${d}deg)`; $('turnText').textContent = d ? `${d > 0 ? '오른쪽' : '왼쪽'}으로 ${Math.abs(d).toFixed(1)}도` : '돌리지 않음'; };
const setTurn = (d) => { $('turnDeg').value = d; drawTurn(); };
/** raw: 돌리기 전 그림, save(바로잡은 그림, 돌리기 전 그림): 저장하고 알릴 말을 돌려줌 */
async function openTurn({ title, raw, save: keep, several }) {
  const blob = new Blob([raw.bytes], { type: raw.mime }); turning = { raw, keep, bitmap: await createImageBitmap(blob) };
  const url = URL.createObjectURL(blob); $('turnImage').onload = () => URL.revokeObjectURL(url); $('turnImage').src = url;
  const deg = measureTilt(turning.bitmap); const mm = raw.mm && sealSize(raw.mm, deg); $('turnSize').hidden = !mm;
  $('turnSize').textContent = mm ? `직인의 실제 크기는 가로 ${mm.w.toFixed(1)}mm, 세로 ${mm.h.toFixed(1)}mm쯤입니다. 증명서에 이 크기로 찍힙니다.` : '';
  $('turnTitle').textContent = title; $('turnError').textContent = several ? '쪽에 도장이 여러 개 있어 가장 큰 것을 골랐습니다. 맞는 직인인지 확인해 주세요.' : '';
  setTurn(deg); $('turnDialog').showModal();
}
const presidentTurn = { title: '총회장 직인 바로잡기', save: async (a, raw) => {
  const blob = (x) => new Blob([x.bytes], { type: x.mime });
  if (G.signedIn()) { await G.saveAsset('sealRaw', '총회장 직인 원본(웹)', blob(raw)); await G.saveAsset('seal', '총회장 직인(웹)', blob(a)); }
  S.sealRaw = raw; S.images.seal = a; drawState(); draw();
  return G.signedIn() ? '바로잡은 직인을 저장했습니다. 앞으로 만드는 증명서에 쓰입니다.' : '이 창을 닫을 때까지만 씁니다. 로그인하고 저장하면 계속 쓰입니다.';
} };
const turnPresident = () => run('직인 그림을 가져오는 중입니다.', async () => {
  if (!S.sealRaw && G.signedIn()) { const f = await G.findByRole('sealRaw'); if (f) S.sealRaw = await readAsset(await G.download(f.id)); }
  await openTurn({ ...presidentTurn, raw: S.sealRaw || S.images.seal });
});
async function saveTurn() {
  const { raw, bitmap, keep } = turning; const d = Number($('turnDeg').value); $('turnSave').disabled = true;
  try { const text = await keep(d ? await rotate(bitmap, d, raw.mm) : raw, raw); $('turnDialog').close(); notice(text); } catch (e) { $('turnError').textContent = `저장하지 못했습니다. ${e.message}`; } finally { $('turnSave').disabled = false; }
}
async function pickPermit(file) {
  if (!G.signedIn()) throw new Error('먼저 구글 로그인을 해 주세요. 법인설립허가증은 드라이브에 저장해 둡니다.');
  const a = await readAsset(file); if (a.bytes.length > 5e6) throw new Error('파일이 5MB보다 큽니다. 해상도를 낮춰 다시 스캔해 주세요.');
  const f = await G.saveAsset('permit', '법인설립허가증(웹)', new Blob([a.bytes], { type: a.mime })); S.permit = { id: f.id, modifiedTime: new Date().toISOString() }; drawState();
  return '법인설립허가증을 저장했습니다. 메일을 보낼 때 같이 보내기를 고를 수 있습니다.';
}
async function pickAddress(file) {
  const book = await parseAddressBook(file);
  if (!book.length) throw new Error('주소록에서 교회를 찾지 못했습니다.');
  if (G.signedIn()) await G.saveAsset('address', '주소록(웹).json', new Blob([JSON.stringify({ name: file.name, book })], { type: 'application/json' }));
  S.book = book; S.bookName = file.name; drawState(); showHits();
  return `교회 ${book.length}곳을 읽었습니다.`;
}
async function pickSeals(file) {
  if (!G.signedIn()) throw new Error('먼저 로그인해 주세요.');
  const n = await Seals.savePack(file, (i, all) => notice(`교회 직인을 드라이브에 올리는 중입니다. (${i}/${all})`));
  drawState(); drawFields(); draw();
  return `교회 직인 ${n}개를 저장했습니다.`;
}
function drawState() {
  $('stateSeals').textContent = Seals.count() ? `직인 ${Seals.count()}개` : '아직 없습니다.';
  $('ledgerState').textContent = !G.configured() ? '아직 구글 연결 값이 없습니다. 지금은 미리보기와 초안 PDF만 됩니다.' : !G.signedIn() ? '구글 로그인을 해 주세요.' : S.ledger ? '발급대장이 연결되어 있습니다.' : `${G.currentAccount()} 계정에 발급대장이 없습니다. 총회 업무용 계정이 맞으면 새로 만들어 주세요.`;
  $('ledgerCreate').hidden = !G.signedIn() || Boolean(S.ledger);
  for (const [r, [id]] of Object.entries(ASSETS)) $(`state${id}`).textContent = S.images[r] ? '들어 있습니다.' : '아직 없습니다.';
  $('sealTurn').hidden = !S.images.seal;
  $('statePermit').textContent = S.permit ? permitText() : '아직 없습니다.'; $('statePermit').className = permitOld() ? 'warn' : 'hint';
  $('stateAddress').textContent = S.book.length ? `교회 ${S.book.length}곳 (${S.bookName || ''})` : '아직 없습니다.';
  $('ledgerLink').hidden = !S.ledger; if (S.ledger) $('ledgerLink').href = S.ledger.url;
}
/** 저장한 값으로 문구 칸을 다시 그립니다. 적는 중인 내용이 지워지므로 저장된 값을 새로 읽었을 때만 부릅니다. */
function drawSettings() {
  $('settingFields').replaceChildren(...Object.keys(DEFAULTS).map((k) => el('label', {}, { 총회장: '총회장 이름', 메일제목: '메일 제목', 메일본문: '메일 내용' }[k] || k,
    k === '메일본문' ? el('textarea', { rows: 7, name: `set-${k}`, value: S.settings[k] }) : el('input', { name: `set-${k}`, value: S.settings[k] }))));
}
function syncLogin() {
  $('login').hidden = !G.configured();
  $('login').textContent = G.signedIn() ? '로그아웃' : '구글 로그인';
  $('who').textContent = !G.configured() ? '연습 모드' : G.signedIn() ? G.currentAccount() : ''; watchLogin();
}
async function loadAll() {
  S.ledger = await Ledger.open();
  if (S.ledger) S.settings = await S.ledger.settings();
  for (const role of Object.keys(ASSETS)) { const f = await G.findByRole(role); if (f) S.images[role] = await readAsset(await G.download(f.id)); }
  S.permit = await G.findByRole('permit');
  const a = await G.findByRole('address');
  if (a) { const j = JSON.parse(await (await G.download(a.id)).text()); S.book = j.book; S.bookName = j.name; }
  await Seals.load();
  try { await Vault.load(); S.vaultError = ''; } catch (e) { S.vaultError = `보관함을 불러오지 못했습니다. ${e.message}`; } // 못 읽어도 발급은 되어야 함
  drawVault();
  await refreshNo(); await readRows();
  drawState(); drawSettings(); drawFields(); draw();
  await Inbox.loadOrder().catch(() => {}); // 못 읽으면 새 신청이 위로
  if (!$('tab-inbox').hidden) await loadInbox();
  if (!$('tab-ledger').hidden) await loadRows();
}
/** 로그인이 곧 끝나거나 끝났으면 위에 알림 줄을 보입니다. 누르면 적던 것은 그대로 두고 이어집니다. */
function watchLogin() {
  const left = G.timeLeft(); $('keepBar').hidden = left === null || left > 5 * 60 * 1000 || shut();
  $('keepText').textContent = left ? `로그인이 ${Math.ceil(left / 60000)}분 뒤에 끝납니다.` : '로그인 시간이 끝났습니다. 적던 내용은 그대로 있습니다.';
}
const keepOn = () => run('', async () => { if (G.timeLeft() < 10 * 60 * 1000) await G.keepAlive(true); return '로그인을 이었습니다. 하던 일을 계속하시면 됩니다.'; });
const login = () => {
  if (G.signedIn()) { // 로그아웃하면 화면에 남은 자료도 지웁니다.
    G.signOut(); window.location.reload(); return;
  }
  if (G.timeLeft() !== null) { keepOn(); return; } // 시간이 끝난 것: 적던 것을 그대로 두고 로그인만 이음
  run('구글 로그인 창을 확인해 주세요.', async () => { await G.signIn(); notice('자료를 불러오는 중입니다.'); try { await loadAll(); } catch (e) { enter(); throw e; } if (!S.ledger) showTab('settings'); return enter(); });
};

function showTab(name, load = true) {
  for (const b of document.querySelectorAll('nav button')) { const on = b.dataset.tab === name; $(`tab-${b.dataset.tab}`).hidden = !on; if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  if (name === 'inbox') {
    drawInbox();
    if (load && G.timeLeft() !== null && !S.busy) run('', async () => { await loadInbox(); return $('notice').textContent; });
  }
  if (name === 'ledger') { drawRows(); if (S.ledger && G.timeLeft() !== null) run('', loadRows); }
}

// ---------------------------------------------------------------- 시작
for (const b of document.querySelectorAll('nav button')) b.onclick = () => showTab(b.dataset.tab);
$('login').onclick = login; $('gateLogin').onclick = login; if (!G.configured()) enter(); $('readApply').onclick = () => fillFrom($('applyText').value);
$('useFull').onchange = (e) => { $('fullBox').hidden = !e.target.checked; $('rrnFull').value = ''; S.fullKey = ''; S.fullAuto = ''; draw(); };
$('rrnFull').oninput = () => {
  const d = $('rrnFull').value.replace(/\D/g, ''); const box = document.querySelector('[name=rrn]');
  const back = d.length === 13 ? d.slice(6) : d.slice(0, 7); // 13자리를 통째로 붙여 넣으면 앞자리는 위 칸으로
  $('rrnFull').value = back;
  const birth = d.length === 13 ? d.slice(0, 6) : rrnHead(S.form.rrn).slice(0, 6);
  if (box && birth.length === 6 && back.length === 7 && /^[1-8]/.test(back) && back.slice(0, 6) !== birth) { box.value = birth + back[0]; box.oninput(); } else later();
};
$('certNo').oninput = later; $('draft').onclick = draftPdf; $('approve').onclick = approve; $('reset').onclick = reset; $('againStop').onclick = reset;
$('manualAdd').onclick = () => openManual(); $('manualSave').onclick = saveManual; $('manualRead').onclick = readManual;
$('inboxReload').onclick = () => run('신청을 불러오는 중입니다.', loadInbox); $('inboxNew').onchange = drawInbox;
$('inboxOrder').onchange = (e) => { const v = e.target.value; const p = G.keepAlive().then(() => { const saved = Inbox.setOrder(v); drawInbox(); return saved; }); p.catch((x) => notice(`고른 순서를 저장하지 못했습니다. ${x.message}`, true)); drawInbox(); };
$('inboxPick').onchange = (e) => { S.picked = new Set(e.target.checked ? S.shownInbox : []); drawInbox(); }; $('inboxRead').onclick = () => readPosts(pickedPosts()); $('inboxDelete').onclick = () => ($('inboxTrash').checked ? purgeInbox : removeInbox)([...S.picked]);
$('inboxTrash').onchange = () => { S.picked.clear(); $('inboxNew').checked = false; drawInbox(); }; $('inboxRestore').onclick = () => restoreInbox([...S.picked]);
$('inboxForget').onclick = () => run('', async () => { await Inbox.forgetGone(); drawInbox(); return '이제 게시판 목록에서 북마크를 누르면 지웠던 글도 다시 들어옵니다.'; });
$('ledgerReload').onclick = () => run('', loadRows);
$('ledgerLabels').onclick = () => run('', async () => { await loadRows(); openLabels(pendingLabels([...S.rows].reverse().filter((r) => ['발급', '일부 발송'].includes(r.상태) && remaining(r).includes('우편')))); });
 $('ledgerQuery').oninput = drawRows;
$('ledgerCreate').onclick = () => run('발급대장을 만들고 번호 중복 방지를 점검하는 중입니다.', async () => { S.ledger = await Ledger.open() || await Ledger.create(); S.settings = await S.ledger.settings(); await refreshNo(); drawState(); drawSettings(); draw(); return '발급대장을 만들었습니다. 총회장 이름을 적고 저장해 주세요.'; });
$('saveSettings').onclick = () => run('저장하는 중입니다.', async () => {
  const s = Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, document.querySelector(`[name="set-${k}"]`).value]));
  if (S.ledger) await S.ledger.saveSettings(s);
  S.settings = s; draw();
  return S.ledger ? '저장했습니다.' : '이 창에서만 씁니다. 발급대장을 만들면 저장됩니다.';
});
for (const [role, [id]] of Object.entries(ASSETS)) $(`file${id}`).onchange = (e) => e.target.files[0] && run('파일을 읽는 중입니다.', () => pickAsset(role, e.target.files[0]));
$('sealTurn').onclick = turnPresident; $('turnSave').onclick = saveTurn; $('turnDeg').oninput = drawTurn;
$('turnLess').onclick = () => setTurn(Number($('turnDeg').value) - 0.1); $('turnMore').onclick = () => setTurn(Number($('turnDeg').value) + 0.1); $('turnZero').onclick = () => setTurn(0); $('turnAuto').onclick = () => { const d = measureTilt(turning.bitmap); setTurn(d); $('turnError').textContent = d ? '' : '기울기를 재지 못했거나 이미 바릅니다. 손으로 맞춰 주세요.'; };
$('fileSeals').onchange = (e) => e.target.files[0] && run('교회 직인을 읽는 중입니다.', () => pickSeals(e.target.files[0]));
$('filePermit').onchange = (e) => e.target.files[0] && run('법인설립허가증을 저장하는 중입니다.', () => pickPermit(e.target.files[0])); $('mailPermit').onchange = listFiles; $('mailPermitFile').onchange = (e) => e.target.files[0] && addPermit(e.target.files[0]);
$('fileAddress').onchange = (e) => e.target.files[0] && run('주소록을 읽는 중입니다.', () => pickAddress(e.target.files[0]));
$('mailTo').oninput = labelSend; $('mailSend').onclick = send;
$('bookmarklet').href = bookmarklet(window.location.origin + window.location.pathname);
$('bookmarklet').onclick = (e) => { e.preventDefault(); notice('누르지 말고 북마크 줄로 끌어다 놓아 주세요.'); };
$('keepGo').onclick = keepOn; setInterval(syncLogin, 15000);
window.addEventListener('beforeunload', (e) => { if (S.busy || S.reading || S.jobs.some((j) => !j.done) || (G.signedIn() && Inbox.unsaved())) e.preventDefault(); });

syncLogin(); drawState(); drawVault(); drawSettings(); drawTypes(); drawFields(); draw();
const borrowed = G.borrow(() => { // 다른 창에서 로그아웃함: 발급하던 중이 아니면 이 창의 자료도 지웁니다.
  if (!S.busy && S.jobs.every((j) => j.done)) { window.location.reload(); return; }
  leave(); Vault.lock(); S.keep = null; clearFull(); syncLogin(); drawState(); drawVault(); notice('다른 창에서 로그아웃했습니다. 다시 로그인해 주세요.', true);
});
listen(receiveOne, receiveList, receivePosts, () => { if (S.reading) Object.assign(S.reading, { quiet: 0, limit: 10 }); });
$('readDialog').oncancel = (e) => e.preventDefault(); // 취소는 단추로만
$('inboxStop').onclick = () => stopRead('읽기를 취소했습니다.', '「고른 글 읽어 오기」를 누르면 남은 글을 이어서 읽습니다.', false);
borrowed.then((ok) => ok && !S.busy && run('', async () => {
  syncLogin(); const before = $('notice').textContent; try { await loadAll(); } catch (e) { enter(); throw e; }
  return enter() || before || '열려 있는 창의 로그인을 이어받았습니다.';
}));
G.warmUp().catch((e) => notice(e.message, true));
