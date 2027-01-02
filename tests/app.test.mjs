// 모두 지어낸 이름과 번호입니다.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { serve, FakeGoogle } from './server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.env.CERT_OUT;
let server; let browser; let base;
before(async () => { server = await serve(); base = `http://127.0.0.1:${server.address().port}/`; browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } }); if (OUT) await mkdir(OUT, { recursive: true }); });
after(async () => { await browser.close(); server.close(); });

const png = async (page, color) => Buffer.from(await page.evaluate((c) => { const k = document.createElement('canvas'); k.width = 200; k.height = 200; const x = k.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 200, 200); x.strokeStyle = c; x.lineWidth = 16; x.strokeRect(20, 20, 160, 160); return k.toDataURL('image/png').split(',')[1]; }, color), 'base64');
const ADDRESS = `<meta http-equiv=Content-Type content='text/html; charset=utf-8'><table><tr>${['노회', '시찰', '교회명', '담임목사', '전화번호', '팩스', '우편번호', '주소', '섬기는 분', '직분1', '직분2', '휴대전화', '집전화', '우편번호', '주소'].map((h) => `<td>${h}</td>`).join('')}</tr>
<tr><td>가나</td><td>동부</td><td>시험</td><td>홍길동</td><td>02-000-0000</td><td>02-000-0001(F)</td><td>00000</td><td>가나시 시험로 1</td><td>홍길동</td><td>담임목사</td><td>&nbsp;</td><td>010-0000-0000</td><td></td><td>00001</td><td>가나시 사택로 2</td></tr>
<tr><td>가나</td><td>동부</td><td>시험</td><td>홍길동</td><td></td><td></td><td>00000</td><td>가나시 시험로 1</td><td>김장로</td><td>장로</td><td>시무장로</td><td>010-1111-1111</td><td></td><td>00001</td><td>비밀길 9</td></tr></table>`;
const APPLY = '신청인 : 홍길동\n노회명 : 가나노회\n교회명 : 시험교회\n대표자성명 : 홍길동\n주민등록번호 : 800101-1234567\n신청증명서 : 소속, 대표자\n부수 : 각 1부\n용도 : 은행 제출\n수신방법 : 이메일\n이메일 : hong@example.com';

async function open({ google = true } = {}) {
  server.clientId = google ? 'test' : '';
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const g = new FakeGoogle(); await g.attach(ctx);
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && /Content Security|Uncaught/.test(m.text())) errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.goto(base); await page.waitForSelector('#sheet svg', { state: 'attached' });
  return { ctx, g, page, errors };
}
const idle = (page, re) => page.waitForFunction((s) => document.body.style.cursor === '' && new RegExp(s).test(document.getElementById('notice').textContent), re.source);
async function setup(page) {
  await page.click('#gateLogin'); await page.waitForSelector('#ledgerCreate:visible');
  await page.click('#ledgerCreate'); await idle(page, /만들었습니다/);
  await page.fill('[name="set-총회장"]', '아무개');
  await page.setInputFiles('#fileLetterhead', { name: 'l.png', mimeType: 'image/png', buffer: await png(page, '#def') }); await idle(page, /드라이브에/);
  await page.setInputFiles('#fileSeal', { name: 's.png', mimeType: 'image/png', buffer: await png(page, '#c33') }); await idle(page, /드라이브에/);
  await page.setInputFiles('#fileAddress', { name: 'a.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from(ADDRESS) }); await idle(page, /1곳/);
  // 파일을 넣어도 적어 둔 총회장 이름이 지워지지 않아야 합니다.
  await page.click('#saveSettings'); await idle(page, /저장했습니다/);
  assert.equal(await page.inputValue('[name="set-총회장"]'), '아무개');
}
async function fill(page) {
  await page.click('[data-tab=make]'); await page.fill('#applyText', APPLY); await page.click('#readApply');
  await page.click('.hit >> nth=0');
}

// 글 사이에 쉬는 시간을 시험에서만 줄입니다.
const quick = (ctx) => ctx.route('**/js/collect.js', async (r) => { const q = await r.fetch(); await r.fulfill({ response: q, body: (await q.text()).replace('PAUSE = 3000', 'PAUSE = 60') }); });

test('신청 글부터 발급, 이메일까지', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page);
  const book = g.files.find((f) => f.appProperties?.kosinCert === 'address').data.toString();
  assert.match(book, /홍길동/); assert.doesNotMatch(book, /김장로|비밀길|010-/);
  await fill(page);
  assert.doesNotMatch(await page.inputValue('#applyText'), /1234567/);
  assert.equal(await page.inputValue('[name=churchAddr]'), '가나시 시험로 1');
  // 다른 사람이 바로 앞에서 1번을 먼저 가져간 경우
  g.onClaim = (id) => { g.marks.add(id); g.ledger.push([`2027-${String(id % 10000).padStart(4, '0')}`, ...Array(17).fill(''), 'other']); };
  await page.click('#approve'); await idle(page, /2건을 발급/);
  const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(new Date());
  const mine = g.ledger.slice(1).filter((r) => r[18] !== 'other');
  assert.deepEqual(mine.map((r) => [r[0], r[2], r[6], r[11]]), [[`${year}-0002`, '소속', '800101-1******', '발급'], [`${year}-0003`, '대표자', '800101-1******', '발급']]);
  assert.equal(g.mails.length, 0);
  await page.click('text=이메일 보내기'); assert.equal(await page.inputValue('#mailTo'), 'hong@example.com');
  await page.click('#mailSend'); await idle(page, /보냈습니다/);
  assert.equal(g.mails.length, 1);
  assert.match(g.mails[0], /^To: hong@example\.com\r\n/); assert.equal(g.mails[0].match(/application\/pdf/g).length, 2);
  assert.equal(g.ledger.at(-1)[11], '발송');
  assert.deepEqual(await page.evaluate(() => [window.__scopes, localStorage.length, sessionStorage.length]), [['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send'], 0, 0]);
  await page.click('[data-tab=ledger]'); await page.waitForSelector('#ledgerRows tr');
  if (OUT) await page.screenshot({ path: `${OUT}/ledger.png` });
  assert.deepEqual(errors, []); await ctx.close();
});

test('중간에 끊겨도 같은 번호로 이어서 발급하고, 전체 번호는 드라이브와 대장에 남지 않음', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page); await fill(page);
  await page.click('#types >> text=대표자');
  await page.check('#useFull'); await page.fill('#rrnFull', '1234567');
  const calls = await page.evaluate(() => { window.__t = []; const o = window.PDFLib.PDFPage.prototype.drawText; window.PDFLib.PDFPage.prototype.drawText = function f(s, x) { window.__t.push(s); return o.call(this, s, x); }; return 0; });
  assert.equal(calls, 0);
  g.failUpload = 1;
  await page.click('#approve'); await idle(page, /이어서 발급/);
  assert.equal(g.ledger[1][11], '작성중');
  await page.click('#approve'); await idle(page, /1건을 발급/);
  assert.equal(g.ledger.length, 2); assert.equal(g.ledger[1][11], '발급'); assert.equal(g.ledger[1][17], '전체 번호로 발급 / 직위: 담임목사 / 찍은 이름: 대한예수교장로회 시험교회');
  assert.doesNotMatch(JSON.stringify(g.ledger), /1234567/);
  const drawn = await page.evaluate(() => window.__t.filter((s) => s.startsWith('주 민')));
  assert.ok(drawn.some((s) => s.includes('1234567'))); // 내려받는 파일
  const saved = g.files.find((f) => f.appProperties?.kosinCert?.startsWith('cert-'));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=PDF 받기')]);
  assert.notDeepEqual(await readFile(await dl.path()), saved.data);
  if (OUT) { await writeFile(`${OUT}/drive-masked.pdf`, saved.data); await dl.saveAs(`${OUT}/full.pdf`); }
  await page.click('text=이메일 보내기'); assert.ok(await page.isVisible('#mailWarn'));
  assert.deepEqual(errors, []); await ctx.close();
});

test('증명서 번호를 직접 고치면 꼭 그 번호로 발급하고, 이미 쓴 번호는 받지 않음', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page); await fill(page);
  const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(new Date());
  assert.equal(await page.inputValue('#certNo'), `${year}-0001`);
  await page.fill('#certNo', '12호'); await page.click('#approve'); await idle(page, /0001처럼/);
  await page.fill('#certNo', `${year}-0015`); await page.waitForFunction(() => /0015/.test(document.querySelector('#sheet svg').textContent));
  if (OUT) await page.screenshot({ path: `${OUT}/number.png` });
  await page.click('#approve'); await idle(page, /2건을 발급/);
  assert.deepEqual(g.ledger.slice(1).map((r) => r[0]), [`${year}-0015`, `${year}-0016`]);
  await page.click('#reset'); await page.waitForFunction((v) => document.getElementById('certNo').value === v, `${year}-0017`);
  await fill(page); await page.fill('#certNo', `${year}-0014`); // 두 건이면 0015가 겹침
  await page.click('#approve'); await idle(page, /0015호는 이미 쓴 번호/);
  assert.equal(g.ledger.length, 3);
  // 확인한 바로 뒤에 다른 사람이 같은 번호를 먼저 쓴 경우: 멋대로 바꾸지 않고 멈춘다
  await page.fill('#certNo', `${year}-0005`); g.onClaim = (id) => { g.marks.add(id); };
  await page.click('#approve'); await idle(page, /0005호는 이미 쓴 번호/);
  assert.equal(g.ledger.length, 3);
  await page.click('#approve'); await idle(page, /2건을 발급/);
  assert.deepEqual(g.ledger.slice(3).map((r) => r[0]), [`${year}-0017`, `${year}-0006`]);
  assert.deepEqual(errors, []); await ctx.close();
});

test('고쳐서 다시 발급: 문제가 있었으면 번호와 발급일 그대로 고친 것만, 없었으면 새 번호와 오늘 날짜로 둘 다 남김', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page); await fill(page); const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()); const y = day.slice(0, 4); const first = `${y - 1}-12-30`; const col = (c) => g.ledger.slice(1).map((r) => r[c]);
  const certs = () => g.files.filter((f) => f.appProperties?.kosinCert?.startsWith('cert-')); const sheet = (t) => page.waitForFunction((x) => document.querySelector('#sheet svg').textContent.replace(/\s/g, '').includes(x), t); const login = async () => { await page.reload(); await page.click('#gateLogin'); await page.waitForFunction(() => document.getElementById('login').textContent === '로그아웃' && !document.body.style.cursor); };
  const ledger = async (n) => { await page.click('[data-tab=ledger]'); await page.waitForFunction((k) => document.querySelectorAll('#ledgerRows tr').length === k && !document.body.style.cursor, n); };
  await page.click('#types >> text=대표자'); await page.fill('[name=purpose]', '잘못 적음'); await page.click('#approve'); await idle(page, /1건을 발급/);
  // 방금 발급한 화면에서: 문제가 있었는지 고르기 전에는 발급되지 않음
  await page.click('#result >> text=다시 발급'); await idle(page, /내용을 불러왔습니다/); assert.equal(await page.inputValue('[name=purpose]'), '잘못 적음');
  await page.click('#approve'); await idle(page, /문제가 있었는지 골라/); assert.equal(g.ledger.length, 2); if (OUT) await page.screenshot({ path: `${OUT}/again.png` }); await page.click('#againStop');
  // 1) 문제가 있었음: 며칠 전에 발급한 것을 발급대장에서
  g.ledger[1][1] = first; await login(); await ledger(1); await page.click('#ledgerRows >> text=다시 발급·보내기'); assert.match(await page.textContent('#doneList'), /0001호 소속증명서.*시험교회 홍길동/); assert.ok(await page.isHidden('#doneNew')); assert.ok(await page.isHidden('.same'));
  await page.waitForSelector('#doneView canvas'); assert.ok(await page.evaluate(() => { const c = document.querySelector('#doneView canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 90 && d[i + 1] < 90 && d[i + 2] < 90) dark += 1; return Math.abs(c.height / c.width - 297 / 210) < 0.01 && dark > 2000; })); if (OUT) await page.screenshot({ path: `${OUT}/done.png` });
  // 처음 파일만 다시 받기와 보내기: 같은 파일이고 대장은 그대로
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#doneList >> text=PDF 받기')]); assert.deepEqual(await readFile(await dl.path()), Buffer.from(certs()[0].data)); await idle(page, /처음 발급한 그대로 받았습니다/); assert.equal(g.ledger.length, 2);
  await page.click('#ledgerRows >> text=다시 발급·보내기'); await page.click('#doneList >> text=이메일로 보내기'); await page.waitForSelector('#mailDialog[open]'); assert.equal(await page.inputValue('#mailTo'), 'hong@example.com'); await page.click('#mailDialog [value=cancel]');
  await page.click('#ledgerRows >> text=다시 발급·보내기'); await page.click('#doneList >> text=문제가 있어 고쳐서 발급'); await idle(page, /0001호의 내용을 불러왔습니다/); for (const [k, v] of Object.entries({ purpose: '잘못 적음', churchAddr: '가나시 시험로 1', rrn: '8001011', churchPrint: '대한예수교장로회 시험교회', email: 'hong@example.com' })) assert.equal(await page.inputValue(`[name=${k}]`), v, k);
  assert.ok(await page.isChecked('[name=again][value=same]')); assert.ok(await page.isDisabled('#certNo')); await page.fill('[name=purpose]', '은행'); await sheet(`${y}-0001`); await sheet(`${y - 1}년12월30일`);
  g.failUpload = 1; await page.click('#approve'); await idle(page, /이어서 발급/); assert.deepEqual(col(11), ['발급', '작성중']); assert.ok(!certs()[0].trashed); // 다 만들기 전에는 앞의 것이 그대로 살아 있음
  await page.click('#approve'); await idle(page, /1건을 발급/); assert.deepEqual(col(0), [`${y}-0001`, `${y}-0001`]); assert.deepEqual(col(1), [first, first]); assert.deepEqual(col(11), ['다시 발급함', '발급']); assert.deepEqual(col(7), ['잘못 적음', '은행']);
  assert.match(col(17)[1], new RegExp(`^${day}에 고쳐서 발급 / `)); assert.deepEqual(certs().map((f) => Boolean(f.trashed)), [true, false]); // 앞의 파일은 휴지통
  await page.click('#finish'); await idle(page, /발급을 마쳤습니다/); await ledger(1); assert.match(await page.textContent('#ledgerRows'), new RegExp(`${y}-0001${first}`)); // 고친 것만 보임
  // 2) 문제가 없었음: 새 번호와 오늘 날짜, 둘 다 그대로 쓰고 파일도 모두 남음
  await page.click('#ledgerRows >> text=다시 발급·보내기'); await page.click('#doneList >> text=문제는 없고 새로 발급'); await idle(page, /내용을 확인한 뒤/); assert.ok(await page.isChecked('[name=again][value=new]')); assert.equal(await page.inputValue('#certNo'), `${y}-0002`); await sheet(`${y}년${Number(day.slice(5, 7))}월${Number(day.slice(8))}일`);
  await page.click('#approve'); await idle(page, /1건을 발급/); assert.deepEqual(col(0), [`${y}-0001`, `${y}-0001`, `${y}-0002`]); assert.deepEqual(col(1), [first, first, day]); assert.deepEqual(col(11), ['다시 발급함', '발급', '발급']); assert.deepEqual(certs().map((f) => Boolean(f.trashed)), [true, false, false]); assert.match(col(17)[1], new RegExp(`^${day}에 ${y}-0002호로 다시 발급 / `)); assert.match(col(17)[2], new RegExp(`^${y}-0001호를 다시 발급 / `));
  await ledger(2); assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#ledgerRows tr')].map((r) => [r.className, /새 번호 \d{4}-0002/.test(r.textContent), Boolean(r.querySelector('a[href]')), /다시 발급/.test(r.textContent)])), [['', false, true, true], ['', true, true, true]]); if (OUT) await page.screenshot({ path: `${OUT}/both-ledger.png` });
  assert.doesNotMatch(Buffer.concat(g.files.filter((f) => f.appProperties?.kosinCert?.startsWith('form-')).map((f) => f.data)).toString(), /1234567/);
  // 남겨 둔 내용이 없는 예전 기록, 그만두기, 다른 창에서 먼저 취소한 경우
  g.files = g.files.filter((f) => !f.appProperties?.kosinCert?.startsWith('form-')); await page.click('[data-tab=make]'); await page.click('#finish'); await idle(page, /마쳤습니다/); await ledger(2);
  await page.click('#ledgerRows >> text="다시 발급·보내기" >> nth=0'); await page.click('#doneList >> text=문제가 있어 고쳐서 발급'); await idle(page, /발급대장에 있는 내용만/); for (const [k, v] of Object.entries({ purpose: '은행', churchAddr: '가나시 시험로 1', rrn: '8001011', name: '홍길동' })) assert.equal(await page.inputValue(`[name=${k}]`), v, k);
  g.ledger[3][11] = '취소'; await page.click('#approve'); await idle(page, /이미 취소했거나/); assert.equal(g.ledger.length, 4); assert.ok(!certs()[2].trashed);
  await page.click('#againStop'); await page.waitForFunction((v) => document.getElementById('againBox').hidden && document.getElementById('certNo').value === v && !document.getElementById('certNo').disabled, `${y}-0003`);
  assert.deepEqual(errors, []); await ctx.close();
});

test('증명서에 찍을 교회 이름을 주소록과 다르게 고칠 수 있음', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page); await fill(page);
  const sheet = (re) => page.waitForFunction((r) => new RegExp(r).test(document.querySelector('#sheet svg').textContent), re);
  await page.fill('[name=role]', '위임목사'); await page.press('[name=role]', 'Tab'); await sheet('위임목사'); assert.equal(await page.inputValue('[name=role]'), '위임목사'); // 직접 고친 직위는 그대로
  assert.equal(await page.inputValue('[name=churchPrint]'), '대한예수교장로회 시험교회');
  await page.uncheck('#denom'); assert.equal(await page.inputValue('[name=churchPrint]'), '시험교회');
  await page.waitForFunction(() => !document.querySelector('#sheet svg').textContent.includes('대한예수교장로회 시험'));
  await page.fill('[name=churchPrint]', '새이름예배당'); await sheet('새이름예배당');
  await page.click('#types >> text=재직'); // 칸을 다시 그려도 고친 이름이 남아야 함
  assert.equal(await page.inputValue('[name=churchPrint]'), '새이름예배당');
  await page.check('#denom'); assert.equal(await page.inputValue('[name=churchPrint]'), '대한예수교장로회 새이름예배당');
  if (OUT) await page.screenshot({ path: `${OUT}/church.png` });
  await page.uncheck('#denom');
  await page.click('.hit >> nth=0'); // 주소록 줄을 다시 눌러도 그대로
  assert.equal(await page.inputValue('[name=churchPrint]'), '새이름예배당');
  await page.click('#approve'); await idle(page, /3건을 발급/);
  assert.equal(g.ledger[1][3], '새이름예배당'); assert.equal(g.ledger[1][17], '직위: 담임목사 / 찍은 이름: 새이름예배당 / 주소록 이름: 시험교회');
  await page.click('text=이메일 보내기'); assert.match(await page.inputValue('#mailSubject'), /새이름예배당 소속증명서/);
  await page.click('#mailDialog >> text=닫기'); await page.click('#reset');
  assert.equal(await page.inputValue('[name=churchPrint]'), ''); assert.ok(await page.isChecked('#denom'));
  assert.deepEqual(errors, []); await ctx.close();
});

