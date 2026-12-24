// 실제 크롬 시험: cd tests && npm install && npm run build && cd .. && node tests/chrome.test.mjs [화면을 저장할 폴더]
// chatgpt.com·claude.ai·gemini.google.com 주소를 가로채 시험용 채팅 화면을 보여 주고, 나가려는 요청을 모두 기록한다. 인터넷에는 아무것도 보내지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import { launch, sleep, until } from './browser.mjs';

const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7), shots = process.argv.slice(2).find((a) => !a.startsWith('--')), here = import.meta.dirname, root = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-shield-'));
const editorsJs = fs.readFileSync(path.join(here, 'fixtures/editors.js'));
const SITES = {
  chatgpt: { url: 'https://chatgpt.com/', editor: 'prosemirror', csp: "script-src 'self'; style-src 'self'", button: 'data-testid="send-button" aria-label="프롬프트 보내기"',
    deliver: `t => fetch('/backend-api/f/conversation', { method: 'POST', body: JSON.stringify({ action: 'next', parent_message_id: crypto.randomUUID(), messages: [{ id: crypto.randomUUID(), content: { parts: [t] } }] }) }).catch(() => { window.failed = true })` },
  claude: { url: 'https://claude.ai/new', editor: 'prosemirror', csp: "script-src 'self'; style-src 'self'", button: 'aria-label="메시지 보내기"',
    deliver: `t => fetch(new Request('/api/organizations/o/chat_conversations/c/completion', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: t, tools: [{ description: 'mail a@example.com' }] }) })).catch(() => { window.failed = true })` },
  gemini: { url: 'https://gemini.google.com/app', editor: 'quill', csp: "require-trusted-types-for 'script'; script-src 'self'", button: 'class="send-button submit" aria-label="Send message"',
    deliver: `t => { const x = new XMLHttpRequest(); x.open('POST', '/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate?rt=c'); x.onerror = () => { window.failed = true }; x.setRequestHeader('content-type', 'application/x-www-form-urlencoded'); x.send(new URLSearchParams({ 'f.req': JSON.stringify([null, JSON.stringify([[t, 0], ['ko'], ['c_1', 'r_2']])]), at: 'x' }).toString()) }` },
};
const page = (s) => `<!doctype html><meta charset="utf-8"><title>시험</title><link rel="stylesheet" href="/s.css"><body data-editor="${s.editor}"><main><h1>시험용 채팅 화면</h1><div id="editor"></div><button id="send" type="button" ${s.button}>▲</button><button id="stop" type="button" aria-label="중지">■</button><input id="file" type="file" multiple></main><script src="/page.js"></script><script src="/editors.js"></script>`;
const css = 'body{margin:0;font:16px "Malgun Gothic"}main{max-width:680px;margin:300px auto}#editor{border:1px solid #bbb;border-radius:20px;padding:14px;min-height:60px}.ql-clipboard{position:absolute;left:-9999px}.ProseMirror{outline:0;min-height:60px;white-space:pre-wrap}';

const browser = launch(path.join(root, 'p')); const guard = setTimeout(() => { console.log('실패: 90초 초과'); browser.kill(); process.exit(1); }, 90000);
const failures = [];
const { id } = await browser.cdp('Extensions.loadUnpacked', { path: path.join(here, '../extension') });
const zip = (entries) => { // docx·hwpx 흉내
  const locals = [], list = []; let at = 0;
  for (const [name, text] of Object.entries(entries)) {
    const n = Buffer.from(name), data = zlib.deflateRawSync(text), size = Buffer.byteLength(text), crc = zlib.crc32(text);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50); l.writeUInt16LE(8, 8); l.writeUInt32LE(crc, 14); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(size, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(size, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    locals.push(l, n, data); list.push(c, n); at += 30 + n.length + data.length;
  }
  const count = Object.keys(entries).length, e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50); e.writeUInt16LE(count, 8); e.writeUInt16LE(count, 10); e.writeUInt32LE(Buffer.concat(list).length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, ...list, e]);
};
const file = (name, data) => { const p = path.join(root, name); fs.writeFileSync(p, data); return p; };
const files = {
  clean: file('안내문.txt', '행사 안내입니다. 많은 참여 바랍니다.'), csv: file('명단.csv', '성명,연락처\n이철수,010-1111-2222\n'), euckr: file('옛명단.txt', Buffer.concat([Buffer.from([0xbc, 0xba, 0xb8, 0xed, 0x3a, 0x20]), Buffer.from('010-3333-4444')])),
  docx: file('상담.docx', zip({ 'word/document.xml': '<w:p><w:t>주민번호 520418-</w:t><w:t>1234567</w:t></w:p>' })), hwpx: file('기록.hwpx', zip({ 'Contents/section0.xml': '<hp:p><hp:t>이용자 김민수는 치매가 있다</hp:t></hp:p>' })),
  plainDocx: file('안내.docx', zip({ '[Content_Types].xml': '<a/>', 'word/document.xml': '<w:p><w:t>행사 안내</w:t></w:p>' })), picture: file('스캔붙임.docx', zip({ 'word/document.xml': '<w:p><w:t>붙임</w:t></w:p>', 'word/media/image1.png': 'x' })), hwpxPicture: file('스캔붙임.hwpx', zip({ 'BinData/image1.jpg': 'x', 'Contents/section0.xml': '<hp:p><hp:t>붙임</hp:t></hp:p>' })), rtf: file('메모.rtf', "{\\rtf1 \\'b1\\'e8}"),
  pdf: file('보고서.pdf', '%PDF-1.7'), named: file('김민수_상담일지.pdf', '%PDF-1.7'),
};

