// 검출 규칙 시험: node tests/detector.test.mjs   (나오는 사람·번호는 모두 지어낸 것)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import '../extension/detector.js';
const { detect, tagFor } = globalThis.PromptShieldDetector;
const types = (text, o) => detect(text, o).map((s) => `${s.type}:${s.value}`);
let failed = 0;
const test = (name, fn) => { try { fn(); console.log('통과', name); } catch (e) { failed++; console.log('실패', name, '\n   ', e.message.split('\n').slice(0, 12).join('\n    ')); } };

test('상담일지 한 장', () => {
  const text = '성명: 김민수 (남, 74세)\n생년월일: 1952.04.18\n주민등록번호: 520418-1234567\n연락처: 010-2345-6789\n이메일: minsu.kim@example.kr\n주소: 강원특별자치도 원주시 중앙로 123 한빛아파트 102동 504호\n계좌번호: 농협 302-1234-5678-91\n보호자: 김지연 씨 / 장녀 김지연 님과 통화함';
  assert.deepEqual(types(text), ['name:김민수', 'birth:1952.04.18', 'rrn:520418-1234567', 'phone:010-2345-6789', 'email:minsu.kim@example.kr', 'address:강원특별자치도 원주시 중앙로 123 한빛아파트 102동 504호', 'account:302-1234-5678-91', 'name:김지연', 'name:김지연']);
});
const hit = {
  '5204181234567': 'rrn', '520418 - 1234567': 'rrn', '５２０４１８－１２３４５６７': 'rrn', '900101–2345678': 'rrn',
  '01023456789': 'phone', '010 2345 6789': 'phone', '010.2345.6789': 'phone', '+82 10-2345-6789': 'phone', '033-745-1234': 'phone', '(033) 745-1234': 'phone', '02-123-4567': 'phone', '전화는 010-2345-6789로 주세요': 'phone',
  '4111-1111-1111-1111': 'card', '4111111111111111': 'card',
  '여권번호 M12345678': 'id', '면허 11-22-333333-44': 'id',
  'sk-ant-api03-abcdefghijklmnop': 'secret', '비밀번호: qwer1234!': 'secret',
  '2223-0031-2200-3222': 'card', '2223003122003222': 'card', '378282246310005': 'card', '3782 822463 10005': 'card',
  '여권번호: m12345678': 'id', '여권번호는 M12345678': 'id', '여권 번호 m123a4567': 'id',
  '비밀번호는 abcd1234 입니다': 'secret', 'password: hunter2': 'secret', '"password": "hunter22"': 'secret', '비번 = asdfqwer': 'secret',
  '사업자등록번호 123-45-67890': 'biz', '신한은행 110-123-456789': 'account', '국민은행 12345678901234': 'account',
  '생일은 1960년 3월 2일': 'birth', '1960년 3월 2일생': 'birth', '60.3.2.생': 'birth',
  '원주시 무실로 12': 'address', '단구동 1234-5': 'address', '102동 504호에 사심': 'address', '경기도 성남시 분당구 판교역로 235': 'address', '서울 마포구 월드컵북로 396': 'address',
  '김민수 씨가 어제 방문함': 'name', '박영희님': 'name', '이순자 어르신 댁': 'name', '이용자 최서연은 혼자 산다': 'name', '정하늘 학생 상담': 'name', '홍길동(남, 45세)': 'name', '제 이름은 강지훈입니다': 'name', '남궁민수 씨': 'name',
  '김민수는 어제 병원에 갔다': 'name', '박영희에게 전화함': 'name', '김순자, 이철수, 박지영 참석': 'name',
};
for (const [text, type] of Object.entries(hit)) test(`찾음 ${type}: ${text}`, () => assert.ok(detect(text).some((s) => s.type === type), JSON.stringify(types(text))));
const miss = [
  '2026-12-24 회의록을 정리해 주세요', '예산은 1,234,567원이고 집행률은 45.6%입니다', '1588-1234로 전화하면 됩니다', '010-****-5678', '김○○ 어르신', '성명: 김*수',
  '신규 이용자 모집 안내문을 써 주세요', '고객님께 보낼 문자', '치매 어르신 프로그램을 추천해 주세요', '모든 학생이 참여할 수 있게', '장애 아동 지원 대상자 선정 기준',
  '어머님과 아버님께 드리는 글', '선생님, 안녕하세요', '하나님의 은혜', '여러분 안녕하세요', '앞으로 3주 동안', '추가로 2, 3번을 고쳐 주세요', '버전 1.2.3.4', '안정성과 유연성이 좋다', '이용자는 지원자와 소비자를 구분한다',
  '우리나라의 사회복지사는 몇 명인가요?', '사용자가 이미지를 올리면', '전화번호 정규식을 알려줘', '3동 건물', '주소를 입력하세요', '이메일 형식은 name@domain 입니다', '1712101234.567',
  '2600 2700 2800 2900', '3000 4000 5000 6000', '비밀번호는 SHA256으로 암호화해 주세요', '비밀번호는 2026년에 바꿨다', 'password: string;', '비밀번호는 어떻게 바꾸나요?', '여권 M 사이즈',
  '이 함수는 왜 undefined를 반환하나요? const a = items[0];', 'e7b1c2d3-1234-4567-8901-abcdefabcdef',
];
for (const text of miss) test(`지나침: ${text}`, () => assert.deepEqual(types(text), []));
test('민감정보는 사람을 알 수 있을 때만', () => {
  assert.deepEqual(types('김민수 씨는 치매가 있다'), ['name:김민수', 'sensitive:치매']);
  assert.deepEqual(types('치매 예방 수칙'), []);
  assert.deepEqual(types('치매 예방 수칙', { sensitiveAlone: true }), ['sensitive:치매']);
});
test('민감어·예외·끄기', () => {
  assert.deepEqual(types('한빛희망센터에서 만남', { custom: ['한빛희망센터', ' '] }), ['custom:한빛희망센터']);
  assert.deepEqual(types('대표번호 033-745-1234', { allow: ['033-745-1234'] }), []);
  assert.deepEqual(types('김민수 씨 010-2345-6789', { off: ['name'] }), ['phone:010-2345-6789']);
});
test('같은 값은 같은 표시, 번호는 이어 감', () => {
  const book = new Map(), tag = (t) => detect(t).map((s) => tagFor(s, book));
  assert.deepEqual(tag('김민수 씨와 박영희 씨, 김민수 씨'), ['[이름1]', '[이름2]', '[이름1]']);
  assert.deepEqual(tag('박영희 씨와 최서연 씨'), ['[이름2]', '[이름3]']);
  assert.deepEqual(detect('[이름1]과 [이름2]는 [전화번호1]로 연락'), []);
});
test('보이지 않는 글자가 끼어도 찾고, 원래 위치를 돌려줌', () => {
  for (const [text, value] of [['번호 900101\u200b-1234567 끝', '900101\u200b-1234567'], ['\ufeff010\u200b-1234-\u20605678', '010\u200b-1234-\u20605678'], ['김\u00ad민수 씨', '김\u00ad민수']]) {
    const [s] = detect(text); assert.equal(s?.value, value); assert.equal(text.slice(s.start, s.end), value);
  }
  const book = new Map(); assert.equal(tagFor(detect('김\u200b민수 씨')[0], book), tagFor(detect('김민수 씨')[0], book));
  assert.deepEqual(detect('010\u200b-1234-5678', { allow: ['010-1234-5678'] }), []);
});
test('가린 글은 다시 찾지 않음', () => {
  for (const text of ['비밀번호: hunter2!', '비번은 abcd1234', '여권번호: M12345678', '주소: 원주시 무실로 12', '계좌번호: 302-1234-5678-91', '성명: 김민수', '생년월일: 1952.04.18', 'password: hunter2']) {
    const book = new Map(); let out = text; for (const s of detect(text).reverse()) out = out.slice(0, s.start) + tagFor(s, book) + out.slice(s.end);
    assert.match(out, /\[.+1\]/, text); assert.deepEqual(detect(out), [], out);
  }
});
test('긴 글도 빠르게', () => {
  const long = '오늘은 원주시 중앙로에서 회의를 했다. 이용자 의견을 모아 다음 계획을 세운다. 1234 5678 가나다라 '.repeat(2000);
  const t = performance.now(); detect(long); const ms = performance.now() - t;
  console.log(`    ${long.length}자 ${ms.toFixed(0)}ms`); assert.ok(ms < 500);
  for (const evil of ['가'.repeat(50000), '1'.repeat(50000), '1-'.repeat(25000), 'a'.repeat(50000) + '@', '서울 '.repeat(15000), ' '.repeat(50000)]) { const s = performance.now(); detect(evil); assert.ok(performance.now() - s < 1500, evil.slice(0, 5) + ' ' + (performance.now() - s)); }
});
test('외부로 보내는 기능이 없음', () => {
  const dir = path.join(import.meta.dirname, '../extension'), m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.deepEqual(m.permissions, ['storage']); assert.equal(m.host_permissions, undefined); assert.equal(m.background, undefined);
  for (const f of fs.readdirSync(dir).filter((n) => /\.(?:js|html|css)$/.test(n))) {
    const code = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(code, /https?:\/\/|storage\.sync|sendMessage|importScripts|import\(/, f);
    // network.js는 페이지의 통신 함수를 감싸기만 하고 스스로 부르지 않는다
    assert.doesNotMatch(code, f === 'network.js' ? /[^.\w]fetch\(|new XMLHttpRequest|new WebSocket/ : /fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource|new Image/, f);
  }
});
console.log(failed ? `\n${failed}개 실패` : '\n모두 통과'); process.exit(failed ? 1 : 0);