test('팩스와 우편은 레터지 그림 없이 인쇄하고, 이메일과 게시판은 레터지가 든 PDF로 만듦', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page); await fill(page);
  const images = (sel, n) => page.waitForFunction(([s, c]) => document.querySelectorAll(`${s} image`).length === c, [sel, n]);
  await images('#sheet svg', 2); // 이메일: 레터지 + 직인
  await page.uncheck('[name=method][value=이메일]'); await page.check('[name=method][value=게시판]'); await images('#sheet svg', 2);
  await page.uncheck('[name=method][value=게시판]'); await page.check('[name=method][value=팩스]'); await images('#sheet svg', 1); // 직인만
  assert.equal(await page.inputValue('[name=fax]'), '02-000-0001');
  const pics = (s) => s.toString('latin1').match(/\/Subtype \/Image/g).length;
  await page.click('#approve'); await idle(page, /2건을 발급/);
  const file = (r) => g.files.filter((f) => f.appProperties?.kosinCert?.startsWith(r));
  assert.equal(file('print-').length, 2); assert.equal(file('cert-').length, 2);
  assert.ok(pics(file('print-')[0].data) < pics(file('cert-')[0].data)); assert.match(file('print-')[0].name, /^인쇄용_/);
  await page.evaluate(() => { window.print = () => { window.__printed = true; }; });
  await page.click('text=레터지 종이에 인쇄하기'); await page.waitForFunction(() => window.__printed);
  assert.equal(await page.locator('#print svg').count(), 2); assert.equal(await page.locator('#print image').count(), 2);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  assert.equal(pdf.toString('latin1').match(/\/Type \/Page\b/g).length, 2); // 한 건에 한 장, 빈 장 없음
  assert.match(pdf.toString('latin1'), /MediaBox \[0 0 59[45]\S* 84[12]/);
  if (OUT) { await writeFile(`${OUT}/print.pdf`, pdf); await writeFile(`${OUT}/print-drive.pdf`, file('print-')[0].data); await page.screenshot({ path: `${OUT}/result.png`, fullPage: true }); }
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint'))); assert.equal(await page.locator('#print svg').count(), 0);
  await page.click('[data-tab=ledger]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#ledgerRows >> text=인쇄용 >> nth=0')]);
  assert.match(dl.suggestedFilename(), /^인쇄용_/);
  assert.deepEqual(errors, []); await ctx.close();
});

test('우편과 이메일을 함께 고르면 같은 번호로 두 가지가 나오고, 우편 주소 라벨을 인쇄함', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page);
  await page.click('[data-tab=make]'); await page.fill('#applyText', APPLY.replace('수신방법 : 이메일', '수신방법 : 우편, PDF파일(이메일)(사본)')); await page.click('#readApply'); await page.click('.hit >> nth=0');
  const images = (n) => page.waitForFunction((c) => document.querySelectorAll('#sheet svg image').length === c, n);
  const post = () => Promise.all(['postZip', 'postAddr', 'postTo', 'postTel'].map((k) => page.inputValue(`[name=${k}]`)));
  assert.ok(await page.isChecked('[name=method][value=우편]')); assert.ok(await page.isChecked('[name=method][value=이메일]'));
  assert.deepEqual(await post(), ['00000', '가나시 시험로 1', '시험교회 홍길동', '02-000-0000']);
  await images(2); await page.click('text=인쇄용 (레터지 없음)'); await images(1);
  await page.click('text=본인 주소 넣기'); assert.deepEqual(await post(), ['00001', '가나시 사택로 2', '홍길동', '']);
  await page.click('text=교회 주소 넣기'); await page.fill('[name=postZip]', '');
  await page.click('#approve'); await idle(page, /빠진 칸이 있습니다: 우편번호/); assert.equal(g.ledger.length, 1);
  await page.fill('[name=postZip]', '00000');
  if (OUT) await page.screenshot({ path: `${OUT}/both-ledger.png`, fullPage: true });
  await page.click('#approve'); await idle(page, /2건을 발급/);
  const names = (r) => g.files.filter((f) => f.appProperties?.kosinCert?.startsWith(r)).map((f) => f.name);
  assert.equal(g.ledger.length, 3); assert.deepEqual(names('print-').map((n) => n.replace('인쇄용_', '')), names('cert-')); // 번호가 같음
  assert.equal(g.ledger[1][9], '우편, 이메일');
  assert.equal(g.ledger[1][10], '우편: 00000 | 가나시 시험로 1 | 시험교회 홍길동 | 02-000-0000\n이메일: hong@example.com');
  await page.click('text=이메일 보내기'); await page.click('#mailSend'); await idle(page, /보냈습니다/);
  assert.equal(g.ledger[1][11], '일부 발송'); // 우편이 남음
  await page.click('[data-tab=ledger]'); await page.click('#ledgerLabels'); await page.waitForSelector('#labelDialog[open]');
  assert.equal(await page.locator('#labelList .check').count(), 1); // 같은 곳이면 라벨 하나
  if (OUT) await page.screenshot({ path: `${OUT}/label-first.png` });
  assert.match(await page.textContent('#labelView .label'), /가나시 시험로 1시험교회 홍길동 귀하00000$/); assert.equal(await page.locator('#labelView .cell').count(), 13);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#labelExcel')]); assert.match(dl.suggestedFilename(), /^우체국주소_.*xlsx$/);
  const sheet = await page.evaluate((b) => window.XLSX.utils.sheet_to_json(Object.values(window.XLSX.read(b, { type: 'base64' }).Sheets)[0], { header: 1 }), (await readFile(await dl.path())).toString('base64'));
  assert.deepEqual(sheet, [['받는 사람', '우편번호', '주소', '전화번호'], ['시험교회 홍길동', '00000', '가나시 시험로 1', '02-000-0000']]);
  await page.evaluate(() => { window.print = () => { window.__printed = true; }; });
  await page.fill('#labelStart', '99'); await page.click('#labelPrint'); assert.match(await page.textContent('#labelError'), /14까지/);
  await page.fill('#labelStart', '4'); assert.equal(await page.textContent('#labelError'), ''); assert.equal(await page.textContent('#labelView .cell >> nth=3'), '5'); // 4번 칸에 라벨
  const edit = (t, v) => page.fill(`.labelEdit label:has-text("${t}") input`, v);
  await edit('주소', '가나시 시험구 아주긴시험로 '.repeat(20)); assert.match(await page.textContent('#labelError'), /넘칩니다/); await edit('주소', '가나시 고친로 2'); await edit('받는 사람', '시험교회 사무실 귀중'); assert.equal(await page.textContent('#labelError'), '');
  assert.match(await page.textContent('#labelView .label'), /가나시 고친로 2시험교회 사무실 귀중00000$/); await page.check('#labelTel'); assert.match(await page.textContent('#labelView .label'), /02-000-000000000$/); await page.uncheck('#labelTel'); assert.ok(await page.evaluate(() => { const d = document.getElementById('labelDialog'); const v = document.getElementById('labelView'); return d.scrollWidth <= d.clientWidth && v.scrollWidth <= v.clientWidth; }));
  if (OUT) await page.screenshot({ path: `${OUT}/label-dialog.png` });
  await page.click('#labelPrint'); await page.waitForFunction(() => window.__printed);
  assert.match(await page.textContent('#print .label'), /가나시 고친로 2시험교회 사무실 귀중00000$/);
  const pdf = await page.pdf({ preferCSSPageSize: true }); assert.equal(pdf.toString('latin1').match(/\/Type \/Page\b/g).length, 1);
  if (OUT) await writeFile(`${OUT}/label.pdf`, pdf);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  for (const n of [0, 0]) { await page.click(`#ledgerRows >> text=우편 완료 >> nth=${n}`); await idle(page, /./); await page.waitForTimeout(300); }
  assert.deepEqual(g.ledger.slice(1).map((r) => r[11]), ['발송', '발송']);
  await page.click('#ledgerLabels'); await page.waitForSelector('#labelDialog[open]'); assert.match(await page.textContent('#labelList'), /없습니다/);
  assert.deepEqual(errors, []); await ctx.close();
});