async function site(name) {
  const s = SITES[name], out = [];
  const tab = await browser.open(s.url, (r) => {
    const u = new URL(r.url);
    if (u.pathname === '/editors.js') return { type: 'text/javascript', body: editorsJs };
    if (u.pathname === '/page.js') return { type: 'text/javascript', body: `window.trustedTypes?.createPolicy('default', { createHTML: (h) => h }); window.deliver = ${s.deliver}; window.uploads = []; document.getElementById('file').addEventListener('change', (e) => { for (const f of e.target.files) { uploads.push(f.name); f.text().then((t) => fetch('/upload', { method: 'POST', body: f })) } }); document.addEventListener('drop', (e) => { e.preventDefault(); for (const f of e.dataTransfer.files) uploads.push('drop:' + f.name) }); document.addEventListener('dragover', (e) => e.preventDefault());` };
    if (u.pathname === '/s.css') return { type: 'text/css', body: css };
    if (r.method === 'GET' && s.url === r.url) return { type: 'text/html', headers: { 'content-security-policy': s.csp }, body: page(s) };
    if (u.pathname !== '/favicon.ico') out.push(decodeURIComponent((r.url + ' ' + (r.postData ?? '')).replaceAll('+', ' ').replace(/%(?![\dA-F]{2})/gi, '%25')));
    return { body: '{}' };
  });
  await until(() => tab.run('!!window.modelText && document.readyState === "complete"').catch(() => false), name + ' 화면');
  const test = async (title, fn) => {
    out.length = 0; await tab.run('window.sent = []; window.failed = false; window.uploads = []');
    try { await fn(); console.log('통과', name, title); }
    catch (e) { failures.push(`${name} ${title}`); console.log('실패', name, title, '\n   ', String(e.message).split('\n').slice(0, 10).join('\n    '), '\n    나간 요청:', out, '\n    상태:', await tab.run(`JSON.stringify({ open: PromptShieldDialog.isOpen(), focus: document.activeElement.outerHTML.slice(0, 90), hasFocus: document.hasFocus(), text: document.querySelector('#editor').innerText.slice(0, 60) })`, '프롬프트 쉴드'), '위치:', e.stack.split('\n').filter((l) => l.includes('chrome.test')).map((l) => l.match(/:(\d+:\d+)/)?.[1]).join(' ')); if (await isOpen()) await tab.key('Escape'); }
  };
  // 닫힌 shadow DOM은 페이지에서 볼 수 없으므로 DevTools로만 읽는다.
  const inside = async (fn, ...args) => {
    const { root: doc } = await tab.call('DOM.getDocument', { depth: -1, pierce: true }); let hit;
    (function walk(n) { if (n.nodeName === 'PROMPT-SHIELD') hit = n.shadowRoots?.[0]; [...n.children ?? []].forEach(walk); })(doc);
    if (!hit) return null;
    const { object } = await tab.call('DOM.resolveNode', { backendNodeId: hit.backendNodeId });
    return (await tab.call('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: fn, arguments: args.map((value) => ({ value })), returnByValue: true })).result.value;
  };
  const isOpen = () => inside('function(){return !!this.querySelector("dialog[open]")}');
  const opened = () => until(isOpen, '확인 창'); const closed = () => until(async () => !(await isOpen()), '창 닫힘');
  const dialogText = () => inside('function(){return this.querySelector("dialog").innerText}'); const toastText = () => inside('function(){return this.querySelector(".toast")?.innerText ?? ""}');
  const press = async (label) => { assert.ok(await inside('function(l){const b=[...this.querySelectorAll("dialog button")].find(b=>b.textContent===l); b?.click(); return !!b}', label), label + ' 단추 없음'); await closed(); };
  const mask = async () => { await inside('function(){this.querySelector(".toast")?.remove()}'); await press('가린 글로 바꾸기'); await until(async () => /바꿨습니다|직접 고쳐/.test(await toastText()), '가리기'); };
  const model = () => tab.run('modelText()'), sent = () => tab.run('sent'), focus = () => tab.run('document.querySelector("#editor [contenteditable], #editor textarea").focus()');
  const empty = async () => { await focus(); await tab.key('a', 2); await tab.run('document.execCommand("delete")'); await until(async () => !(await model()).trim(), '비우기'); };
  const write = async (text) => { await empty(); for (const [i, line] of text.split('\n').entries()) { if (i) await tab.key('Enter', 8); await tab.type(line); } await until(async () => (await model()).includes(text.split('\n').at(-1)), '입력'); };
  const clickSend = async () => { const [x, y] = await tab.run('(() => { document.getElementById("send").scrollIntoView({ block: "center" }); const r = document.getElementById("send").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()'); await tab.click(x, y); };
  const shot = async (n) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await sleep(200); fs.writeFileSync(path.join(shots, `${name}-${n}.png`), await tab.photo()); } };
  const noLeak = (...values) => { for (const v of values) assert.ok(!out.some((o) => o.includes(v)), `${v}이(가) 나감`); };

  await test('개인정보가 없으면 엔터·버튼 모두 그대로 전송', async () => {
    await write('치매 예방 프로그램을 추천해 주세요'); await tab.key('Enter'); await until(async () => (await sent()).length === 1, '엔터 전송');
    await write('두 번째 질문'); await clickSend(); await until(async () => (await sent()).length === 2, '버튼 전송'); await until(() => out.length === 2, '요청'); assert.equal(await isOpen() ?? false, false);
  });
  await test('엔터: 멈추고, 돌아가면 글이 그대로 남음', async () => {
    await write('김민수 씨(010-2345-6789)는 치매가 있어요'); await tab.key('Enter'); await opened(); const t = await dialogText();
    assert.match(t, /김민수/); assert.match(t, /010-2345-6789/); assert.match(t, /치매/); await shot('막음');
    await press('돌아가서 고치기'); assert.deepEqual(await sent(), []); assert.match(await model(), /김민수 씨\(010-2345-6789\)/); noLeak('김민수', '010-2345-6789');
  });
  await test('버튼: 가린 글로 바꾸고 다시 전송', async () => {
    await write('성명: 김민수\n연락처: 010-2345-6789\n김민수 씨의 보호자 박영희 씨'); await clickSend(); await opened(); await mask(); assert.equal(await model(), '성명: [이름1]\n연락처: [전화번호1]\n[이름1] 씨의 보호자 [이름2] 씨'); await shot('가림');
    await clickSend(); await until(() => out.length === 1, '요청'); noLeak('김민수', '박영희', '2345'); assert.match(out[0], /\[이름1\].*\[전화번호1\]/s);
  });
  await test('가린 직후에 쓴 글은 바꾸지 않음', async () => {
    await write('성명: 김민수'); await tab.key('Enter'); await opened(); await inside('function(){[...this.querySelectorAll("dialog button")].find((b) => b.textContent === "가린 글로 바꾸기").click()}');
    await until(async () => /\[이름1\]/.test(await model()), '첫 바퀴'); await tab.type(' 담당 오지훈 씨'); await sleep(300); assert.match(await model(), /오지훈/); assert.doesNotMatch(await model(), /김민수/); await empty();
  });
  await test('그대로 보내기: 한 번에 전송, 표시한 값만 허용', async () => {
    await write('박영희 씨에게 보낼 문자'); await tab.key('Enter'); await opened(); await press('그대로 보내기'); await until(() => out.length === 1, '요청'); assert.match(out[0], /박영희/);
    await write('박영희 씨와 최서연 씨'); await tab.key('Enter'); await opened(); assert.doesNotMatch(await dialogText(), /박영희/); await press('돌아가서 고치기'); noLeak('최서연');
  });
  await test('주민번호는 그대로 보낼 수 없음, 엔터를 계속 눌러도 안 나감', async () => {
    await write('520418-1234567 확인'); await tab.key('Enter'); await opened(); assert.doesNotMatch(await dialogText(), /그대로 보내기/);
    for (let i = 0; i < 3; i++) await tab.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', autoRepeat: true }); assert.equal(await isOpen(), true);
    await tab.key('Escape'); await closed(); await tab.key('Enter'); await opened(); await tab.key('Escape'); await closed(); assert.deepEqual(await sent(), []); noLeak('520418');
  });
  await test('화면을 못 막아도 요청 단계에서 막음', async () => {
    await empty(); await tab.run(`deliver('이순자 어르신 주민번호 450101-2345678')`); await opened(); assert.match(await dialogText(), /이순자/); await press('닫기');
    await until(() => tab.run('failed'), '사이트가 통신 오류로 앎'); assert.deepEqual(out, []);
  });
  await test('입력 중에 미리 보내는 요청을 막음(fetch·주소·beacon·XHR·WebSocket)', async () => {
    await write('강지훈 씨 문의'); const r = await tab.run(`(async () => { const r = []; const t = modelText();
      r.push(await fetch('/draft', { method: 'POST', body: JSON.stringify({ t }) }).then(() => 'ok', () => 'x')); r.push(await fetch('/suggest?q=' + encodeURIComponent(t)).then(() => 'ok', () => 'x')); r.push(await fetch('/b', { method: 'POST', body: new Blob([t], { type: 'text/plain' }) }).then(() => 'ok', () => 'x')); r.push(await fetch('/n', { method: 'POST', body: new TextEncoder().encode(t) }).then(() => 'ok', () => 'x'));
      r.push(navigator.sendBeacon('/beacon', t) ? 'ok' : 'x'); r.push(await new Promise((d) => { const x = new XMLHttpRequest(); x.open('POST', '/x'); x.onload = () => d('ok'); x.onerror = () => d('x'); x.send(t); })); r.push(await fetch('/ping', { method: 'POST', body: '{"a":1}' }).then((q) => q.json()).then(() => 'ok', () => 'x')); return r; })()`);
    assert.deepEqual(r, ['x', 'x', 'x', 'x', 'x', 'x', 'ok']); noLeak('강지훈'); assert.equal(out.length, 1); assert.match(await toastText(), /미리 보내려/); await empty();
  });
  await test('바로 읽을 수 없는 형식(Blob·스트림·압축)으로 보내도 막음', async () => {
    await write('강지훈 씨 문의'); const r = await tab.run(`(async () => { const r = [], t = modelText(), blob = () => new Blob([JSON.stringify({ t })], { type: 'application/json' });
      navigator.sendBeacon('/beacon', blob()); navigator.sendBeacon('/beacon', new Blob(['{"ok":1}'], { type: 'application/json' }));
      const xhr = (b) => new Promise((d) => { const x = new XMLHttpRequest(); x.open('POST', '/x'); x.onload = () => d('ok'); x.onerror = () => d('x'); x.send(b); }); r.push(await xhr(blob()), await xhr(new Blob(['{"ok":2}'], { type: 'application/json' })));
      const ws = new WebSocket('ws://127.0.0.1:9/'); const tell = (m) => { try { ws.send(m); return 'x'; } catch { return 'ok'; } }; r.push(tell(t), tell('hi')); ws.close(); return r; })()`); // 연결 전 WebSocket은 막히면 조용하고, 통과하면 오류가 난다
    assert.deepEqual(r, ['x', 'ok', 'x', 'ok']); await until(() => out.length === 2, '깨끗한 요청 두 개'); noLeak('강지훈'); await empty();
    const ask = (body) => tab.run(`failed = false; fetch('/backend-api/f/conversation', { method: 'POST', duplex: 'half', body: ${body} }).catch(() => { failed = true }); 0`);
    for (const body of ['new Blob(["이순자 어르신"]).stream()', 'new Uint8Array([31, 139, 8, 0, 255])']) { await ask(body); await opened(); assert.match(await dialogText(), /검사할 수 없는 요청[\s\S]*검사 못 함/); await press('닫기'); await until(() => tab.run('failed'), '막힘'); }
    assert.equal(out.length, 2);
  });
  await test('비밀번호: 가린 뒤에는 전송됨', async () => {
    await write('비밀번호: hunter2! 로 접속이 안 돼요'); await tab.key('Enter'); await opened(); await mask(); assert.equal(await model(), '비밀번호: [비밀키1] 로 접속이 안 돼요');
    await tab.key('Enter'); await until(() => out.length === 1, '요청'); noLeak('hunter2');
  });
  await test('보이지 않는 글자가 낀 번호도 가림', async () => {
    await write('번호는 010\u200b-2345-6789 입니다'); await tab.key('Enter'); await opened(); await mask(); assert.match(await model(), /^번호는 \[전화번호\d\] 입니다$/); await empty();
  });
  await test('전송 버튼이 없으면 상관없는 버튼을 누르지 않음', async () => {
    await tab.run(`window.wrong = 0; document.getElementById('send').hidden = true; for (const where of ['beforeend', 'afterbegin']) document.body.insertAdjacentHTML(where, '<nav style="height:900px"><button aria-label="전송 방법 대화 열기">저장 방법</button></nav>'); document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => wrong++; })`);
    await write('윤서연 씨 문의'); await tab.key('Enter'); await opened(); await press('그대로 보내기'); await until(async () => /한 번 더/.test(await toastText()), '안내'); assert.equal(await tab.run('wrong'), 0);
    await tab.key('Enter'); await until(() => out.length === 1, '다시 전송'); await tab.run(`document.getElementById('send').hidden = false; document.querySelectorAll('nav').forEach((n) => n.remove())`);
  });
  await test('긴 글 붙여넣기: 첨부로 바뀌지 않게 입력칸에 넣음', async () => {
    const long = Array.from({ length: 60 }, (_, i) => `${i}번 줄. 오늘 회의에서 나온 의견을 정리한 내용입니다.`).join('\n') + '\n담당 최서연 씨';
    await empty(); await tab.run(`window.pasted = 0; document.addEventListener('paste', () => pasted++, { capture: true, once: true })`);
    const took = await tab.run(`(() => { const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(long)}); const s = performance.now(); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); return performance.now() - s; })()`);
    await sleep(100); assert.equal(await tab.run('pasted'), 0); const got = await model(); assert.match(got, /최서연/); assert.equal(got.split('\n').filter((l) => /번 줄/.test(l)).length, 60); console.log(`    ${long.length}자 ${took.toFixed(0)}ms`);
    await clickSend(); await opened(); await mask(); assert.doesNotMatch(await model(), /최서연/); noLeak('최서연'); await empty();
  });

  await test('엑셀처럼 글자와 그림이 함께 복사된 표는 글자만 넣음', async () => {
    await empty(); await tab.run(`document.addEventListener('paste', (e) => { for (const f of e.clipboardData.files) uploads.push('paste:' + f.name) }); (() => { const d = new DataTransfer(); d.setData('text/plain', '성명\\t연락처\\n이철수\\t010-1111-2222'); d.items.add(new File(['x'], '표.png', { type: 'image/png' })); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) })()`);
    await until(async () => /이철수/.test(await model()), '글자 넣기'); assert.deepEqual(await tab.run('uploads'), []); await empty();
    const paste = (text, name) => tab.run(`(() => { const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(text)}); d.items.add(new File(['x'], ${JSON.stringify(name)}, { type: 'image/png' })); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) })()`);
    await paste('합계\\t100', '표.png'); await until(async () => /합계/.test(await model()), '깨끗한 표'); assert.deepEqual(await tab.run('uploads'), []); await empty();
    await paste('스캔.png', '스캔.png'); await opened(); assert.match(await dialogText(), /검사 못 함/); await press('확인했음, 올리기'); await until(async () => (await tab.run('uploads')).length, '확인한 파일'); assert.deepEqual(await tab.run('uploads'), ['paste:스캔.png']); await empty();
  });

  const { result: input } = await tab.call('Runtime.evaluate', { expression: 'document.getElementById("file")' });
  const choose = (...list) => tab.call('DOM.setFileInputFiles', { objectId: input.objectId, files: list }), uploads = () => tab.run('uploads');
  await test('파일: 깨끗하면 올라가고, 개인정보가 있으면 고르는 순간 멈춤', async () => {
    await choose(files.clean); await until(async () => (await uploads()).length, '올림'); assert.deepEqual(await uploads(), ['안내문.txt']); await until(() => out.length === 1, '업로드 요청');
    for (const [f, re] of [[files.csv, /이철수[\s\S]*010-1111-2222/], [files.euckr, /010-3333-4444/], [files.docx, /520418-1234567/], [files.hwpx, /김민수[\s\S]*치매/], [files.named, /김민수/]]) { await choose(f); await opened(); assert.match(await dialogText(), re); if (f === files.docx) { assert.doesNotMatch(await dialogText(), /그대로 올리기/); await shot('파일'); } await press('올리지 않기'); }
    assert.deepEqual(await uploads(), ['안내문.txt']); assert.equal(out.length, 1);
    await choose(files.pdf); await opened(); assert.match(await dialogText(), /검사 못 함/); await press('확인했음, 올리기'); await until(async () => (await uploads()).length === 2, 'PDF 올림');
    for (const f of [files.picture, files.hwpxPicture, files.rtf]) { await choose(f); await opened(); assert.match(await dialogText(), f === files.rtf ? /검사 못 함/ : /문서 안에 붙은 그림/); await press('올리지 않기'); }
    await choose(files.plainDocx); await until(async () => (await uploads()).length === 3, '그림 없는 문서'); assert.equal((await uploads())[2], '안내.docx');
  });
  await test('끌어다 놓기·문서에 없는 파일 칸도 멈춤', async () => {
    const drop = (n, t) => tab.run(`(() => { const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(t)}], ${JSON.stringify(n)}, { type: 'text/plain' })); document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })) })()`);
    await drop('메모.txt', '박영호 씨 010-7777-8888'); await opened(); await press('올리지 않기'); assert.deepEqual(await uploads(), []);
    await drop('메모2.txt', '회의 자료'); await until(async () => (await uploads()).length, '놓기'); assert.deepEqual(await uploads(), ['drop:메모2.txt']);
    assert.equal(await tab.run(`(() => { const i = document.createElement('input'); i.type = 'file'; i.click(); return i.isConnected })()`), true);
  });
  await test('개인정보 아님: 저장하고 이어서 전송', async () => {
    const who = { chatgpt: '한보람', claude: '한슬기', gemini: '한아름' }[name]; // 설정은 세 사이트가 함께 쓴다
    await write(who + ' 씨 관련'); await tab.key('Enter'); await opened(); await press('개인정보 아님'); await until(() => out.length === 1, '요청'); assert.ok(out[0].includes(who));
  });
  await test('페이지는 확인 창 내용과 설정을 볼 수 없음', async () => {
    await write('윤서준 씨 관련'); await tab.key('Enter'); await opened(); assert.equal(await tab.run('document.querySelector("prompt-shield").shadowRoot'), null); assert.equal(await tab.run('typeof PromptShieldDetector + typeof chrome?.storage'), 'undefinedundefined'); await press('돌아가서 고치기'); await empty();
  });
  assert.deepEqual(tab.errors.filter((e) => !/Failed to fetch/.test(e)), [], name + ' 콘솔 오류');
}

