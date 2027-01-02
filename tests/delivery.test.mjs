// 받는 방법을 발급한 뒤에 더하거나 바꾸는 모든 경우. 주소와 번호는 모두 지어낸 것입니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { METHODS, askChange, destText, dropChange, emailOf, methodsOf, postOf, remaining, sentAt, sentChange } from '../js/delivery.js';

const T = '2027-01-02 10:00'; const LATER = '2027-01-09 11:00';
const post = { zip: '00000', addr: '가나시 시험로 1', to: '시험교회', tel: '' }; const moved = { ...post, addr: '가나시 새길 2' };
const dest = (m, p = post) => destText({ methods: [m], post: p, fax: '02-000-0000', email: 'hong@example.com' });
const subsets = (list) => list.reduce((a, x) => [...a, ...a.map((s) => [...s, x])], [[]]);
const make = (first, sent) => {
  let r = { 받는방법: first.join(', '), 받는곳: first.map((m) => dest(m)).join('\n'), 상태: '발급', 발송기록: '' };
  for (const m of sent) r = { ...r, ...sentChange(T, m)(r) };
  return r;
};

test('처음 신청한 방법, 이미 보낸 방법, 나중에 더 요구한 방법의 모든 조합', () => {
  let n = 0;
  for (const first of subsets(METHODS).filter((s) => s.length)) for (const sent of subsets(first)) {
    const before = make(first, sent); const left = first.filter((m) => !sent.includes(m));
    assert.deepEqual(remaining(before), left); assert.equal(before.상태, !sent.length ? '발급' : left.length ? '일부 발송' : '발송');
    for (const more of METHODS) {
      const say = `처음 ${first}, 보낸 것 ${sent}, 더 요구 ${more}`; n += 1;
      const asked = { ...before, ...askChange(LATER, more, dest(more, moved))(before) };
      assert.deepEqual(methodsOf(asked), METHODS.filter((m) => m === more || first.includes(m)), say); // 앞의 방법은 그대로 남음
      assert.deepEqual(remaining(asked), METHODS.filter((m) => m === more || left.includes(m)), say); // 아직 안 보낸 것과 새로 요구한 것만 할 일
      assert.equal(asked.상태, sent.length ? '일부 발송' : '발급', say);
      assert.deepEqual(postOf(asked), more === '우편' ? moved : first.includes('우편') ? post : null, say); // 우편을 요구한 것만 라벨 주소가 있음
      for (const m of sent) assert.equal(sentAt(asked, m), T, say); // 앞에 보낸 기록은 지워지지 않음
      assert.equal(asked.발송기록.includes('앞에 보낸 곳 00000 | 가나시 시험로 1'), more === '우편' && sent.includes('우편'), say);
      const twice = { ...asked, ...askChange(LATER, more, dest(more, moved))(asked) }; assert.deepEqual(twice, asked, say); // 두 번 눌러도 한 번
      const done = { ...asked, ...sentChange(LATER, more)(asked) };
      assert.deepEqual(remaining(done), left.filter((m) => m !== more), say); assert.equal(sentAt(done, more), LATER, say); assert.equal(done.상태, remaining(done).length ? '일부 발송' : '발송', say);
      for (const m of remaining(asked)) { // 안 보내기로 함
        const off = { ...asked, ...dropChange(LATER, m)(asked) };
        if (methodsOf(asked).length < 2) { assert.deepEqual(off, asked, say); continue; }
        assert.ok(!remaining(off).includes(m), say); assert.equal(methodsOf(off).includes(m), sent.includes(m), say);
        assert.equal(off.상태, !sent.length ? '발급' : remaining(off).length ? '일부 발송' : '발송', say);
      }
    }
  }
  assert.equal(n, 320);
});

test('신청에 없던 이메일로 보내면 받는 방법과 주소에 더함', () => {
  const r = make(['게시판'], ['게시판']); const x = { ...r, ...sentChange(LATER, '이메일', 'new@example.com', '이메일: new@example.com')(r) };
  assert.equal(x.받는방법, '이메일, 게시판'); assert.equal(x.받는곳, '게시판\n이메일: new@example.com'); assert.equal(emailOf(x), 'new@example.com'); assert.equal(x.상태, '발송');
});