test('직인증명서에 그 교회 직인이 저절로 들어가고, 교회를 바꾸면 앞 직인이 빠짐', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page);
  const img = (await png(page, '#06c')).toString('base64'); const one = (tab, church, presbytery) => ({ tab, church: `대한예수교장로회 ${church}`, addr: '', pastor: '홍길동', presbytery, png: img });
  const pack = { kind: 'kosin-church-seals', items: [one('시험', '시험교회', '가나노회'), one('겹침', '겹침교회', '다라노회'), one('겹침(마바)', '겹침교회', '마바노회'), ...Array.from({ length: 3 }, (_, i) => ({ ...one(`큰${i}`, `큰${i}교회`, '가나노회'), png: img + ' '.repeat(2000000) }))] };
  await page.setInputFiles('#fileSeals', { name: '교회직인.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) }); await idle(page, /직인 6개/);
  assert.equal(g.files.filter((f) => f.appProperties?.kosinCert === 'seal-part').length, 3);
  await fill(page); await page.click('#types >> text=직인'); await page.click('#types >> text=소속'); await page.click('#types >> text=대표자');
  const images = (n) => page.waitForFunction((c) => document.querySelectorAll('#sheet svg image').length === c, n);
  await images(3); assert.match(await page.textContent('#sealNow'), /시험교회 \(가나노회/);
  if (OUT) await page.screenshot({ path: `${OUT}/seal.png`, fullPage: true });
  await page.fill('[name=church]', '겹침'); await images(2); assert.match(await page.textContent('#sealNow'), /아직 직인이 없습니다/);
  await page.click('#approve'); await idle(page, /빠진 칸이 있습니다.*직인/); assert.equal(g.ledger.length, 1);
  assert.equal(await page.locator('#sealHits .hit').count(), 2); // 노회가 달라 사람이 고름
  await page.fill('[name=presbytery]', '마바'); await images(3); assert.match(await page.textContent('#sealNow'), /마바노회/);
  await page.fill('[name=church]', '없는'); await images(2);
  await page.setInputFiles('#fields input[type=file]', { name: 'c.png', mimeType: 'image/png', buffer: await png(page, '#080') }); await images(3);
  await page.click('text=이 교회 직인으로 저장'); await idle(page, /저장했습니다/);
  await page.fill('[name=church]', '겹침'); await images(3); await page.fill('[name=church]', '없는'); await page.waitForFunction(() => /직접 저장한 직인/.test(document.getElementById('sealNow').textContent));
  await page.click('#approve'); await idle(page, /1건을 발급/); assert.equal(g.ledger[1][2], '직인');
  assert.deepEqual(errors, []); await ctx.close();
});

test('전에 찍은 교회 이름을 기본값으로 넣고, 고칠 수 있으며, 다른 노회의 같은 이름과 섞지 않음', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page);
  const img = (await png(page, '#06c')).toString('base64'); const one = (church, presbytery) => ({ tab: church, church, addr: '', pastor: '아무개', presbytery, png: img });
  await page.setInputFiles('#fileSeals', { name: '교회직인.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ kind: 'kosin-church-seals', items: [one('대한예수교장로회(고신) 옛교회', '가나노회'), one('대한예수교장로회 겹침교회', '다라노회'), one('대한예수교장로회(고신)겹침교회', '마바노회'), one('오타교회', '가나노회'), one('대한예수교장노회 틀린교회', '가나노회')] })) }); await idle(page, /직인 5개/);
  const add = (n, church, pres, note, state = '발급') => { const r = Array(19).fill(''); Object.assign(r, { 0: `2027-${n}`, 3: church, 4: pres, 5: '아무개', 11: state, 17: note, 18: `u${n}` }); g.ledger.push(r); };
  add('0001', '시험교회', '가나노회', '찍은 이름: 대한예수교장로회 시험교회'); add('0002', '시험교회', '가나노회', '직위: 담임목사 / 찍은 이름: 대한예수교장로회(고신) 시험교회'); add('0003', '시험교회', '가나노회', '찍은 이름: 취소한교회', '취소');
  add('0004', '새이름예배당', '가나노회', '찍은 이름: 새이름예배당 / 주소록 이름: 둘교회'); add('0005', '민교회', '가나노회', '찍은 이름: 민교회'); add('0006', '모름교회', '가나노회', '직위: 담임목사');
  await page.reload(); await page.click('#gateLogin'); await page.waitForFunction(() => document.getElementById('login').textContent === '로그아웃' && !document.body.style.cursor); await page.click('[data-tab=make]');
  const is = async (church, pres, want, hint) => { await page.fill('[name=presbytery]', pres); await page.fill('[name=church]', church); await page.waitForFunction(([w, h]) => document.querySelector('[name=churchPrint]').value === w && new RegExp(h).test(document.getElementById('printHint').textContent), [want, hint], { timeout: 5000 }).catch(async () => assert.fail(`${church} ${pres}: ${await page.inputValue('[name=churchPrint]')} / ${await page.textContent('#printHint')}`)); };
  await is('시험', '가나', '대한예수교장로회(고신) 시험교회', '2027-0002호'); assert.ok(await page.isChecked('#denom')); if (OUT) await page.screenshot({ path: `${OUT}/print.png` }); // 가장 새 기록, 취소한 것은 빼고
  await page.uncheck('#denom'); assert.equal(await page.inputValue('[name=churchPrint]'), '시험교회'); await page.check('#denom'); assert.equal(await page.inputValue('[name=churchPrint]'), '대한예수교장로회(고신) 시험교회');
  await page.click('#reset');
  await is('둘', '가나', '새이름예배당', '2027-0004호'); await is('민교회', '가나', '민교회', '0005호'); assert.ok(!(await page.isChecked('#denom'))); await is('모름', '가나', '대한예수교장로회 모름교회', '^$');
  await is('옛', '', '대한예수교장로회(고신) 옛교회', '예전 직인증명서'); await is('틀린', '가나', '대한예수교장로회 틀린교회', '^$');
  await is('겹침', '', '대한예수교장로회 겹침교회', '여러 노회'); await is('겹침', '마바', '대한예수교장로회(고신)겹침교회', '예전 직인증명서'); await is('겹침', '다라', '대한예수교장로회 겹침교회', '예전 직인증명서'); await is('겹침', '사아', '대한예수교장로회 겹침교회', '^$');
  await page.waitForFunction(() => document.querySelector('#sheet svg').textContent.includes('대한예수교장로회 겹침교회'));
  await page.fill('[name=churchPrint]', '내가고친교회'); await page.fill('[name=presbytery]', '마바'); await page.waitForTimeout(500); assert.equal(await page.inputValue('[name=churchPrint]'), '내가고친교회'); // 직접 고친 이름은 그대로
  assert.deepEqual(errors, []); await ctx.close();
});

test('게시판 표를 긁어 붙인 신청 글도 읽음', async () => {
  const { ctx, page, errors } = await open({ google: false });
  const rows = [['신청인', '홍길동 목사'], ['노회명', '가나중부노회'], ['교회명', '시험교회'], ['대표자성명', '홍길동 목사'], ['신청증명서', '대표자'], ['부수', '1'], ['용도', '기부금납입증명서'], ['연락처', '000-0000-0000'], ['생년월일', '70.2.03']];
  for (const sep of ['\t', '\n', '    ']) {
    await page.click('#reset'); await page.fill('#applyText', rows.map((r) => r.join(sep)).join('\n')); await page.click('#readApply'); await idle(page, /첫 숫자에 1을/);
    for (const [k, v] of Object.entries({ church: '시험교회', presbytery: '가나중부노회', name: '홍길동', purpose: '기부금납입증명서', rrn: '7002031' })) assert.equal(await page.inputValue(`[name=${k}]`), v, k);
    assert.equal(await page.textContent('#types [aria-pressed=true]'), '대표자');
  }
  const shows = (t) => page.waitForFunction((x) => document.querySelector('#sheet svg').textContent.includes(x), t);
  await shows('700203-1******'); assert.match(await page.textContent('#rrnHint'), /여자는 2/);
  await page.fill('[name=rrn]', ''); await page.type('[name=rrn]', '7002032'); await shows('700203-2******'); assert.equal(await page.textContent('#rrnHint'), ''); // 이어서 친 숫자가 이김
  await page.press('[name=rrn]', 'Backspace'); await page.press('[name=rrn]', 'Tab'); assert.equal(await page.inputValue('[name=rrn]'), '7002031'); await shows('700203-1******'); // 비워 두면 1
  await page.fill('[name=rrn]', '7002031'); assert.equal(await page.textContent('#rrnHint'), '');
  await page.check('#useFull'); await page.fill('#rrnFull', '2345678'); await shows('700203-2345678'); assert.equal(await page.inputValue('[name=rrn]'), '7002032'); // 뒷자리 7자리만
  await page.fill('#rrnFull', '7002031'); await shows('700203-2******'); // 앞자리를 잘못 적으면 쓰지 않음
  await page.fill('#rrnFull', '800101-1234567'); await shows('800101-1234567'); assert.equal(await page.inputValue('#rrnFull'), '1234567'); assert.equal(await page.inputValue('[name=rrn]'), '8001011');
  await page.uncheck('#useFull'); await shows('800101-1******');
  assert.deepEqual(errors, []); await ctx.close();
});

test('로그인된 창이 있으면 북마크로 연 새 창도 바로 이어서 쓰고, 로그아웃은 함께 됨', async () => {
  const { ctx, page, errors } = await open();
  const url = `http://127.0.0.1:${server.address().port}/README.md`;
  await ctx.route(url, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: `<div class="xe_content">${APPLY.replaceAll('\n', '<br>')}</div>` }));
  const code = decodeURIComponent((await page.getAttribute('#bookmarklet', 'href')).slice(11));
  const press = async () => { const board = await ctx.newPage(); await board.goto(url); const [app] = await Promise.all([ctx.waitForEvent('page'), board.evaluate((c) => { (0, eval)(c); }, code)]); return app; }; const filled = (app) => app.waitForFunction(() => document.querySelector('[name=church]')?.value === '시험교회');
  const before = await press(); await before.waitForFunction(() => /로그인하면 칸에 채웁니다/.test(document.getElementById('notice').textContent)); await before.waitForTimeout(900);
  for (const q of ['header', 'main >> nth=0', '#sheet']) assert.ok(await before.isHidden(q), q); assert.equal(await before.inputValue('[name=church]'), ''); for (const size of [{ width: 390, height: 664 }, { width: 750, height: 340 }, { width: 1280, height: 900 }]) { await before.setViewportSize(size); const off = await before.evaluate(() => { const r = document.getElementById('gate').getBoundingClientRect(); return [r.left + r.right - document.documentElement.clientWidth, document.documentElement.scrollHeight > window.innerHeight ? 0 : r.top + r.bottom - window.innerHeight]; }); assert.ok(off.every((v) => Math.abs(v) < 2), `가운데 아님 ${size.width} ${off}`); } // 안내 글이 떠 있어도 가운데
  if (OUT) { await before.screenshot({ path: `${OUT}/gate.png` }); await before.setViewportSize({ width: 375, height: 640 }); await before.screenshot({ path: `${OUT}/gate-375.png` }); await before.setViewportSize({ width: 1280, height: 900 }); }
  await before.click('#gateLogin'); await filled(before); assert.ok(await before.isHidden('#gate')); assert.ok(await before.isVisible('#sheet svg')); await before.close(); // 로그인된 창이 없으면 로그인한 뒤에 채움
  await setup(page);
  const app = await press(); await filled(app); await app.waitForFunction(() => document.getElementById('login').textContent === '로그아웃' && /^\d{4}-0001$/.test(document.getElementById('certNo').value));
  assert.equal(await app.inputValue('[name=church]'), '시험교회'); await app.waitForSelector('.hit'); assert.match(await app.textContent('#notice'), /칸을 채웠습니다/);
  assert.equal(await app.evaluate(() => window.__scopes), undefined); // 로그인 창을 다시 띄우지 않음
  assert.deepEqual(await app.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
  await page.click('#login'); await app.waitForFunction(() => document.getElementById('login')?.textContent === '구글 로그인' && document.querySelector('[name=church]')?.value === '');
  await page.waitForTimeout(900); for (const p of [page, app]) { assert.ok(await p.isVisible('#gateLogin')); assert.ok(await p.isHidden('header')); }
  assert.deepEqual(errors, []); await ctx.close();
});