try {
  await Promise.all(Object.keys(SITES).filter((n) => !only || n === only).map((n) => site(n).catch((e) => { failures.push(`${n}: ${e.message}`); console.log('실패', n, e.stack); })));
  const popup = await browser.open(`chrome-extension://${id}/popup.html`); await until(() => popup.run('document.querySelectorAll("#types input").length === 12').catch(() => false), '설정 창');
  assert.match(await popup.run('document.getElementById("allow").value'), /한보람|한슬기|한아름/); assert.deepEqual(popup.errors, []);
  await popup.run(`document.getElementById('custom').value = '한빛사업\\n'; document.querySelector('#types [value=email]').click(); document.getElementById('custom').dispatchEvent(new Event('input', { bubbles: true }))`); await sleep(200);
  const saved = await popup.run('chrome.storage.local.get()'); assert.deepEqual([saved.custom, saved.off], [['한빛사업'], ['email']]); assert.ok(!/김민수|최서연|010/.test(JSON.stringify(saved)), '찾은 값이 저장됨'); console.log('통과 설정 저장, 찾은 값은 저장하지 않음');
  assert.equal(await popup.run(`fetch('https://example.com/').then(() => 'ok', () => 'x')`), 'x'); console.log('통과 설정 창에서도 외부 접속 불가');
  if (shots) { await popup.call('Emulation.setDeviceMetricsOverride', { width: 380, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(200); fs.writeFileSync(path.join(shots, '설정.png'), await popup.photo()); }
} catch (e) { failures.push(e.message); console.log('실패', e.stack); }
clearTimeout(guard); await browser.close(); fs.rm(root, { recursive: true, force: true }, () => {});
console.log(failures.length ? `\n${failures.length}개 실패` : '\n모두 통과'); process.exitCode = failures.length ? 1 : 0;
