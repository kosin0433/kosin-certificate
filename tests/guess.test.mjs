// 카톡이나 메모 글 알아듣기. 이름, 교회, 번호는 모두 지어낸 것입니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guess, inferWho } from '../js/guess.js';
import { parseApplication } from '../js/apply.js';
import { prepare, roleName } from '../js/certs.js';

const book = [
  { name: '시험', presbytery: '가나', pastor: '홍길동', people: [{ name: '홍길동', role: '담임목사' }, { name: '강부목', role: '부목사' }] },
  { name: '은혜', presbytery: '가나', pastor: '나은혜', people: [] }, { name: '은혜', presbytery: '다라중부', pastor: '오다른', people: [] },
  { name: '새빛', presbytery: '다라중부', pastor: '문새빛', people: [] },
];
const records = [{ n: '최기록', c: '기록', p: '마바', h: '7001011', r: '부목사', from: '발급대장의 2027-0009호' }, { n: '강부목', c: '시험', p: '가나', h: '7505051', r: '교육목사' }, { n: '한동명', c: '새빛', p: '', h: '6001011' }, { n: '한동명', c: '새빛', p: '', h: '7002021' }];
const g = (s) => guess(s, { book, records, year: 2027 });
const CASES = [
  ['시험교회 홍길동 목사님 소속증명서 3부 부탁드립니다', { church: '시험교회', presbytery: '가나', name: '홍길동', role: '담임목사', types: ['소속'], copies: '3', purpose: '기타', methods: [] }],
  ['안녕하세요^^ 가나노회 시험 홍길동입니다 재직증명 두 통 메일로 보내주세요 hong@example.com', { church: '시험교회', presbytery: '가나노회', name: '홍길동', types: ['재직'], copies: '2', methods: ['이메일'], email: 'hong@example.com' }],
  ['홍길동 목사 소속 1부 대표자 2부 은행 제출용', { church: '시험교회', name: '홍길동', types: ['소속', '대표자'], copies: '소속 1, 대표자 2', purpose: '은행' }],
  ['새빛교회입니다. 소속증명서 한부 팩스 051-000-1234 로 부탁해요', { church: '새빛교회', presbytery: '다라중부', name: '문새빛', role: '담임목사', types: ['소속'], copies: '1', fax: '051-000-1234', tel: '', methods: ['팩스'] }],
  ['은혜교회 소속증명서 3통이요', { church: '은혜교회', presbytery: '', name: '', types: ['소속'], copies: '3' }],
  ['다라중부 은혜교회 오다른 목사님 80.1.5생 기부금용 소속증명 1통 우편으로요. 12345 가나광역시 말고 부산광역시 시험구 시험로 12-3, 101동 202호 (시험동)', { church: '은혜교회', name: '오다른', rrn: '800105', purpose: '기부금', methods: ['우편'], zip: '12345', postAddr: '부산광역시 시험구 시험로 12-3, 101동 202호 (시험동)' }],
  ['시험교회 강부목 재직증명서 비자용 2장 010 0000 1234', { name: '강부목', role: '교육목사', rrn: '7505051', types: ['재직'], purpose: '비자', copies: '2', tel: '010-0000-1234' }],
  ['김집사 간사입니다 최기록 목사님 경력증명서 필요합니다 급해요 내일까지요', { name: '최기록', church: '기록교회', presbytery: '마바', role: '부목사', rrn: '7001011', types: ['경력'], copies: '1', memo: '김집사 간사입니다 최기록 목사님 경력증명서 필요합니다 급해요 내일까지요' }],
  ['홍 길 동 목사 직인증명 1부\n시험교회\n팩스: 02)000-5678 전화 010-0000-9999', { name: '홍길동', church: '시험교회', types: ['직인'], fax: '02-000-5678', tel: '010-0000-9999', methods: ['팩스'] }],
  ['없는교회 목사 백두산 소속, 재직 각 1부씩 연말정산 때문에 필요해요 팩스 말고 이메일 b@example.com', { church: '없는교회', name: '백두산', role: '목사', types: ['소속', '재직'], copies: '1', purpose: '연말정산', methods: ['이메일'] }],
  ['교회명 : 시험교회\n대표자성명 : 홍길동 목사\n신청증명서 : 소속\n용도 : 기부금\n부수 : 2\n생년월일 : 70.2.03', { church: '시험교회', name: '홍길동', types: ['소속'], purpose: '기부금', copies: '2', rrn: '700203' }],
  ['2027년 1월 2일 시험교회 안수집사님이 전화하심. 홍길동 목사 19700203 안수증명서 세 부, 용도는 유학 준비', { types: ['안수'], rrn: '700203', copies: '3', purpose: '유학 준비', name: '홍길동' }],
  ['담임목사 홍길동 시험교회 대표자증명 등기로 보내주세요', { name: '홍길동', role: '담임목사', types: ['대표자'], methods: ['우편'] }],
  ['새빛 문새빛 소속 하나 부탁', { church: '새빛교회', name: '문새빛', types: ['소속'] }],
  ['은혜 가운데 평안하시죠? 시험교회 소속증명서 부탁드려요', { church: '시험교회', name: '홍길동' }],
  ['이모두 전도사 재직증명서 1부 세무서 제출 e@example.com', { name: '이모두', role: '전도사', church: '', types: ['재직'], purpose: '세무서', methods: ['이메일'] }],
  ['시험교회 홍길동 800101-1234567 소속증명 1부 전체번호 다 나오게', { rrn: '8001011', name: '홍길동' }],
  ['홍길동 목사, 강부목 목사 재직증명서 각 1부', { name: '홍길동', types: ['재직'] }],
  ['수고하십니다. 시험교회입니다. 사례비증명서 대출용 1부요~ 이메일은 c@example.com', { church: '시험교회', types: ['사례비'], purpose: '대출', copies: '1', methods: ['이메일'] }],
  ['홍길동 목사님이 소속증명서 달라고 하심', { church: '시험교회', presbytery: '가나', name: '홍길동' }],
  ['목사님 안녕하세요 시험교회 사무간사 이간사입니다. 담임목사님 재직증명서 1통만 부탁드립니다. 구청에 제출합니다', { name: '홍길동', role: '담임목사', purpose: '구청', copies: '1' }],
  ['홍길동 소속 2, 재직 1 메일 a.b@example.com', { copies: '소속 2, 재직 1' }],
  ['시험교회 대표자증명서 직인증명서 각각 2부씩 우체국 등기 47000 경남 시험시 시험로 5길 12 시험교회 / 받는분 정받음 010-0000-3333', { name: '홍길동', zip: '47000', postAddr: '경남 시험시 시험로 5길 12', copies: '2', methods: ['우편'] }],
  ['선교사 도하나 파송교회 시험교회 소속증명서 영문 1부 비자 신청용', { church: '시험교회', name: '도하나', role: '선교사', purpose: '비자 신청' }],
  ['강도사 남궁민수 시험교회 경력증명서 1부 차량 구입용', { name: '남궁민수', role: '강도사', purpose: '차량 구입' }],
  ['시험교회 홍길동 증명서 2통 (소속)', { types: ['소속'], copies: '2' }],
  ['새빛교회 한동명 목사 소속 1부', { rrn: '', role: '목사' }],
  ['새빛교회 한동명 목사 700202 소속 1부', { rrn: '7002021' }],
];
test('칸 이름 없이 쓴 글에서도 신청 내용을 알아냄', () => {
  const wrong = [];
  for (const [text, want] of CASES) { const got = g(text); for (const [k, v] of Object.entries(want)) if (JSON.stringify(got[k]) !== JSON.stringify(v)) wrong.push(`${text.slice(0, 40)} | ${k}: ${JSON.stringify(got[k])} (바라는 값 ${JSON.stringify(v)})`); }
  assert.deepEqual(wrong, []);
});
test('위임목사와 전임목사는 담임목사로 적고, 다른 직위와 경력은 그대로 둠', () => {
  for (const v of ['위임목사', '전임목사', ' 위임 목사 ', '전임목사님']) assert.equal(roleName(v), '담임목사', v);
  for (const v of ['담임목사', '부목사', '전임전도사', '전임 부목사', '원로목사', '임시목사', '장로', '']) assert.equal(roleName(v), v, v);
  const a = parseApplication('교회명 : 시험교회\n대표자성명 : 홍길동 위임목사\n직위 : 위임목사\n신청증명서 : 소속'); assert.equal(a.role, '담임목사'); assert.equal(a.name, '홍길동');
  const b = g('시험교회 홍길동 전임목사 소속증명서 1부'); assert.equal(b.role, '담임목사'); assert.equal(b.name, '홍길동');
  assert.equal(prepare({ role: '위임목사', rrn: '8001011', career: [] }).role, '위임목사'); // 화면에서 직접 고친 직위는 그대로 찍음
});
test('교회나 성명이 없는 신청은 신청인과 제목으로 찾고, 여럿이면 고르게 함', () => {
  const w = (a, o) => inferWho(a, { book, records, ...o }); const at = (x) => [x?.church, x?.presbytery, x?.name, x?.role];
  assert.equal(w({ church: '시험', name: '홍길동', asker: '강부목' }), null); // 글에 적혀 있으면 짐작하지 않음
  assert.deepEqual(at(w({ asker: '강부목 목사' }).found), ['시험교회', '가나', '강부목', '부목사']);
  assert.deepEqual(at(w({ to: '홍길동' }, { title: '강부목' }).found), ['시험교회', '가나', '홍길동', '담임목사']);
  assert.deepEqual(at(w({ asker: '최기록' }).found), ['기록교회', '마바', '최기록', '부목사']); // 전에 발급한 기록
  assert.deepEqual(at(w({ name: '문새빛', asker: '김집사' }).found), ['새빛교회', '다라중부', '문새빛', '담임목사']);
  const two = w({ asker: '은혜교회 사무원' }); assert.equal(two.found, null); assert.deepEqual(two.picks.map((p) => p.presbytery), ['가나', '다라중부']);
  assert.equal(w({ asker: '은혜교회' }, { title: '다라중부노회 소속증명' }).found.name, '오다른');
  // 대표자 성명, 신청인, 작성자 순서
  assert.deepEqual(at(w({ asker: '모르는이' }, { writer: '강부목' }).found), ['시험교회', '가나', '강부목', '부목사']); assert.match(w({ asker: '모르는이' }, { writer: '강부목' }).by, /작성자 「강부목」/);
  assert.equal(w({ asker: '강부목' }, { writer: '문새빛' }).found.name, '강부목'); assert.equal(w({ name: '문새빛', asker: '강부목' }).found.church, '새빛교회');
  assert.deepEqual(at(w({ name: '모르는이', asker: '강부목' }).found), ['시험교회', '가나', '모르는이', '']); // 신청인의 교회만 쓰고 직위는 옮기지 않음
  assert.equal(w({ asker: '모르는이' }, { writer: '그늘나무' }).found, null);
  const none = w({ asker: '모르는이' }, { title: '신청합니다' }); assert.equal(none.found, null); assert.deepEqual(none.picks, []);
  assert.equal(w({ name: '모르는이', asker: '모르는이' }, { title: '시험교회' }).found, null); // 글에 적힌 분을 담임목사로 바꾸지 않음
});
test('짐작한 칸에는 까닭을 적고, 실마리가 없으면 비워 둠', () => {
  const a = g('새빛교회 소속증명서요'); assert.ok(a.why.name && a.why.purpose && a.why.copies && a.why.presbytery); assert.equal(a.why.church, undefined);
  const b = g('안녕하세요 증명서 하나 부탁드립니다'); for (const k of ['church', 'presbytery', 'name', 'role', 'rrn', 'email', 'fax', 'tel']) assert.equal(b[k] || '', '', k); assert.deepEqual(b.types, []);
  assert.match(g('홍길동 목사, 강부목 목사 재직증명서 각 1부').why.name, /여러 분/); assert.match(g('은혜교회 소속 1부').why.presbytery, /여럿/);
  assert.doesNotMatch(JSON.stringify(g('홍길동 800101-1234567 소속 1부')), /234567/);
});