test('게시판 목록에서 북마크를 누르면 신청 글이 모두 신청함에 들어오고, 발급하면 목록에서 빠짐', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page);
  const root = `http://127.0.0.1:${server.address().port}/board_TEST`;
  let edited = '시험교회'; const post = (i) => `<div class="rd"><div class="rd_hd"><h1>신청합니다</h1>${i === '5' ? `<span title="2027.01.05 오후 3:07"><b class="date">Jan 05, 2027</b></span>` : `<span class="date m_no">2027.01.0${i} 14:2${i}</span>`}</div><table class="et_vars"><tr><th>신청인</th><td>신청${i} 목사</td></tr><tr><th>노회명</th><td>가나노회</td></tr><tr><th>교회명</th><td>${edited}</td></tr><tr><th>대표자성명</th><td>홍길동 목사</td></tr><tr><th>직위</th><td>위임목사</td></tr><tr><th>신청증명서</th><td>소속</td></tr><tr><th>생년월일</th><td>80.1.01</td></tr></table><div class="xe_content"><p>빨리 부탁합니다</p></div><div class="fdb_lst"><span class="date">2027.01.09 09:09</span><div class="xe_content">교회명 : 댓글교회</div></div></div>`;
  let shown = [3, 2, 1]; const list = () => `<table class="bd_lst"><tr class="notice"><td><a href="/board_TEST/900001">공지</a></td></tr>${shown.map((i) => `<tr><td class="no">${700 + i}</td><td class="title"><a href="/board_TEST/10000${i}">신청합니다 ${i}</a>${i === 3 ? '<a class="replyNum" href="/board_TEST/100003#comment">1</a>' : ''}</td><td class="time">2027.01.0${i}</td></tr>`).join('')}</table>`;
  await ctx.route(`${root}**`, (r) => { const n = r.request().url().match(/10000(\d)/)?.[1]; if (n) read.push(n); return n === '2' && bad ? r.fulfill({ status: 500 }) : r.fulfill({ contentType: 'text/html; charset=utf-8', body: n ? post(n) : list() }); });
  const code = decodeURIComponent((await page.getAttribute('#bookmarklet', 'href')).slice(11));
  await quick(ctx); let bad = true; const read = [];
  const press = async (u) => { const board = await ctx.newPage(); await board.goto(u); const [app] = await Promise.all([ctx.waitForEvent('page'), board.evaluate((c) => { (0, eval)(c); }, code)]); return app; };
  const say = (w, t) => w.waitForFunction((x) => new RegExp(x).test(document.getElementById('notice').textContent), t); const ready = (w) => w.waitForFunction(() => document.getElementById('login').textContent === '로그아웃' && !document.body.style.cursor);
  const app = await press(root); await say(app, '제목 3건을 가져왔습니다. 새 글은 3건입니다. 읽을 글을 체크'); await ready(app); assert.deepEqual(read, []); // 제목만 가져올 때는 홈페이지에 접속하지 않음
  assert.match(await app.textContent('#inboxRows tr >> nth=0'), /2027.01.03게시판 703번신청합니다 3읽기 전 \(댓글 있음\)글 읽어 오기/); if (OUT) await app.screenshot({ path: `${OUT}/inbox-unread.png` });
  await app.check('#inboxPick'); await app.click('#inboxRead'); await say(app, '오류 500\\) 바로 멈췄습니다. 1건은 읽었'); assert.deepEqual(read, ['3', '2']);
  assert.match(await app.textContent('#inboxRows tr >> nth=0'), /2027.01.03 14:23게시판 703번신청합니다신청3 목사시험교회홍길동소속새 신청/);
  if (OUT) await app.screenshot({ path: `${OUT}/inbox.png` });
  app.on('dialog', (d) => d.accept());
  await app.click('#inboxRows >> text=이 신청으로 만들기 >> nth=0'); assert.equal(await app.textContent('#applyWhen'), '게시판에 신청한 때: 2027.01.03 14:23'); if (OUT) await app.screenshot({ path: `${OUT}/when.png` }); assert.equal(await app.inputValue('[name=role]'), '담임목사'); await app.click('.hit >> nth=0'); // 생년월일만 있어도 1을 넣어 발급
  await app.click('#approve'); await idle(app, /1건을 발급/); assert.equal(g.ledger[1][16], `${root}/100003`);
  if (OUT) await (await app.$('#result')).screenshot({ path: `${OUT}/finish.png` }); await app.click('#finish'); await idle(app, /2027-\d{4}호 발급을 마쳤습니다/); assert.ok(await app.isVisible('#tab-inbox')); // 완료: 칸을 비우고 신청함으로
  assert.deepEqual(await app.evaluate(() => [...['church', 'name', 'rrn'].map((k) => document.querySelector(`[name=${k}]`).value), ...['applyText', 'applyWhen', 'result'].map((k) => document.getElementById(k).value ?? document.getElementById(k).textContent)]), ['', '', '', '', '', '']);
  await app.waitForFunction(() => /발급 완료/.test(document.getElementById('inboxRows').textContent)); if (OUT) await app.screenshot({ path: `${OUT}/inbox.png` });
  // 다시 불러와도 앞의 신청이 남고 같은 글은 겹치지 않음. 창을 새로 열어도 남음
  const saved = () => JSON.parse(g.files.find((f) => f.appProperties?.kosinCert === 'inbox-board').data.toString()).map((x) => x.source.slice(-1) + (x.text ? '' : '?'));
  await app.waitForFunction(() => !document.body.style.cursor); assert.deepEqual(saved(), ['3', '2?', '1?']);
  const again = async (ids, t) => { shown = ids; bad = false; read.length = 0; const w = await press(root); await say(w, t); await ready(w); return w; };
  const two = await again([4, 3, 2, 1], '제목 4건'); two.on('dialog', (d) => d.accept()); await two.waitForFunction(() => document.querySelectorAll('#inboxRows tr').length === 4); assert.match(await two.textContent('#inboxRows tr >> nth=1'), /2027.01.03 14:23.*발급 완료/); // 목록에는 날짜만 있어도 읽은 시각은 남음
  await two.check('#inboxPick'); assert.match(await two.textContent('#inboxRead'), /3건/); await two.click('#inboxRead'); await say(two, '글 3건을 읽었습니다'); assert.deepEqual(read, ['4', '2', '1']); await two.waitForFunction(() => !/읽기 전/.test(document.getElementById('inboxRows').textContent)); await two.uncheck('#inboxPick').catch(() => {});
  await two.reload(); await ready(two); await two.click('[data-tab=inbox]'); await two.waitForFunction(() => document.querySelectorAll('#inboxRows tr').length === 4 && !/읽기 전/.test(document.getElementById('inboxRows').textContent)); assert.deepEqual(saved(), ['4', '3', '2', '1']);
  // 골라서 한꺼번에 지우기: 보이는 것만 지워지고, 지운 글은 다시 들어오지 않음
  assert.ok(await two.isDisabled('#inboxDelete')); await two.check('#inboxPick'); assert.match(await two.textContent('#inboxDelete'), /4건/);
  await two.check('#inboxNew'); assert.match(await two.textContent('#inboxDelete'), /3건/); if (OUT) await two.screenshot({ path: `${OUT}/inbox-pick.png` });
  await two.click('#inboxDelete'); await idle(two, /3건을 휴지통으로 옮겼/); await two.uncheck('#inboxNew'); assert.match(await two.textContent('#inboxRows'), /발급 완료/); assert.deepEqual(saved(), ['3']);
  // 신청자가 글을 고친 경우: 다시 읽으면 한 줄 그대로 새 내용이 되고, 발급 기록은 이어짐
  edited = '고친교회'; const re = await again([4, 3, 2, 1], '제목 1건을 가져왔습니다. 새로 올라온 글은 없'); await re.click('#inboxRows >> text=다시 읽기'); await say(re, '1건은 신청 내용이 바뀌어'); assert.deepEqual(read, ['3']); assert.deepEqual(saved(), ['3']);
  assert.match(await re.textContent('#inboxRows tr'), /고친교회홍길동소속발급 완료 \(\d\d\.\d\d 내용 바뀜\)/); for (let i = 0; i < 50 && !/고친교회/.test(g.files.find((f) => f.appProperties?.kosinCert === 'inbox-board').data.toString()); i += 1) await re.waitForTimeout(50); await re.close(); await two.click('#inboxReload'); await two.waitForFunction(() => /고친교회/.test(document.getElementById('inboxRows').textContent) && !document.body.style.cursor);
  await two.waitForFunction(() => !document.body.style.cursor); await two.click('#inboxRows >> text=이 신청으로 만들기'); assert.match(await two.textContent('#doneChangedAt'), /발급한 뒤에 신청 글이 바뀌었습니다/); await two.click('#doneChangedAt'); assert.match(await two.textContent('#doneChangedText'), /고친교회/); assert.ok(await two.isVisible('#doneChangedText')); await two.click('#doneDialog [value=cancel]');
  // 휴지통: 되돌리기, 완전히 지우기
  const bin = () => JSON.parse(g.files.find((f) => f.appProperties?.kosinCert === 'inbox-trash').data.toString()).map((x) => x.source.slice(-1));
  assert.deepEqual(bin(), ['4', '2', '1']); assert.match(await two.textContent('#inboxTrashText'), /\(3\)/); await two.check('#inboxTrash'); assert.equal(await two.locator('#inboxRows tr').count(), 3); assert.ok(await two.isHidden('#inboxRead')); if (OUT) await two.screenshot({ path: `${OUT}/trash.png` });
  await two.check('#inboxPick'); await two.click('#inboxRestore'); await idle(two, /3건을 신청함으로 되돌렸/); assert.deepEqual(bin(), []); assert.deepEqual(saved(), ['4', '3', '2', '1']);
  await two.uncheck('#inboxTrash'); assert.equal(await two.locator('#inboxRows tr').count(), 4); assert.doesNotMatch(await two.textContent('#inboxRows'), /읽기 전/);
  for (const k of [4, 2, 1]) { await two.click('#inboxRows tr:has-text("70' + k + '번") >> text=지우기'); await two.waitForFunction((n) => document.querySelectorAll('#inboxRows tr').length === n, { 4: 3, 2: 2, 1: 1 }[k]); await two.waitForFunction(() => !document.body.style.cursor); }
  await two.check('#inboxTrash'); await two.click('#inboxRows tr:has-text("701번") >> text=완전히 지우기'); await idle(two, /완전히 지웠/); assert.deepEqual(bin(), ['2', '4']); assert.match(await two.textContent('#inboxForget'), /1건/); await two.click('#inboxForget'); await idle(two, /다시 들어옵니다/); assert.ok(await two.isHidden('#inboxForget')); await two.uncheck('#inboxTrash'); assert.deepEqual(saved(), ['3']);
  const three = await again([5, 4, 3], '제목 2건'); await three.waitForFunction(() => document.querySelectorAll('#inboxRows tr').length === 2); assert.deepEqual(saved(), ['5?', '3']); await three.click('#inboxRows >> text=글 읽어 오기'); await say(three, '글 1건을 읽었습니다'); assert.match(await three.textContent('#inboxRows tr >> nth=0'), /2027.01.05 15:07/); assert.deepEqual(read, ['5']);
  const four = await again([5, 4, 3], '새로 올라온 글은 없습니다'); assert.deepEqual(read, []); assert.deepEqual(saved(), ['5', '3']);
  for (const w of [two, three, four, app]) await w.close();
  const single = await press(`${root}/100001`); await single.waitForFunction(() => document.querySelector('[name=church]')?.value === '고친교회'); assert.equal(await single.textContent('#applyWhen'), '게시판에 신청한 때: 2027.01.01 14:21'); // 글 하나, 댓글은 읽지 않음
  assert.deepEqual(errors, []); await ctx.close();
});

test('전에 발급한 분은 발급대장의 가린 번호가 채워지고, 다른 사람과 섞이지 않음', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page);
  const add = (n, church, pres, name, rrn, state = '발급') => { const r = Array(19).fill(''); Object.assign(r, { 0: `2027-${n}`, 3: church, 4: pres, 5: name, 6: rrn, 11: state, 18: `u${n}` }); g.ledger.push(r); };
  add('0001', '시험교회', '가나노회', '홍길동', '800101-1******'); add('0002', '시험교회', '가나노회', '홍길동', '800101-2******'); add('0003', '시험교회', '가나노회', '홍길동', '900909-1******', '취소');
  add('0004', '둘교회', '가나노회', '김둘', '700101-1******'); add('0005', '둘교회', '가나노회', '김둘', '750505-1******');
  await page.reload(); await page.click('#gateLogin'); await page.waitForFunction(() => document.getElementById('login').textContent === '로그아웃' && !document.body.style.cursor);
  await page.click('[data-tab=make]');
  const has = (v, hint) => page.waitForFunction(([x, h]) => document.querySelector('[name=rrn]').value === x && new RegExp(h).test(document.getElementById('rrnHint').textContent), [v, hint]);
  const put = async (o) => { for (const [k, v] of Object.entries(o)) await page.fill(`[name=${k}]`, v); await page.press('[name=name]', 'Tab'); };
  await put({ church: '시험교회', presbytery: '가나노회', name: '홍길동' }); await has('8001012', '2027-0002호'); // 가장 새 기록, 취소한 것은 빼고
  await put({ presbytery: '다라노회' }); await has('', '교회나 노회가 다른'); // 노회가 다르면 다른 교회이므로 고르게만 함
  await page.click('#rrnPick .hit'); await has('8001012', '고르셨습니다');
  await put({ presbytery: '가나노회', church: '둘교회', name: '김둘' }); await has('', '둘 이상'); assert.equal(await page.locator('#rrnPick .hit').count(), 2);
  await page.click('#rrnPick .hit >> text=700101'); await has('7001011', '2027-0004호'); await put({ name: '김둘없음' }); await has('', '찾지 못했습니다.*보관함을 만들고'); await put({ name: '김둘' }); await has('', '둘 이상');
  await page.fill('[name=rrn]', '750505'); await page.press('[name=rrn]', 'Tab'); await put({}); await page.fill('[name=purpose]', '은행'); await has('7505051', '2027-0005호');
  await page.click('#reset'); await put({ name: '홍길동' }); await page.fill('[name=rrn]', '850505'); await page.press('[name=rrn]', 'Tab'); await put({ church: '시험교회' }); await has('8505051', '1을 넣었'); // 생년월일이 다른 동명이인
  await page.click('#reset'); await put({ name: '홍길동' }); await page.fill('[name=rrn]', '8001011'); await put({ church: '시험교회' }); await page.waitForTimeout(500); await has('8001011', '^$'); // 직접 적은 번호는 그대로
  await page.fill('#applyText', '교회명 : 시험교회\n성명 : 홍길동\n생년월일 : 80.1.1'); await page.click('#readApply'); await has('8001012', '2027-0002호');
  assert.deepEqual(errors, []); await ctx.close();
});

test('전체 번호는 암호화한 보관함에만 저장하고, 뒷자리를 불러오며, 예전 대장을 가져옴', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page);
  const pw = 'test-pass-1';
  await page.fill('#vaultNew', pw); await page.fill('#vaultNew2', 'other-pass'); await page.click('#vaultCreate'); await idle(page, /서로 다릅니다/);
  await page.fill('#vaultNew2', pw); await page.click('#vaultCreate'); await idle(page, /만들었습니다/);
  // 예전 대장: 해마다 탭, 제목 줄 위치가 다르고 번호 모양이 섞여 있음
  const old = await page.evaluate(() => {
    const X = window.XLSX; const wb = X.utils.book_new(); const h = ['번  호 ', '노  회', '교  회', '대 표 자', '주 민 번 호', '증 명 종 류'];
    const add = (n, rows) => X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), n);
    add('2025년증명', [h, [1, '가나', '옛교회', '김 옛 목사', '700101-1111111', '소속'], [2, '가나', '시험', '박둘', '750505-1', '소속']]);
    add('2026년증명', [[''], ['표'], h, [1, '가나', '시험', '김옛', '700101-1', '소속'], [2, '가나', '시험', '이둘', '800202-2222222', '소속'], [3, '다라', '시험', '이둘', '900909-1333333', '소속'], [4, '가나', '시험', '틀림', '999999-1', '소속']]);
    add('26주소록', [['교회/직분', '이름', '노회'], ['시험', '아무', '가나']]);
    return [...new Uint8Array(X.write(wb, { type: 'array', bookType: 'xlsx' }))];
  });
  await page.setInputFiles('#vaultImport', { name: 'old.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(old) }); await idle(page, /4명을 읽어 새로 4명.*전체 번호가 있는 분은 3명/);
  await fill(page); await page.check('#useFull'); await page.waitForFunction(() => /보관된 번호가 없습니다/.test(document.getElementById('vaultBox').textContent));
  await page.fill('#rrnFull', '1234567'); await page.click('#approve'); await idle(page, /발급했습니다[\s\S]*보관함에 저장했습니다/);
  // 드라이브 어디에도 풀린 번호, 이름, 비밀번호가 없음
  const vault = g.files.filter((f) => f.appProperties?.kosinCert === 'vault'); assert.equal(vault.length, 1);
  assert.doesNotMatch(vault[0].data.toString(), /1234567|1111111|이둘|시험/); assert.doesNotMatch(JSON.stringify(g.ledger), /1234567|1111111/);
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  // 새로 연 창: 로그인만 하면 저절로 열림. 브라우저에는 꺼낼 수 없는 열쇠만 있음
  const again = async () => { await page.reload(); await page.click('#gateLogin'); await page.waitForFunction(() => document.getElementById('login').textContent === '로그아웃' && !document.body.style.cursor); await page.click('[data-tab=settings]'); return page.textContent('#stateVault'); };
  const kept = () => page.evaluate(() => new Promise((ok) => { const o = indexedDB.open('kosin-cert', 1); o.onsuccess = () => { const r = o.result.transaction('key').objectStore('key').getAll(); r.onsuccess = () => { o.result.close(); ok(r.result.map((x) => [Object.keys(x).sort().join(), x.key.extractable])); }; }; }));
  assert.match(await again(), /열려 있습니다. 5명/); assert.deepEqual(await kept(), [['key,salt', false]]); if (OUT) await page.locator('#vaultPanel').screenshot({ path: `${OUT}/vault-open.png` });
  const real = vault[0].data; vault[0].data = Buffer.from(JSON.stringify({ ...JSON.parse(real), salt: 'AAAA' })); assert.match(await again(), /잠겨 있습니다/); vault[0].data = real; // 다른 보관함이면 기억한 열쇠를 쓰지 않음
  assert.match(await again(), /열려 있습니다/); await page.click('#vaultPanel button >> text=잠그기'); await idle(page, /잠갔습니다/); assert.deepEqual(await kept(), []); assert.match(await again(), /잠겨 있습니다/); // 잠그면 다시 비밀번호를 물음
  // 생년월일이 없는 신청: 보관함이 잠겨 있으면 그 자리에서 열어 예전 대장에서 채움
  const level = (id) => page.evaluate((x) => { const i = document.getElementById(x); const [a, b] = [i, i.closest('.unlock').querySelector('button')].map((e) => e.getBoundingClientRect()); return Math.abs(a.top - b.top) < 1 && Math.abs(a.bottom - b.bottom) < 1 && b.left > a.right; }, id);
  await page.click('[data-tab=settings]'); assert.ok(await level('vaultPw2')); // 비밀번호 칸과 「열기」가 나란함
  await page.click('[data-tab=make]'); await page.fill('#applyText', '교회명 : 시험교회\n노회명 : 가나노회\n대표자성명 : 김옛 목사\n신청증명서 : 소속'); await page.click('#readApply'); await page.waitForSelector('#vaultPw3'); assert.ok(await level('vaultPw3'));
  assert.match(await page.textContent('#rrnHint'), /생년월일이 없고.*보관함을 열면/); await page.fill('#vaultPw3', pw); await page.press('#vaultPw3', 'Enter');
  await page.waitForFunction(() => document.querySelector('[name=rrn]').value === '7001011' && /보관함\(시험\) 기록/.test(document.getElementById('rrnHint').textContent));
  await page.click('[data-tab=settings]'); await page.click('#vaultPanel button >> text=잠그기'); await idle(page, /잠갔습니다/);
  await fill(page); await page.check('#useFull'); assert.ok(await level('vaultPw')); await page.fill('#vaultPw', 'wrong-pass'); await page.press('#vaultPw', 'Enter'); await idle(page, /맞지 않습니다/);
  await page.fill('#vaultPw', pw); await page.press('#vaultPw', 'Enter');
  const back = (v) => page.waitForFunction((x) => document.getElementById('rrnFull').value === x, v);
  await back('1234567'); if (OUT) await page.screenshot({ path: `${OUT}/vault.png`, fullPage: true });
  await page.fill('[name=name]', '이둘'); await page.click('#approve'); await idle(page, /뒷자리 7자리를/); await back(''); // 이름만 바꾸면 앞사람 번호를 바로 비움
  await page.fill('[name=rrn]', ''); await page.fill('[name=presbytery]', ''); await page.waitForFunction(() => document.querySelectorAll('#vaultBox .hit').length === 2); // 같은 이름이 둘이면 고르게 함
  await page.click('#vaultBox .hit >> text=900909'); await back('1333333'); assert.equal(await page.inputValue('[name=rrn]'), '9009091');
  await page.fill('[name=name]', '김옛'); await page.fill('[name=rrn]', '700101'); await page.press('[name=rrn]', 'Tab'); await back('1111111'); // 옛 해의 전체 번호와 새 해의 교회
  await page.click('[data-tab=settings]'); await page.fill('#vaultQuery', '이둘');
  await page.click('#vaultHits button >> nth=0'); await idle(page, /지웠습니다/); await page.fill('#vaultQuery', '이둘'); assert.equal(await page.locator('#vaultHits button').count(), 1);
  assert.deepEqual(errors, []); await ctx.close();
});

test('게시판은 지금 쪽만 하나씩 읽고, 받는 방법을 구분하며, 신청함에 좌우 스크롤이 없음', async () => {
  const { ctx, page, errors } = await open(); await page.click('#gateLogin'); await page.waitForSelector('#gate', { state: 'hidden' });
  const root = `http://127.0.0.1:${server.address().port}/board_TEST`; const how = ['PDF파일(사본)', 'PDF파일(이메일)(사본)', 'PDF파일(게시판댓글)(사본)', '우편(원본), PDF파일(이메일)(사본)']; const asked = []; let now = 0; let most = 0; await quick(ctx);
  const row = (n) => `<tr><td>${n + 20000}</td><td class="title"><a href="/board_TEST/${n}?page=9">신청 ${n}</a></td><td class="time" title="${n % 2 ? '09:05' : ''}">2027.01.01</td></tr>`;
  await ctx.route(`${root}**`, (r) => {
    const u = new URL(r.request().url()); const n = Number(u.pathname.split('/')[2]); const html = (body) => r.fulfill({ contentType: 'text/html; charset=utf-8', body });
    if (n) { now += 1; most = Math.max(most, now); setTimeout(() => { now -= 1; }, 15); } if (n) return html(`<table class="et_vars"><tr><th>신청인</th><td>아무개${n} 목사</td></tr><tr><th>교회명</th><td>이름이아주아주긴시험교회와공백없는이름${n}</td></tr><tr><th>대표자성명</th><td>홍길동</td></tr><tr><th>신청증명서</th><td>소속, 재직, 대표자, 직인</td></tr><tr><th>${n % 2 ? '수신방법' : '처음 보는 칸'}</th><td>${how[n % 4]}</td></tr><tr><th>이메일</th><td>a@example.com</td></tr></table>`);
    const p = Math.min(Number(u.searchParams.get('page')) || 1, 3); asked.push(p); // 실제 게시판처럼 마지막 쪽을 넘으면 마지막 쪽을 보여 줌
    return html(`<table class="bd_lst">${Array.from({ length: p === 3 ? 5 : 20 }, (_, i) => row(1000 * (5 - p) + 19 - i)).join('')}</table><a href="${root}?page=2">2</a>`);
  });
  const code = decodeURIComponent((await page.getAttribute('#bookmarklet', 'href')).slice(11));
  const board = await ctx.newPage(); await board.goto(root); const [app] = await Promise.all([ctx.waitForEvent('page'), board.evaluate((c) => { (0, eval)(c); }, code)]);
  await app.waitForFunction(() => /제목 20건을 가져왔습니다/.test(document.getElementById('notice').textContent)); assert.equal(most, 0); await app.check('#inboxPick'); assert.match(await app.textContent('#inboxRead'), /10건/); await app.click('#inboxRead'); await app.waitForFunction(() => /글 10건을 읽었습니다. 한 번에 10건까지/.test(document.getElementById('notice').textContent)); assert.equal(await app.locator('#inboxRows tr').count(), 20); assert.deepEqual(asked, [1]); assert.equal(most, 1);
  assert.deepEqual(await app.evaluate(() => [...document.querySelectorAll('#inboxRows tr')].slice(0, 4).map((r) => r.cells[7].textContent)), ['우편, 이메일', '게시판', '이메일', '게시판']);
  assert.equal(await app.textContent('#inboxRows tr:first-child td:nth-child(2)'), '게시판 24019번'); assert.equal(await app.textContent('#inboxRows tr:first-child td:first-child'), '2027.01.01 09:05'); assert.equal(await app.textContent('#inboxRows tr:nth-child(2) td:first-child'), '2027.01.01');
  // 순서: 오름차순으로 바꾸면 오래된 글이 위로 오고, 직접 넣은 신청은 넣은 때에 맞는 자리에 들어가며, 새로 연 창에서도 그대로
  const firstNo = () => app.evaluate(() => [...document.querySelectorAll('#inboxRows tr')].map((r) => r.cells[1].textContent)); const down = await firstNo();
  await app.click('#manualAdd'); await app.fill('[name=m-church]', '오늘교회'); await app.fill('[name=m-name]', '아무개'); await app.click('#manualSave'); await idle(app, /넣었습니다|저장했습니다/); const mine = (await firstNo())[0]; assert.match(mine, /전화|카톡|메모/); assert.deepEqual((await firstNo()).slice(1), down);
  await app.selectOption('#inboxOrder', 'asc'); assert.deepEqual(await firstNo(), [...down].reverse().concat(mine)); if (OUT) await app.screenshot({ path: `${OUT}/order.png` });
  await page.click('[data-tab=make]'); await page.reload(); await page.waitForSelector('#gate', { state: 'hidden' }); await page.click('[data-tab=inbox]'); await page.waitForFunction(() => document.querySelectorAll('#inboxRows tr').length === 21 && !document.body.style.cursor); assert.equal(await page.inputValue('#inboxOrder'), 'asc'); assert.match(await page.textContent('#inboxRows tr:first-child'), /24000번/);
  await app.selectOption('#inboxOrder', 'desc'); assert.deepEqual(await firstNo(), [mine, ...down]);
  for (const width of [1280, 1000, 821, 700, 375]) {
    await app.setViewportSize({ width, height: 700 }); assert.ok(await app.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.querySelector('#tab-inbox .scroll').scrollWidth <= document.querySelector('#tab-inbox .scroll').clientWidth + 1), `가로 넘침 ${width}`);
    if (OUT && [1000, 375].includes(width)) await app.screenshot({ path: `${OUT}/inbox-${width}.png` });
  }
  assert.deepEqual(errors, []); await ctx.close();
});

test('제목과 본문의 신청인을 따로 읽고(없으면 작성자), 교회나 성명이 없으면 신청인으로 주소록에서 찾음', async () => {
  const { ctx, page, errors } = await open(); await setup(page); await quick(ctx);
  const root = `http://127.0.0.1:${server.address().port}/board_TEST`; const head = (t, side) => `<div class="rd"><div class="rd_hd"><div class="board"><div class="top_area"><span class="date">2027.01.02 10:00</span><h1><a href="#">${t}</a></h1></div><div class="btm_area">${side}</div></div></div>`;
  const P = { 1: head('소속증명서 부탁드립니다', '<div class="side"> 그늘나무 <a href="#">아이피</a></div>') + '<table class="et_vars"><tr><th>신청인</th><td>홍길동 목사</td></tr><tr><th>받는사람</th><td>우편담당</td></tr><tr><th>신청증명서</th><td>소속</td></tr></table><div class="fdb_lst"><span class="nick_name">댓글쓴이</span></div></div>',
    2: head('시험교회 재직증명', '<div class="side"><a class="member_77">그늘나무</a></div>').replace('<span class="date">2027.01.02 10:00</span>', '') + '<ul class="info"><li>조회 3</li><li>27-01-02 (토) 오후 3:07</li></ul>' + '<table class="et_vars"><tr><th>신청인</th><td>박간사</td></tr><tr><th>신청증명서</th><td>재직</td></tr></table></div>',
    3: head('문의', '<div class="side">모르는이</div>').replace(' 10:00', '') + '<table class="et_vars"><tr><th>신청증명서</th><td>소속</td></tr></table></div><div class="comment"><span class="date">2027.01.02 23:59</span></div><p>2027.01.02 22:22</p>' };
  await ctx.route(`${root}**`, (r) => { const n = r.request().url().match(/10000(\d)/)?.[1]; return r.fulfill({ contentType: 'text/html; charset=utf-8', body: n ? P[n] : `<table class="bd_lst"><thead><tr><th>번호</th><th>제목</th><th>글쓴이</th><th>날짜</th></tr></thead><tbody>${[3, 2, 1].map((i) => `<tr><td>${i}</td><td class="title"><a href="/board_TEST/10000${i}">목록제목${i}</a></td><td>글쓴이${i}</td><td class="time">2027.01.02</td></tr>`).join('')}</tbody></table>` }); });
  const code = decodeURIComponent((await page.getAttribute('#bookmarklet', 'href')).slice(11)); const board = await ctx.newPage(); await board.goto(root); const [app] = await Promise.all([ctx.waitForEvent('page'), board.evaluate((c) => { (0, eval)(c); }, code)]);
  const row = (i) => app.evaluate((n) => [...document.querySelectorAll('#inboxRows tr')][n].innerText.split(/\t|\n/).map((s) => s.trim()).filter(Boolean), i); const say = (t) => app.waitForFunction((x) => new RegExp(x).test(document.getElementById('notice').textContent) && !document.body.style.cursor, t);
  await say('제목 3건'); assert.deepEqual((await row(0)).slice(1, 4), ['게시판 3번', '목록제목3', '글쓴이3작성자']);
  await app.waitForFunction(() => document.getElementById('login').textContent === '로그아웃' && !document.body.style.cursor); await app.check('#inboxPick'); await app.click('#inboxRead'); await say('글 3건을 읽었습니다.*1건은 글에서 신청한 시각을 찾지 못했습니다'); assert.deepEqual([(await row(0))[0], (await row(1))[0], (await row(2))[0]], ['2027.01.02', '2027.01.02 15:07', '2027.01.02 10:00']);
  assert.deepEqual((await row(2)).slice(1, 7), ['게시판 1번', '소속증명서 부탁드립니다', '홍길동 목사', '시험교회추정', '홍길동추정', '소속']); assert.deepEqual((await row(1)).slice(2, 6), ['시험교회 재직증명', '박간사', '시험교회추정', '홍길동추정']); assert.deepEqual((await row(0)).slice(2, 5), ['문의', '모르는이작성자', '소속']);
  if (OUT) await app.screenshot({ path: `${OUT}/who-inbox.png` }); app.on('dialog', (d) => d.accept());
  await app.click('#inboxRows tr:nth-child(3) >> text=이 신청으로 만들기'); assert.match(await app.textContent('#whoBox'), /교회와 성명 정보가 없어 신청인 「홍길동 목사」.*주소록에서 찾아/); for (const [k, v] of Object.entries({ church: '시험교회', name: '홍길동', presbytery: '가나', churchAddr: '가나시 시험로 1' })) assert.equal(await app.inputValue(`[name=${k}]`), v, k);
  if (OUT) await app.screenshot({ path: `${OUT}/who.png` });
  await app.click('[data-tab=inbox]'); await app.click('#inboxRows tr:nth-child(1) >> text=이 신청으로 만들기'); assert.match(await app.textContent('#whoBox'), /찾지 못했습니다/); assert.equal(await app.inputValue('[name=church]'), '');
  await app.click('#reset'); assert.ok(await app.isHidden('#whoBox'));
  assert.deepEqual(errors, []); await ctx.close();
});

test('읽기가 멈추면 알려 주고, 취소한 뒤 남은 글부터 이어서 읽음', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page); await quick(ctx);
  await ctx.route('**/js/app.js', async (r) => { const q = await r.fetch(); await r.fulfill({ response: q, body: (await q.text()).replace('TICK = 1000', 'TICK = 60') }); });
  const root = `http://127.0.0.1:${server.address().port}/board_TEST`; const read = []; let hang = true;
  await ctx.route(`${root}**`, (r) => {
    const n = r.request().url().match(/10000(\d)/)?.[1]; if (n) read.push(n); if (n === '2' && hang) return undefined; // 대답 없는 글
    return r.fulfill({ contentType: 'text/html; charset=utf-8', body: n ? `<table class="et_vars"><tr><th>교회명</th><td>시험교회${n}</td></tr></table>` : `<table class="bd_lst">${[3, 2, 1].map((i) => `<tr><td class="no">${i}</td><td class="title"><a href="/board_TEST/10000${i}">신청 ${i}</a></td><td class="time">2027.01.01</td></tr>`).join('')}</table>` });
  });
  const code = decodeURIComponent((await page.getAttribute('#bookmarklet', 'href')).slice(11)); const board = await ctx.newPage(); await board.goto(root); await board.click('td.no >> nth=0'); const asks = []; board.on('dialog', (d) => { asks.push(d.type()); d.accept(); });
  const press = () => board.evaluate((c) => { (0, eval)(c); }, code); const [app] = await Promise.all([ctx.waitForEvent('page'), press()]);
  const say = (t) => app.waitForFunction((x) => new RegExp(x).test(document.getElementById('notice').textContent), t); const saved = () => JSON.parse(g.files.find((f) => f.appProperties?.kosinCert === 'inbox-board')?.data.toString() || '[]').filter((x) => x.text).length;
  await say('제목 3건'); await app.waitForFunction(() => document.getElementById('login').textContent === '로그아웃' && !document.body.style.cursor); assert.ok(await app.isHidden('#inboxStop'));
  await app.check('#inboxPick'); await app.click('#inboxRead'); await app.waitForFunction(() => /\(1\/3\)/.test(document.getElementById('inboxRead').textContent));
  await app.waitForTimeout(1200); assert.ok(await app.isVisible('#inboxStop')); assert.match(await app.textContent('#readCount'), /3건 가운데 1건/); await app.keyboard.press('Escape'); assert.ok(await app.isVisible('#readDialog')); assert.ok(await app.evaluate(() => { const r = document.querySelector('[data-tab=make]').getBoundingClientRect(); return document.elementFromPoint(r.x + 5, r.y + 5).id === 'readDialog'; })); assert.equal(saved(), 1); // 느린 것은 멈춘 것으로 보지 않고, 읽은 글은 바로 저장함
  if (OUT) await app.screenshot({ path: `${OUT}/reading.png` });
  await app.click('#inboxStop'); await say('읽기를 취소했습니다. 3건 가운데 1건'); assert.ok(await app.isHidden('#inboxStop')); assert.match(await app.textContent('#inboxRead'), /2건 읽어 오기/); if (OUT) await app.screenshot({ path: `${OUT}/stopped.png` });
  hang = false; await app.click('#inboxRead'); await say('글 2건을 읽었습니다'); assert.deepEqual(read, ['3', '2', '2', '1']); // 읽은 글은 다시 읽지 않음
  // 읽는 도중에 게시판 창이 다른 화면으로 넘어간 경우
  hang = true; await app.click('#inboxRows tr:has-text("게시판 2번") >> text=다시 읽기'); await app.waitForTimeout(300); await board.evaluate(() => { location.href = 'about:blank'; }); await say('게시판 창이 (대답하지 않아|닫혀서) 읽기가 멈췄습니다'); assert.deepEqual(asks, ['beforeunload']); assert.ok(await app.isHidden('#inboxStop'));
  await app.click('#inboxRows tr:has-text("게시판 2번") >> text=다시 읽기'); await say('북마크를 다시 눌러');
  hang = false; await board.goto(root); await press(); await say('제목 3건'); await app.click('#inboxRows tr:has-text("게시판 2번") >> text=다시 읽기'); await say('글 1건을 읽었습니다');
  assert.deepEqual(errors, []); await ctx.close();
});

test('전화, 카톡, 메모 신청을 직접 넣고, 고치고, 발급하면 발급 완료가 됨', async () => {
  const { ctx, g, page, errors } = await open(); assert.ok(await page.isHidden('[data-tab=inbox]'));
  await setup(page); await page.click('[data-tab=inbox]'); await page.waitForFunction(() => !document.body.style.cursor);
  const put = async (o) => { for (const [k, v] of Object.entries(o)) await page.fill(`[name=m-${k}]`, v); }; const rows = () => page.locator('#inboxRows tr').allTextContents();
  await page.click('#manualAdd'); await page.click('#manualSave'); assert.match(await page.textContent('#manualError'), /교회나 성명/);
  await put({ church: '시험교회', name: '김전화', rrn: '800101-1234567' }); await page.check('[name=m-types][value=재직]'); await page.check('[name=m-methods][value=우편]'); await page.click('#manualSave'); await idle(page, /신청함에 넣었습니다/);
  // 칸 이름 없이 쓴 카톡 글
  await page.click('#manualAdd'); await page.selectOption('#manualHow', '카톡'); await page.fill('#manualBy', '박간사');
  await page.fill('#manualRaw', '안녕하세요 가나노회 시험교회 홍길동 목사님 소속, 대표자증명서 2부 부탁드립니다\n800101 이고요 hong@example.com 메일로 보내주세요. 010-0000-0000'); await page.click('#manualRead');
  for (const [k, v] of Object.entries({ church: '시험교회', presbytery: '가나노회', name: '홍길동', copies: '2', rrn: '800101', email: 'hong@example.com', tel: '010-0000-0000' })) assert.equal(await page.inputValue(`[name=m-${k}]`), v, k);
  assert.equal(await page.inputValue('[name=m-purpose]'), '기타'); assert.equal(await page.locator('#manualFields .guessed').count(), 2); if (OUT) await page.screenshot({ path: `${OUT}/guess.png` });
  await put({ memo: '급함', purpose: '은행' }); assert.equal(await page.locator('#manualFields .guessed').count(), 1); if (OUT) await page.screenshot({ path: `${OUT}/manual.png` }); await page.click('#manualSave');
  await page.waitForFunction(() => document.querySelectorAll('#inboxRows tr').length === 2);
  assert.match((await rows())[0], /카톡 \(박간사\)시험교회홍길동소속, 대표자이메일새 신청/); assert.match((await rows())[1], /^\d{4}\.\d\d\.\d\d \d\d:\d\d 넣음전화시험교회김전화재직우편새 신청/);
  assert.doesNotMatch(g.files.find((f) => f.appProperties?.kosinCert === 'inbox-manual').data.toString(), /234567/);
  await page.click('#inboxRows >> text=고치기 >> nth=0'); assert.equal(await page.inputValue('[name=m-memo]'), '급함'); await put({ church: '시험제일교회' }); await page.click('#manualSave'); await idle(page, /고쳤습니다/); assert.match((await rows())[0], /시험제일교회/);
  await page.click('#inboxRows >> text=고치기 >> nth=0'); await put({ church: '시험교회' }); await page.click('#manualSave'); await page.waitForFunction(() => !document.getElementById('manualDialog').open);
  // 새로 연 창에도 남아 있음
  await page.reload(); await page.click('#gateLogin'); await page.waitForFunction(() => document.getElementById('login').textContent === '로그아웃' && !document.body.style.cursor);
  await page.click('[data-tab=inbox]'); await page.waitForFunction(() => document.querySelectorAll('#inboxRows tr').length === 2);
  await page.click('#inboxRows >> text=이 신청으로 만들기 >> nth=0'); await page.click('.hit >> nth=0');
  for (const [k, v] of Object.entries({ name: '홍길동', purpose: '은행', copies: '2', email: 'hong@example.com', rrn: '8001011' })) assert.equal(await page.inputValue(`[name=${k}]`), v, k);
  await page.click('#approve'); await idle(page, /2건을 발급/); await page.click('[data-tab=inbox]'); await page.waitForFunction(() => /발급 완료/.test(document.querySelector('#inboxRows tr').textContent) && !document.body.style.cursor);
  // 발급 완료된 신청을 다시 열면 먼저 묻고, 같은 신청으로 새 증명서도 만들 수 있음
  await page.click('#inboxRows tr:first-child >> text=이 신청으로 만들기'); assert.equal(await page.locator('#donePick button').count(), 2); await page.waitForSelector('#doneView canvas'); await page.click('#donePick button >> nth=1'); assert.match(await page.textContent('#doneList'), /0001호 소속증명서/); await page.waitForSelector('#doneView canvas'); await page.setViewportSize({ width: 375, height: 800 }); assert.ok(await page.evaluate(() => { const d = document.getElementById('doneDialog'); return d.scrollWidth <= d.clientWidth + 1; })); if (OUT) await page.screenshot({ path: `${OUT}/done-375.png` }); await page.setViewportSize({ width: 1280, height: 900 }); if (OUT) await page.screenshot({ path: `${OUT}/done-inbox.png` });
  // 이메일로 발급한 것을 갑자기 우편으로: 번호는 그대로, 레터지 없는 PDF와 주소 라벨이 나오고 대장에 우편이 더해짐
  const count = g.ledger.length; assert.ok(!g.files.some((f) => f.appProperties?.kosinCert?.startsWith('print-'))); await page.click('#doneList >> text=우편으로 보내기'); assert.equal(await page.inputValue('[name=post-addr]'), '가나시 시험로 1'); assert.equal(await page.inputValue('[name=post-zip]'), '00000'); if (OUT) await page.screenshot({ path: `${OUT}/done-post.png` });
  await page.fill('[name=post-addr]', ''); await page.click('text=인쇄용 PDF와 주소 라벨 만들기'); assert.match(await page.textContent('#doneList .warn'), /빠진 칸이 있습니다: 주소/); await page.fill('[name=post-addr]', '새주소로 9');
  const [paper] = await Promise.all([page.waitForEvent('download'), page.click('text=인쇄용 PDF와 주소 라벨 만들기')]); assert.match(paper.suggestedFilename(), /^인쇄용_\d{4}-0001.* 외 1건\.pdf$/); await page.waitForSelector('#labelDialog[open]'); assert.match(await page.textContent('#labelView'), /새주소로 9/); await page.click('#labelDialog [value=cancel]'); await idle(page, /우편 완료/);
  const bytes = [...await readFile(await paper.path())]; const [whole, plain] = await page.evaluate(async ([a, b]) => { const { drawPdf } = await import('/js/pdfview.js'); return Promise.all([a, b].map(async (x) => { const c = await drawPdf(new Uint8Array(x), 300); return [...c.getContext('2d').getImageData(3, 3, 1, 1).data.slice(0, 3)].concat([...c.getContext('2d').getImageData(30, 200, 1, 1).data.slice(0, 3)]).join(); })); }, [[...g.files.find((f) => f.appProperties?.kosinCert?.startsWith('cert-')).data], bytes]); assert.notEqual(whole, plain); assert.equal(plain, '255,255,255,255,255,255');
  assert.equal(g.ledger.length, count); assert.ok(g.ledger[1].includes('우편, 이메일')); assert.ok(g.ledger[1].some((v) => /우편: 00000 \| 새주소로 9 \|/.test(v)));
  await page.click('#inboxRows tr:first-child >> text=이 신청으로 만들기');
  await page.click('#doneDialog [value=cancel]'); assert.ok(await page.isVisible('#tab-inbox')); await page.click('[data-tab=make]'); await page.click('#reset'); await page.click('[data-tab=inbox]'); await page.waitForFunction(() => !document.body.style.cursor); await page.click('#inboxRows tr:first-child >> text=이 신청으로 만들기'); await page.click('#doneNew'); assert.ok(await page.isHidden('#doneDialog')); assert.ok(await page.isVisible('#tab-make')); await idle(page, /이미 모두 발급했습니다/); await page.click('[data-tab=inbox]'); await page.waitForFunction(() => !document.body.style.cursor);
  // 한 종류만 남아 있으면 이미 발급한 종류는 빼고 고르고, 같은 분께 같은 종류를 또 발급하려 하면 알려 줌
  const said = []; page.on('dialog', (d) => said.push(d.message())); const back = [...g.ledger.map((r) => [...r])]; g.ledger.find((r) => r[2] === '대표자')[11] = '취소'; await page.click('#inboxReload'); await page.waitForTimeout(50); await page.waitForFunction(() => !document.body.style.cursor);
  await page.click('#inboxRows tr:first-child >> text=이 신청으로 만들기'); assert.equal(await page.locator('#donePick button').count(), 0); await page.click('#doneNew'); await idle(page, /이미 발급한 소속증명서는 빼고/); assert.match(await page.textContent('#sheet svg'), /대\s*표\s*자\s*증\s*명/);
  await page.click('.hit >> nth=0'); await page.click('#types >> text=소속'); await page.click('#approve'); await idle(page, /건을 발급/); assert.match(said.at(-1), /이미 발급한 것이 있습니다\. \d{4}-0001호 소속증명서/); await page.click('#finish'); await idle(page, /발급을 마쳤습니다/); g.ledger.splice(0, g.ledger.length, ...back);
  await page.click('#inboxRows >> text=지우기 >> nth=1'); await page.waitForFunction(() => document.querySelectorAll('#inboxRows tr').length === 1);
  for (const width of [1280, 821, 375]) { await page.setViewportSize({ width, height: 800 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `가로 넘침 ${width}`); }
  assert.deepEqual(errors, []); await ctx.close();
});

test('발급한 뒤 다른 방법을 더 요구하는 경우: 게시판, 이메일, 우편, 팩스의 모든 짝', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page); ctx.setDefaultTimeout(15000);
  const ALL = ['우편', '팩스', '이메일', '게시판']; const snap = {};
  for (const first of ALL) {
    await page.click('[data-tab=make]'); await page.fill('#applyText', APPLY.replace('소속, 대표자', '소속').replace('각 1부', '1부')); await page.click('#readApply'); await page.click('.hit >> nth=0');
    for (const m of ALL) await page.setChecked(`[name=method][value=${m}]`, m === first);
    if (first === '팩스') await page.fill('[name=fax]', '02-000-0001');
    await page.click('#approve'); await idle(page, /1건을 발급/); await page.click('#finish'); await idle(page, /발급을 마쳤습니다/);
  }
  const blue = (b) => page.evaluate(async (x) => { const { drawPdf } = await import('/js/pdfview.js'); const c = await drawPdf(new Uint8Array(x), 300); return c.getContext('2d').getImageData(30, 200, 1, 1).data[0] < 250; }, [...b]);
  const rows = () => page.evaluate(() => [...document.querySelectorAll('#ledgerRows tr')].map((t) => t.textContent));
  // 네 장을 모두 처음 방법으로 보낸 것으로 해 두고, 거기서 하나씩 더 요구함
  ALL.forEach((m, i) => { const r = g.ledger[i + 1]; assert.equal(r[9], m); r[13] = `2027-01-01 10:00 ${m}`; r[11] = '발송'; snap[m] = [...r]; });
  await page.click('[data-tab=ledger]'); await page.waitForFunction(() => document.querySelectorAll('#ledgerRows tr').length === 4 && !document.body.style.cursor);
  await page.click('#ledgerLabels'); await page.waitForSelector('#labelDialog[open]'); assert.match(await page.textContent('#labelList'), /보내지 않은 우편이 없습니다/); await page.click('#labelDialog [value=cancel]');
  const count = g.ledger.length;
  for (const [i, first] of ALL.entries()) for (const more of ALL) {
    const say = `${first} 다음 ${more}`; g.ledger[i + 1] = [...snap[first]]; const no = snap[first][0];
    await page.click('[data-tab=inbox]'); await page.click('[data-tab=ledger]'); await page.waitForFunction(([n, t]) => { const r = [...document.querySelectorAll('#ledgerRows tr')].find((x) => x.textContent.startsWith(n)); return r && !r.textContent.includes(t) && !document.body.style.cursor; }, [no, '요청']);
    await page.click(`#ledgerRows tr:has-text("${no}") >> text=다시 발급·보내기`); assert.match(await page.textContent('#doneList .ways'), new RegExp(`${first}: 2027-01-01 ${first === '게시판' ? '올림' : '보냄'}`), say);
    const way = page.locator('#doneList button.primary', { hasText: new RegExp(`^${more}(로|으로) ${first === more ? '다시 보내기' : '보내기'}$`) }); let file = null;
    if (more === '이메일') {
      await way.click(); await page.waitForSelector('#mailDialog[open]'); await page.fill('#mailTo', 'new@example.com'); const sent = g.mails.length; await page.click('#mailSend'); await idle(page, /new@example.com 로 보냈습니다/); assert.equal(g.mails.length, sent + 1);
    } else {
      if (more === '게시판') [file] = await Promise.all([page.waitForEvent('download'), way.click()]);
      else { await way.click(); if (more === '팩스') await page.fill('[name=post-fax]', '02-000-0009'); else await page.fill('[name=post-zip]', '00009'); [file] = await Promise.all([page.waitForEvent('download'), page.click(`#doneList >> text=${more === '팩스' ? '팩스로 보낼 PDF 만들기' : '인쇄용 PDF와 주소 라벨 만들기'}`)]); }
      if (more === '우편') { await page.waitForSelector('#labelDialog[open]'); assert.match(await page.textContent('#labelView .label'), /00009$/, say); await page.click('#labelDialog [value=cancel]'); }
      await idle(page, new RegExp(`「${more} 완료」`)); assert.equal(await blue(await readFile(await file.path())), more === '게시판', say); // 우편과 팩스는 레터지 없이, 게시판은 레터지까지
    }
    const r = g.ledger[i + 1]; assert.equal(g.ledger.length, count, say); assert.equal(r[0], no);
    assert.equal(r[9], ALL.filter((m) => m === first || m === more).join(', '), say); assert.equal(r[11], more === '이메일' ? '발송' : '일부 발송', say); assert.ok(r[13].startsWith(`2027-01-01 10:00 ${first}`), say);
    // 한꺼번에 뽑는 라벨과 우체국 엑셀에는 우편을 요구한 것만 나옴
    await page.click('[data-tab=ledger]'); await page.click('#ledgerLabels'); await page.waitForSelector('#labelDialog[open]');
    if (more === '우편') {
      assert.match(await page.textContent('#labelList'), new RegExp(`00009[^]*${no}호`), say); const [x] = await Promise.all([page.waitForEvent('download'), page.click('#labelExcel')]);
      const sheet = await page.evaluate((b) => window.XLSX.utils.sheet_to_json(Object.values(window.XLSX.read(b, { type: 'base64' }).Sheets)[0], { header: 1 }), (await readFile(await x.path())).toString('base64')); assert.equal(sheet.length, 2); assert.equal(sheet[1][1], '00009', say);
    } else assert.match(await page.textContent('#labelList'), /보내지 않은 우편이 없습니다/, say);
    await page.click('#labelDialog [value=cancel]');
    if (more !== '이메일') { await page.click(`#ledgerRows >> text=${more} 완료`); await idle(page, /발급대장을 고쳤습니다/); assert.equal(g.ledger[i + 1][11], '발송', say); }
    g.ledger[i + 1] = [...snap[first]];
  }
  // 게시판으로 신청했다가 이메일로 바꾼 경우: 이메일을 보낸 뒤 게시판 요청을 취소하면 할 일이 남지 않음
  const r = g.ledger[4]; r[9] = '이메일, 게시판'; r[10] = '이메일: hong@example.com\n게시판'; r[11] = '일부 발송'; r[13] = '2027-01-01 10:00 이메일'; await page.click('[data-tab=inbox]'); await page.click('[data-tab=ledger]'); await page.waitForFunction(() => /게시판 완료/.test(document.getElementById('ledgerRows').textContent) && !document.body.style.cursor);
  await page.click(`#ledgerRows tr:has-text("${r[0]}") >> text=다시 발급·보내기`); assert.match(await page.textContent('#doneList .ways'), /이메일: 2027-01-01 보냄.*게시판: 아직 안 올림/); if (OUT) await page.screenshot({ path: `${OUT}/done-ways.png` }); await page.click('#doneList >> text=게시판 요청 취소'); await idle(page, /발급대장을 고쳤습니다/);
  assert.equal(g.ledger[4][9], '이메일'); assert.equal(g.ledger[4][11], '발송'); assert.doesNotMatch(await page.textContent('#ledgerRows'), /게시판 완료/);
  assert.deepEqual(errors, []); await ctx.close();
});

test('쓰는 동안에는 로그인이 이어지고, 시간이 끝나도 적던 내용이 그대로 남음', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page); const asked = () => page.evaluate(() => window.__asked); const left = (w) => w.evaluate(async () => (await import('/js/google.js')).timeLeft());
  const later = (minutes) => page.evaluate((m) => { const now = Date.now; Date.now = () => now() + m * 60000; }, minutes); const form = () => page.evaluate(() => ['name', 'purpose', 'email'].map((k) => document.querySelector(`[name=${k}]`).value));
  await fill(page); const typed = await form(); assert.ok(typed[0]); assert.equal((await asked()).length, 1);
  await page.click('[data-tab=ledger]'); await page.waitForFunction(() => !document.body.style.cursor); assert.equal((await asked()).length, 1); // 시간이 넉넉하면 구글에 묻지 않음
  const other = await ctx.newPage(); await other.goto(page.url()); await other.waitForFunction(() => !document.body.classList.contains('shut') && !document.body.style.cursor);
  // 끝나기 전에 단추를 누르면 그때 새로 받음. 계정을 다시 고르지 않고(prompt ''), 함께 연 창도 이어짐
  await later(50); await page.click('[data-tab=inbox]'); await page.waitForFunction(() => window.__asked.length === 2 && !document.body.style.cursor); assert.equal((await asked())[1], '{"prompt":""}'); assert.ok(await left(page) > 58 * 60000); await other.waitForFunction(async () => (await import('/js/google.js')).timeLeft() > 100 * 60000);
  // 단추를 누르지 않고 적기만 한 경우: 끝나기 5분 전부터 알림 줄
  await page.click('[data-tab=make]'); assert.ok(await page.isHidden('#keepBar')); await later(55); await page.waitForSelector('#keepBar', { state: 'visible', timeout: 17000 }); assert.match(await page.textContent('#keepText'), /로그인이 \d분 뒤에 끝납니다/); if (OUT) await page.screenshot({ path: `${OUT}/keep.png` });
  await page.click('#keepGo'); await idle(page, /로그인을 이었습니다/); assert.ok(await page.isHidden('#keepBar')); assert.equal((await asked()).length, 3); assert.deepEqual(await form(), typed);
  // 끝난 뒤: 구글 창을 닫으면 발급하지 않고 적던 것이 남고, 다시 누르면 이어서 발급됨
  await later(70); await page.evaluate(() => { window.__blocked = true; }); await page.click('#approve'); await idle(page, /로그인 창이 닫혔습니다/); assert.equal(g.ledger.length, 1); assert.deepEqual(await form(), typed); assert.ok(await page.isVisible('#keepBar')); assert.match(await page.textContent('#keepText'), /끝났습니다\. 적던 내용은 그대로/); assert.ok(await page.isHidden('#gate'));
  await page.evaluate(() => { window.__blocked = false; }); await page.click('#approve'); await idle(page, /건을 발급/); assert.ok(g.ledger.length > 1); assert.ok(await page.isHidden('#keepBar'));
  // 시간이 남았는데 창이 막히면 하던 일은 그대로 됨. 메일도 시간이 끝난 뒤 바로 보낼 수 있음
  await later(50); await page.evaluate(() => { window.__blocked = true; }); await page.click('[data-tab=ledger]'); await page.waitForFunction(() => document.querySelectorAll('#ledgerRows tr').length && !document.body.style.cursor); assert.ok(!(await page.evaluate(() => document.getElementById('notice').classList.contains('error'))));
  await page.evaluate(() => { window.__blocked = false; }); await page.click('#ledgerRows button:text-is("이메일") >> nth=0'); await page.waitForSelector('#mailDialog[open]'); await later(70); await page.click('#mailSend'); await idle(page, /보냈습니다/); assert.equal(g.mails.length, 1);
  // 로그아웃은 그대로 됨
  await page.click('#login'); await page.waitForSelector('#gate', { state: 'visible' }); assert.deepEqual(errors, []); await ctx.close();
});

test('PDF에 들어가는 글자가 빠지지 않음', async () => {
  const { ctx, page } = await open({ google: false });
  // 부분 글꼴의 글자 위치가 짝수로 맞아야 모든 글자가 나옵니다.
  const same = await page.evaluate(async () => {
    const buf = new Uint8Array([...new Uint8Array(await (await fetch('fonts/NanumGothic.ttf')).arrayBuffer()), ...new Array(64).fill(0)]);
    const font = window.fontkit.create(buf); const sub = font.createSubset();
    const glyphs = font.layout('소속증명서 대한예수교장로회 고신총회 0123456789').glyphs; const ids = glyphs.map((g) => sub.includeGlyph(g.id));
    const bytes = await new Promise((ok) => { const a = []; sub.encodeStream().on('data', (d) => a.push(...d)).on('end', () => ok(new Uint8Array([...a, ...new Array(64).fill(0)]))); });
    const back = window.fontkit.create(bytes);
    return glyphs.every((g, i) => g.path.toSVG() === back.getGlyph(ids[i]).path.toSVG());
  });
  assert.ok(same); await ctx.close();
});

test('로그인 없이 8종 초안 만들기', async () => {
  const { ctx, page, errors } = await open({ google: false });
  await page.click('[data-tab=settings]'); await page.fill('[name="set-총회장"]', '아무개'); await page.click('#saveSettings');
  const seal = await png(page, '#c33');
  const lh = process.env.CERT_LETTERHEAD || { name: 'l.png', mimeType: 'image/png', buffer: await png(page, '#def') };
  await page.setInputFiles('#fileLetterhead', lh); await page.waitForFunction(() => /들어/.test(document.getElementById('stateLetterhead').textContent) && !document.body.style.cursor); await page.setInputFiles('#fileSeal', process.env.CERT_SEAL || { name: 's.png', mimeType: 'image/png', buffer: seal }); await idle(page, /창을 닫을/);
  await page.click('[data-tab=make]');
  for (const t of ['재직', '대표자', '직인', '경력', '안수', '사례비', '사실']) await page.click(`#types >> text="${t}"`);
  const v = { church: '시험', churchAddr: '가나시 시험구 시험로 1 (시험동)', name: '홍길동', addr: '가나시 사택로 2, 101동 202호', rrn: '8001011', presbytery: '가나', ordDate: '2001년 4월 10일', ordPresbytery: '가나', payYear: '2026', payAmount: '30,000,000', fact: '위 사람은 2010년부터 2020년까지 시험교회에서 시무하였으며, 교회 건축 위원회 위원으로 봉사하였습니다.' };
  for (const [k, x] of Object.entries(v)) await page.fill(`[name=${k}]`, x);
  await page.click('text=경력 줄 더하기');
  const rows = await page.$$('.career'); const C = [['2001. 01. 01', '2010. 12. 31', '시험교회 부목사'], ['2011. 01. 01', '현재', '시험교회 담임목사']];
  for (const [i, r] of rows.entries()) for (const [j, e] of (await r.$$('input')).entries()) await e.fill(C[i][j]);
  await page.setInputFiles('#fields input[type=file]', { name: 'c.png', mimeType: 'image/png', buffer: seal }); await page.waitForTimeout(400);
  for (const t of ['소속', '재직', '대표자', '직인', '경력', '안수', '사례비', '사실']) {
    await page.click(`#previewTabs >> text="${t}"`); await page.waitForSelector(`svg[aria-label^="${t}"]`);
    await page.waitForSelector('#sheet image.multiply', { state: 'attached' });
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#sheet text')).letterSpacing), 'normal');
    const at = await page.evaluate(() => { const im = [...document.querySelectorAll('#sheet image.multiply')].pop(); const n = (e, k) => Number(e.getAttribute(k)); return { top: n(im, 'y'), end: n(im, 'y') + n(im, 'height'), frame: Math.max(...[...document.querySelectorAll('#sheet line')].map((l) => n(l, 'y2'))) }; });
    assert.ok(at.top >= 678 && at.end < at.frame && at.frame < 780, `${t} 직인은 레터지의 흰 띠와 테두리 안에 ${JSON.stringify(at)}`);
    if (OUT && t === '경력') await page.screenshot({ path: `${OUT}/make.png`, fullPage: true });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#draft')]);
    assert.match(dl.suggestedFilename(), /^초안_/); if (OUT) await dl.saveAs(`${OUT}/${t}.pdf`);
    await idle(page, /초안/);
  }
  assert.deepEqual(errors, []); await ctx.close();
});

test('북마클릿은 등록된 홈페이지에서 온 내용만 받음', async () => {
  const { ctx, page } = await open(); await setup(page);
  const href = await page.getAttribute('#bookmarklet', 'href');
  const port = server.address().port;
  await ctx.route('http://evil.test/*', (r) => r.fulfill({ contentType: 'text/html', body: '<p>x</p>' }));
  for (const [url, accepted] of [[`http://127.0.0.1:${port}/README.md`, true], ['http://evil.test/', false]]) {
    if (accepted) await ctx.route(url, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: `<div class="xe_content">${APPLY.replaceAll('\n', '<br>')}</div>` }));
    const board = await ctx.newPage(); await board.goto(url);
    const [app] = await Promise.all([ctx.waitForEvent('page'), board.evaluate((c) => { (0, eval)(c); }, decodeURIComponent(href.slice(11)))]);
    await app.waitForSelector('#sheet svg');
    if (!accepted) await board.evaluate(() => { const w = window.open('', 'kosinCert'); w.postMessage({ type: 'kosin-apply', text: '교회명 : 가짜' }, '*'); });
    await app.waitForTimeout(500);
    assert.equal(await app.inputValue('[name=church]'), accepted ? '시험교회' : ''); assert.doesNotMatch(app.url(), /시험|receive/);
    await app.close();
  }
  await ctx.close();
});

test('기울어진 총회장 직인을 재서 바로 세우고, 늘 원본에서 다시 돌림', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page); await page.click('[data-tab=settings]');
  const tilted = process.env.CERT_SEAL ? await readFile(process.env.CERT_SEAL) : Buffer.from(await page.evaluate(() => { // 왼쪽으로 2.6도 기운 네모 직인
    const c = Object.assign(document.createElement('canvas'), { width: 280, height: 280 }); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 280, 280); x.translate(140, 140); x.rotate((-2.6 * Math.PI) / 180); x.strokeStyle = '#b23'; x.lineWidth = 8; x.strokeRect(-115, -115, 230, 230); x.strokeRect(-60, -60, 50, 90); return c.toDataURL().split(',')[1];
  }), 'base64');
  await page.setInputFiles('#fileSeal', { name: 's.png', mimeType: 'image/png', buffer: tilted }); await idle(page, /드라이브에 저장했습니다/);
  const file = (role) => g.files.find((f) => f.appProperties?.kosinCert === role); const tilt = (data) => page.evaluate(async (b) => { const { measureTilt } = await import('./js/straighten.js'); return measureTilt(await createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))]))); }, data.toString('base64'));
  await page.click('#sealTurn'); await page.waitForSelector('#turnDialog[open]'); const deg = Number(await page.inputValue('#turnDeg')); if (OUT) { console.log('각도', deg); await page.screenshot({ path: `${OUT}/turn.png` }); }
  assert.ok(Math.abs(deg - 2.6) < 0.4, `각도 ${deg}`); await page.click('#turnSave'); await idle(page, /바로잡은 직인을 저장/);
  assert.ok(Math.abs(await tilt(file('seal').data)) < 0.4); assert.ok(file('sealRaw').data.equals(tilted)); if (OUT) await writeFile(`${OUT}/turned.png`, file('seal').data);
  await page.reload(); await page.click('#gateLogin'); await page.waitForFunction(() => document.getElementById('login').textContent === '로그아웃' && !document.body.style.cursor); // 새 창에서도 원본을 찾아 다시 고칠 수 있음
  await page.click('[data-tab=settings]'); await page.click('#sealTurn'); await page.waitForSelector('#turnDialog[open]'); assert.equal(Number(await page.inputValue('#turnDeg')), deg);
  await page.click('#turnMore'); assert.match(await page.textContent('#turnText'), /오른쪽으로/); await page.click('#turnZero'); await page.click('#turnSave'); await idle(page, /저장했습니다/); assert.ok(file('seal').data.equals(tilted));
  assert.deepEqual(errors, []); await ctx.close();
});

test('같은 게시판 글은 주소 모양이 달라도 한 줄', async () => {
  const { ctx, page, errors } = await open({ google: false });
  const got = await page.evaluate(async () => { const I = await import('./js/inbox.js'); const x = (source, o) => ({ kind: '게시판', source, text: '', title: '', no: '', when: '', ...o });
    I.addBoard([x('https://kosin.org/board_A/123', { text: '교회명 : 가', no: '7' }), x('https://kosin.org/board_A/124')]); I.addBoard([x('https://www.kosin.org/board_A/123', { text: '교회명 : 나' }), x('https://kosin.org/index.php?mid=board_A&document_srl=124', { no: '8' })]);
    return I.boardList().map((y) => [y.source, y.text, y.no]); });
  assert.deepEqual(got, [['https://kosin.org/board_A/124', '', '8'], ['https://kosin.org/board_A/123', '교회명 : 나', '7']]); assert.deepEqual(errors, []); await ctx.close();
});

test('A4 용지에 찍어 스캔한 직인을 찾아 잘라내고 실제 크기로 찍음', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page);
  // 가로세로 24mm 직인을 왼쪽으로 3도 기울여 찍은 A4(150dpi). 종이는 누르스름하고 검은 글씨와 먼지가 있음
  const scan = (o) => page.evaluate(async ({ type, red, pdf, turn, empty }) => {
    const dot = 150 / 25.4; const c = Object.assign(document.createElement('canvas'), { width: Math.round(210 * dot), height: Math.round(297 * dot) }); const x = c.getContext('2d');
    x.fillStyle = '#f4f0e6'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#222'; x.font = '30px sans-serif'; x.fillText('시험교회 직인', 200, 200); x.fillRect(900, 1500, 3, 3);
    if (!empty) { x.save(); x.translate(80 * dot, 120 * dot); x.rotate((-3 * Math.PI) / 180); x.scale(dot, dot); x.strokeStyle = red ? '#c23b46' : '#333'; x.lineWidth = 1; x.strokeRect(-11.5, -11.5, 23, 23); x.strokeRect(-7, -7, 5, 14); x.strokeRect(1, -7, 6, 5); x.strokeRect(1, 1, 6, 6); x.restore(); }
    const b64 = (b) => btoa(Array.from(b, (v) => String.fromCharCode(v)).join('')); const bytes = new Uint8Array(await (await new Promise((k) => { c.toBlob(k, type, 0.9); })).arrayBuffer());
    if (!pdf) return b64(bytes);
    const d = await window.PDFLib.PDFDocument.create(); const p = d.addPage(turn ? [841.89, 595.28] : [595.28, 841.89]);
    if (turn) { const t = Object.assign(document.createElement('canvas'), { width: c.height, height: c.width }); const y = t.getContext('2d'); y.translate(t.width / 2, t.height / 2); y.rotate(-Math.PI / 2); y.drawImage(c, -c.width / 2, -c.height / 2); const jb = new Uint8Array(await (await new Promise((k) => { t.toBlob(k, 'image/jpeg', 0.9); })).arrayBuffer()); p.drawImage(await d.embedJpg(jb), { x: 0, y: 0, width: 841.89, height: 595.28 }); p.setRotation(window.PDFLib.degrees(90)); } else p.drawImage(await d.embedJpg(bytes), { x: 0, y: 0, width: 595.28, height: 841.89 });
    return b64(await d.save());
  }, o).then((b) => Buffer.from(b, 'base64'));
  const file = (role) => g.files.filter((f) => f.appProperties?.kosinCert === role).at(-1);
  await page.click('[data-tab=settings]');
  const check = async (name, mimeType, o, input = '#fileSeal') => {
    await page.setInputFiles(input, { name, mimeType, buffer: await scan(o) }); await page.waitForSelector('#turnDialog[open]');
    const [w, h] = (await page.textContent('#turnSize')).match(/[\d.]+(?=mm)/g).map(Number); const deg = Number(await page.inputValue('#turnDeg'));
    assert.ok(Math.abs(w - 24) < 0.7 && Math.abs(h - 24) < 0.7 && Math.abs(deg - 3) < 0.5, `${name} ${w}x${h} ${deg}도`); assert.equal(await page.textContent('#turnError'), '');
  };
  const shut = () => page.click('#turnDialog button[value=cancel]');
  await check('a.jpg', 'image/jpeg', { type: 'image/jpeg', red: true }); if (OUT) await page.screenshot({ path: `${OUT}/scan.png` }); await shut();
  await check('b.png', 'image/png', { type: 'image/png', red: false }); await shut();
  await check('c.pdf', 'application/pdf', { type: 'image/jpeg', red: true, pdf: true }); await shut();
  await check('d.pdf', 'application/pdf', { type: 'image/jpeg', red: true, pdf: true, turn: true }); await page.click('#turnSave'); await idle(page, /바로잡은 직인을 저장/);
  await page.setInputFiles('#fileSeal', { name: 'e.jpg', mimeType: 'image/jpeg', buffer: await scan({ type: 'image/jpeg', empty: true }) }); await idle(page, /직인을 찾지 못했/);
  // 교회 직인: 바로잡아 그 교회 직인으로 저장
  await page.click('[data-tab=make]'); await page.click('#types button:text-is("직인")');
  for (const [k, v] of Object.entries({ church: '시험교회', presbytery: '가나노회', name: '홍길동' })) await page.fill(`[name=${k}]`, v);
  await page.waitForFunction(() => /모음이 아직 없어서/.test(document.getElementById('sealHits').textContent));
  await check('f.jpg', 'image/jpeg', { type: 'image/jpeg', red: true }, '#fileChurchSeal'); assert.match(await page.textContent('#turnTitle'), /시험교회 직인/); await page.click('#turnSave'); await idle(page, /이 교회에는 이 직인이/);
  const size = (name) => page.evaluate(async (role) => { const im = [...document.querySelectorAll('svg image.multiply')]; return im.map((e) => Number(e.getAttribute('width')) / 72 * 25.4); }, name);
  await page.waitForFunction(() => document.querySelectorAll('svg image.multiply').length >= 2); for (const w of await size()) assert.ok(Math.abs(w - 31.2) < 0.8, `찍는 크기 ${w}`); // 24mm + 기운 몫 + 여백 3mm씩
  const level = (sel) => page.$$eval(sel, (l) => l.map((e) => Math.round(e.closest('label').getBoundingClientRect().top)));
  const ways = await level('#delivery [name=method]'); assert.ok(ways.length === 4 && new Set(ways).size === 1, `받는 방법은 한 줄에 나란히 ${ways}`);
  if (OUT) await (await page.$('#delivery')).screenshot({ path: `${OUT}/ways.png` });
  await page.click('[data-tab=inbox]'); await page.click('#manualAdd'); await page.waitForSelector('#manualDialog[open]'); const m = await level('#manualDialog [name=m-methods]'); assert.ok(m.length === 4 && new Set(m).size === 1, `직접 넣기의 받는 방법 ${m}`);
  if (OUT) await page.screenshot({ path: `${OUT}/ways2.png` }); await page.click('#manualDialog button[value=cancel]'); await page.click('[data-tab=make]');
  for (const [width, height] of [[1280, 900], [1600, 700], [600, 900]]) { // 미리보기는 늘 A4 비율의 용지 한 장
    await page.setViewportSize({ width, height }); const r = await page.evaluate(() => { const b = document.querySelector('#sheet svg').getBoundingClientRect(); return [b.height / b.width, document.documentElement.scrollWidth <= window.innerWidth]; });
    assert.ok(Math.abs(r[0] - 297 / 210) < 0.01 && r[1], `${width}x${height} ${r}`);
  }
  await page.setViewportSize({ width: 1280, height: 900 }); await page.evaluate(() => window.scrollTo(0, 0));
  if (OUT) await page.screenshot({ path: `${OUT}/scan-cert.png` });
  // 새로 열어도 크기가 남고, 그 교회에는 저절로 들어감
  assert.match(file('seal-own').data.toString('latin1').slice(0, 120), /kosinMm/); assert.match(file('seal').data.toString('latin1').slice(0, 120), /kosinMm/);
  await page.click('#churchTurn'); await page.waitForSelector('#turnDialog[open]'); assert.ok(Math.abs(Number(await page.inputValue('#turnDeg')) - 3) < 0.5); await shut(); // 돌리기 전 그림에서
  assert.deepEqual(errors, []); await ctx.close();
});

test('기부금영수증용 소속증명서는 법인설립허가증을 메일에 같이 보낼 수 있음', async () => {
  const { ctx, g, page, errors } = await open(); await setup(page);
  const permit = (body) => page.setInputFiles('#filePermit', { name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.4 ${body}`) });
  const issue = async (purpose) => { await page.click('[data-tab=make]'); if (await page.$('#result button')) await page.click('#reset'); await idle(page, /^/); await page.fill('#applyText', APPLY.replace('은행 제출', purpose).replace('소속, 대표자', '소속')); await page.click('#readApply'); await page.click('.hit >> nth=0'); await page.click('#approve'); await idle(page, /1건을 발급/); await page.click('text=이메일 보내기'); await page.waitForSelector('#mailDialog[open]'); };
  const body = (i) => g.mails[i]; const has = (i) => body(i).includes(encodeURIComponent('법인설립허가증.pdf'));
  // 아직 올리지 않았으면 고를 수 없고 까닭을 알려 줌
  await issue('기부금영수증'); assert.ok(await page.isDisabled('#mailPermit')); assert.match(await page.textContent('#mailPermitNote'), /허가증이 없습니다/); if (OUT) await page.screenshot({ path: `${OUT}/permit-none.png` });
  await page.setInputFiles('#mailPermitFile', { name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 first') }); await page.waitForFunction(() => document.getElementById('mailPermit').checked && /법인설립허가증/.test(document.getElementById('mailFiles').textContent) && !document.getElementById('mailSend').disabled); assert.ok(await page.isHidden('#mailPermitAdd')); await page.click('#mailDialog button[value=cancel]'); // 메일 창에서 바로 올림

  await page.click('[data-tab=settings]'); await permit('old'); await idle(page, /법인설립허가증을 저장/); await permit('new'); await page.waitForFunction(() => /올린 파일입니다/.test(document.getElementById('statePermit').textContent) && !document.body.style.cursor);
  const kept = g.files.filter((f) => f.appProperties?.kosinCert === 'permit'); assert.equal(kept.length, 1); assert.match(kept[0].data.toString(), /new/); // 새것을 올리면 바뀜
  await issue('기부금영수증'); assert.ok(await page.isChecked('#mailPermit')); assert.match(await page.textContent('#mailFiles'), /법인설립허가증/); if (OUT) await page.screenshot({ path: `${OUT}/permit-mail.png` });
  await page.click('#mailSend'); await idle(page, /보냈습니다/); assert.ok(has(0)); assert.ok(body(0).includes(Buffer.from('%PDF-1.4 new').toString('base64'))); assert.equal(body(0).match(/Content-Disposition: attachment/g).length, 2); assert.match(g.ledger.at(-1).join('|'), /법인설립허가증 함께/); assert.equal(g.ledger.at(-1)[11], '발송');
  // 허가증과 함께 보낸 것을 다시 보내면 용도와 상관없이 다시 붙음
  g.ledger.at(-1)[7] = '제출'; await page.click('[data-tab=ledger]'); await page.waitForFunction(() => /함께/.test(document.getElementById('ledgerRows').textContent) && !document.body.style.cursor); await page.click('#ledgerRows >> text=다시 발급·보내기 >> nth=0'); await page.click('#doneList >> text=이메일로 다시 보내기'); await page.waitForSelector('#mailDialog[open]'); assert.ok(await page.isChecked('#mailPermit')); await page.click('#mailSend'); await idle(page, /보냈습니다/); assert.ok(has(1)); assert.equal(body(1).match(/Content-Disposition: attachment/g).length, 2);
  // 다른 용도에서는 꺼져 있고, 고르면 들어감. 해가 지난 허가증이면 알려 줌
  kept[0].modifiedTime = '2020-03-02T01:00:00.000Z'; await page.reload(); await page.waitForSelector('#sheet svg', { state: 'attached' }); await page.click('#gateLogin'); await idle(page, /^$/); await page.waitForFunction(() => /새 허가증인지/.test(document.getElementById('statePermit').textContent));
  await issue('은행 제출'); assert.ok(!(await page.isChecked('#mailPermit'))); assert.match(await page.textContent('#mailPermitNote'), /2020\.03\.02에 올린 .*새 허가증인지/); await page.click('#mailSend'); await idle(page, /보냈습니다/); assert.ok(!has(2));
  await page.click('text=이메일 보내기'); await page.click('#mailPermit'); g.files = g.files.filter((f) => f.id !== kept[0].id); await page.click('#mailSend'); await page.waitForFunction(() => /가져오지 못해 메일을 보내지 않았/.test(document.getElementById('mailError').textContent)); assert.equal(g.mails.length, 3); // 못 붙이면 보내지 않음
  await page.click('#mailDialog button[value=cancel]'); await page.click('[data-tab=settings]'); if (OUT) await page.screenshot({ path: `${OUT}/permit-set.png` });
  assert.deepEqual(errors, []); await ctx.close();
});
