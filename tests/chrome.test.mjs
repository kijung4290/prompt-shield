// 실제 크롬 시험: cd tests && npm install && npm run build && cd .. && node tests/chrome.test.mjs [화면을 저장할 폴더]
// chatgpt.com·claude.ai·gemini.google.com 주소를 가로채 시험용 채팅 화면을 보여 주고, 나가려는 요청을 모두 기록한다. 인터넷에는 아무것도 보내지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { launch, sleep, until } from './browser.mjs';

// 전송·설정(1)과 파일 글자 인식(2)은 서로 상관없으므로 크롬 두 개로 함께 돌린다.
const part = process.argv.find((a) => a.startsWith('--part='))?.slice(7);
if (!part) {
  const codes = await Promise.all(['1', '2'].map((n) => new Promise((done) => { spawn(process.execPath, [import.meta.filename, '--part=' + n, ...process.argv.slice(2)], { stdio: 'inherit' }).on('close', done); })));
  console.log(codes.some(Boolean) ? '\n전체: 실패 있음' : '\n전체 통과'); process.exit(codes.some(Boolean) ? 1 : 0);
}
const reading = part === '2', only = process.argv.find((a) => a.startsWith('--only='))?.slice(7), shots = process.argv.slice(2).find((a) => !a.startsWith('--')), here = import.meta.dirname, root = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-shield-'));
const editorsJs = fs.readFileSync(path.join(here, 'fixtures/editors.js'));
const SITES = {
  chatgpt: { url: 'https://chatgpt.com/', editor: 'prosemirror', csp: "default-src 'none'; connect-src 'self' ws://127.0.0.1:9; script-src 'self'; style-src 'self'; frame-src 'none'", button: 'data-testid="send-button" aria-label="프롬프트 보내기"',
    deliver: `t => fetch('/backend-api/f/conversation', { method: 'POST', body: JSON.stringify({ action: 'next', parent_message_id: crypto.randomUUID(), messages: [{ id: crypto.randomUUID(), content: { parts: [t] } }] }) }).catch(() => { window.failed = true })` },
  claude: { url: 'https://claude.ai/new', editor: 'prosemirror', csp: "default-src 'none'; connect-src 'self' ws://127.0.0.1:9; script-src 'self'; style-src 'self'; frame-src 'none'", button: 'aria-label="메시지 보내기"',
    deliver: `t => fetch(new Request('/api/organizations/o/chat_conversations/c/completion', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: t, tools: [{ description: 'mail a@example.com' }] }) })).catch(() => { window.failed = true })` },
  gemini: { url: 'https://gemini.google.com/app', editor: 'quill', csp: "require-trusted-types-for 'script'; script-src 'self'", button: 'class="send-button submit" aria-label="Send message"',
    deliver: `t => { const x = new XMLHttpRequest(); x.open('POST', '/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate?rt=c'); x.onerror = () => { window.failed = true }; x.setRequestHeader('content-type', 'application/x-www-form-urlencoded'); x.send(new URLSearchParams({ 'f.req': JSON.stringify([null, JSON.stringify([[t, 0], ['ko'], ['c_1', 'r_2']])]), at: 'x' }).toString()) }` },
};
const page = (s) => `<!doctype html><meta charset="utf-8"><title>시험</title><link rel="stylesheet" href="/s.css"><body data-editor="${s.editor}"><main><h1>시험용 채팅 화면</h1><div id="editor"></div><button id="send" type="button" ${s.button}>▲</button><button id="stop" type="button" aria-label="중지">■</button><input id="file" type="file" multiple></main><script src="/page.js"></script><script src="/editors.js"></script>`;
const css = 'body{margin:0;font:16px "Malgun Gothic"}main{max-width:680px;margin:300px auto}#editor{border:1px solid #bbb;border-radius:20px;padding:14px;min-height:60px}.ql-clipboard{position:absolute;left:-9999px}.ProseMirror{outline:0;min-height:60px;white-space:pre-wrap}';

const browser = launch(path.join(root, 'p')); const guard = setTimeout(() => { console.log('실패: 2분 초과'); browser.kill(); process.exit(1); }, 120000);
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

/** 옛 한글 문서(HWP 5) 흉내: OLE 상자 안에 FileHeader와 BodyText/Section0 */
function hwp(lines, flags = 0) {
  const record = (tag, data) => { const h = Buffer.alloc(8); h.writeUInt32LE((tag | (0xFFF << 20)) >>> 0, 0); h.writeUInt32LE(data.length, 4); return Buffer.concat([h, data]); };
  const control = Buffer.alloc(16); control.writeUInt16LE(11, 0); control.writeUInt16LE(11, 14); // 표가 있던 자리(여덟 칸)
  let body = Buffer.concat(lines.map((l) => record(67, Buffer.concat([control, Buffer.from(l + '\r', 'utf16le')])))); body = Buffer.concat([body, record(1, Buffer.alloc(Math.max(4096 - body.length, 0) + 8))]);
  const head = Buffer.alloc(256); head.write('HWP Document File'); head.writeUInt32LE(flags, 36);
  const pad = (b, n) => Buffer.concat([b, Buffer.alloc((n - (b.length % n)) % n)]), big = pad(body, 512), n = big.length / 512, END = 0xFFFFFFFE, NONE = 0xFFFFFFFF;
  const entry = (name, type, child, right, start, size) => { const e = Buffer.alloc(128); e.write(name, 'utf16le'); e.writeUInt16LE(name.length * 2 + 2, 64); e[66] = type; e.writeUInt32LE(NONE, 68); e.writeUInt32LE(right, 72); e.writeUInt32LE(child, 76); e.writeUInt32LE(start, 116); e.writeUInt32LE(size, 120); return e; };
  const dir = Buffer.concat([entry('Root Entry', 5, 1, NONE, 3, 256), entry('FileHeader', 2, NONE, 2, 0, 256), entry('BodyText', 1, 3, NONE, 0, 0), entry('Section0', 2, NONE, NONE, 4, body.length)]); // 0: FAT, 1: 목록, 2: 작은 FAT, 3: 작은 내용, 4~: 본문
  const fat = Buffer.alloc(512, 0xFF); [0xFFFFFFFD, END, END, END, ...Array.from({ length: n }, (_, i) => (i === n - 1 ? END : i + 5))].forEach((v, i) => fat.writeUInt32LE(v, i * 4));
  const mini = Buffer.alloc(512, 0xFF); [1, 2, 3, END].forEach((v, i) => mini.writeUInt32LE(v, i * 4));
  const top = Buffer.alloc(512, 0xFF); Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(top); top.fill(0, 8, 76); [[24, 0x3E], [26, 3], [28, 0xFFFE], [30, 9], [32, 6]].forEach(([at, v]) => top.writeUInt16LE(v, at)); [[44, 1], [48, 1], [56, 4096], [60, 2], [64, 1], [68, END], [72, 0], [76, 0]].forEach(([at, v]) => top.writeUInt32LE(v, at));
  return Buffer.concat([top, fat, dir, mini, pad(head, 512), big]);
}
/** 지어낸 신청서로 그림과 PDF를 그 자리에서 만든다. */
async function makePapers() {
  const form = `<div id="f" style="width:640px;padding:36px;background:#fff;font:19px/1.9 'Malgun Gothic'"><h2>서비스 이용 신청서</h2><table border="1" style="border-collapse:collapse;width:100%"><tr><td>성 명</td><td>김민수</td><td>생년월일</td><td>1952.04.18</td></tr><tr><td>주민등록번호</td><td colspan="3">520418-1234567</td></tr><tr><td>연 락 처</td><td>010-2345-6789</td><td>보호자</td><td>오순덕</td></tr></table><p>위 대상자는 치매 진단을 받아 돌봄이 필요합니다.</p></div>`;
  const tab = await browser.open('about:blank'), show = (html, style = '') => tab.run(`document.body.style.margin = 0; document.body.innerHTML = ${JSON.stringify(html)}; document.body.firstChild.style.cssText += ${JSON.stringify(style)}; Promise.all([...document.images].map((i) => i.decode())).then(() => 0)`);
  const photo = async (name) => { await tab.call('Emulation.setDeviceMetricsOverride', { width: 760, height: 520, deviceScaleFactor: 1.5, mobile: false }); await sleep(150); const data = await tab.photo(); files[name] = file(name + '.png', data); return data; };
  const pdf = async (name) => { files[name] = file(name + '.pdf', Buffer.from((await tab.call('Page.printToPDF', { printBackground: true })).data, 'base64')); };
  await show(form); await pdf('글자PDF'); const scan = await photo('신청서사진');
  await show(form, ';transform:rotate(1.6deg) translate(20px,12px);filter:blur(.6px) contrast(.75) brightness(.9);'); await photo('기운사진');
  await show('<div style="font:30px Malgun Gothic;padding:40px"><h1>행사 안내</h1><p>많은 참여 바랍니다.</p></div>'); await pdf('깨끗PDF'); await photo('안내사진');
  await show(`<div><img style="width:100%" src="data:image/png;base64,${scan.toString('base64')}"></div>`); await pdf('스캔PDF');
  files.그림문서 = file('그림문서.docx', zip({ 'word/document.xml': '<w:p><w:t>붙임</w:t></w:p>', 'word/media/image1.png': scan }));
  files.엑셀 = file('명단.xlsx', zip({ 'xl/sharedStrings.xml': '<sst><si><t>성명</t></si><si><t>연락처</t></si><si><r><t>봉</t></r><r><t>하늬</t></r></si></sst>', 'xl/worksheets/sheet1.xml': '<sheetData><row r="1"><c r="B1" t="s"><v>0</v></c><c r="D1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>1</v></c><c r="B2" t="s"><v>2</v></c><c r="C2"/><c r="D2"><v>1023456789</v></c></row></sheetData>' }));
  // 앞말이 붙은 엑셀, 빈 줄, 인쇄 머리글
  files.엑셀2 = file('명단2.xlsx', zip({ 'xl/sharedStrings.xml': '<x:sst><x:si><x:t>성명</x:t></x:si><x:si><x:t>탁리안</x:t></x:si></x:sst>', 'xl/worksheets/sheet1.xml': '<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="inlineStr"><x:is><x:t>비고</x:t></x:is></x:c></x:row><x:row r="2"></x:row><x:row r="3"><x:c r="A3" t="s"><x:v>1</x:v></x:c><x:c r="B3"><x:v>1</x:v></x:c></x:row></x:sheetData><x:headerFooter><x:oddHeader>&amp;C담당 010-5555-6666</x:oddHeader></x:headerFooter></x:worksheet>' }));
  const broken = zip({ 'word/document.xml': '<w:p><w:t>주민번호 520418-1234567</w:t></w:p>', 'word/media/image1.bmp': 'x'.repeat(200) }); broken.fill(0xFF, broken.indexOf('image1.bmp') + 10, broken.indexOf('image1.bmp') + 13); files.깨진그림 = file('깨진그림.docx', broken);
  // 서식 칸에 값을 입력한 PDF, 팩스처럼 1비트로 스캔한 PDF
  const rawPdf = (objects) => Buffer.concat([Buffer.from('%PDF-1.7\n'), ...objects.flatMap(([dict, stream], i) => [Buffer.from(`${i + 1} 0 obj\n${dict}\n`), ...(stream ? [Buffer.from('stream\n'), stream, Buffer.from('\nendstream\n')] : []), Buffer.from('endobj\n')]), Buffer.from('trailer <</Root 1 0 R>>\n%%EOF')]);
  const text16 = (t) => '<FEFF' + [...t].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '>', content = Buffer.from('BT /F1 14 Tf 50 700 Td (Application form for the community service program) Tj ET');
  files.입력서식 = file('입력서식.pdf', rawPdf([['<</Type/Catalog/Pages 2 0 R/AcroForm<</Fields[5 0 R]>>>>'], ['<</Type/Pages/Kids[3 0 R]/Count 1>>'], ['<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents 4 0 R/Resources<</Font<</F1 6 0 R>>>>/Annots[5 0 R]>>'], [`<</Length ${content.length}>>`, content], [`<</Type/Annot/Subtype/Widget/FT/Tx/T${text16('성명')}/V${text16('봉하늬 010-7777-1234')}/Rect[50 600 300 620]/P 3 0 R>>`], ['<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']]));
  await show(form); await tab.call('Emulation.setDeviceMetricsOverride', { width: 760, height: 520, deviceScaleFactor: 2, mobile: false }); await sleep(150); const sheet = (await tab.photo()).toString('base64');
  const bits = await tab.run(`(async () => { const i = new Image(); i.src = 'data:image/png;base64,${sheet}'; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data, w = Math.ceil(c.width / 8), o = new Uint8Array(w * c.height); for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4] > 140) o[y * w + (x >> 3)] |= 128 >> (x & 7); let s = ''; for (const b of o) s += String.fromCharCode(b); return [c.width, c.height, btoa(s)]; })()`);
  const mask = Buffer.from(bits[2], 'base64'), draw = Buffer.from('q 570 0 0 390 15 380 cm /I Do Q');
  files.팩스PDF = file('팩스PDF.pdf', rawPdf([['<</Type/Catalog/Pages 2 0 R>>'], ['<</Type/Pages/Kids[3 0 R]/Count 1>>'], ['<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents 4 0 R/Resources<</XObject<</I 5 0 R>>>>>>'], [`<</Length ${draw.length}>>`, draw], [`<</Type/XObject/Subtype/Image/ImageMask true/Width ${bits[0]}/Height ${bits[1]}/BitsPerComponent 1/Length ${mask.length}>>`, mask]]));
  const strip = async (name, w, h, html) => { await show(html); await tab.call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(200); files[name] = file(name + '.png', await tab.photo()); };
  await strip('한줄캡처', 600, 44, '<div style="font:20px/44px Malgun Gothic;padding-left:12px;background:#fff">연락처 010-2345-6789 로 전화 주세요</div>');
  await strip('긴캡처', 520, 4200, '<div style="font:19px/2 Malgun Gothic;padding:20px;background:#fff;height:4200px">' + Array.from({ length: 80 }, (_, i) => (i === 74 ? '<p>주민번호는 520418-1234567 입니다</p>' : '<p style="margin:0 0 12px">오늘 회의 내용을 정리해 주세요</p>')).join('') + '</div>');
  files.한글 = file('기록.hwp', hwp(['상담 기록', '성 명', '김민수', '치매가 있음'])); files.배포용 = file('배포용.hwp', hwp(['x'], 4)); files.깨끗한글 = file('안내.hwp', hwp(['행사 안내', '많은 참여 바랍니다.']));
}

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
  const test = async (title, fn, isReading = false) => {
    if (isReading !== reading) return;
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
    await paste('스캔.png', '스캔.png'); await opened(); assert.match(await dialogText(), /직접 확인/); await press('확인했음, 올리기'); await until(async () => (await tab.run('uploads')).length, '확인한 파일'); assert.deepEqual(await tab.run('uploads'), ['paste:스캔.png']); await empty();
  });

  const { result: input } = await tab.call('Runtime.evaluate', { expression: 'document.getElementById("file")' });
  const choose = (...list) => tab.call('DOM.setFileInputFiles', { objectId: input.objectId, files: list }), uploads = () => tab.run('uploads');
  await test('파일: 깨끗하면 올라가고, 개인정보가 있으면 고르는 순간 멈춤', async () => {
    await choose(files.clean); await until(async () => (await uploads()).length, '올림'); assert.deepEqual(await uploads(), ['안내문.txt']); await until(() => out.length === 1, '업로드 요청');
    for (const [f, re] of [[files.csv, /이철수[\s\S]*010-1111-2222/], [files.euckr, /010-3333-4444/], [files.docx, /520418-1234567/], [files.hwpx, /김민수[\s\S]*치매/], [files.named, /김민수/]]) { await choose(f); await opened(); assert.match(await dialogText(), re); if (f === files.docx) { assert.doesNotMatch(await dialogText(), /그대로 올리기/); await shot('파일'); } await press('올리지 않기'); }
    assert.deepEqual(await uploads(), ['안내문.txt']); assert.equal(out.length, 1);
    await choose(files.pdf); await opened(); assert.match(await dialogText(), /직접 확인[\s\S]*읽지 못함/); await press('확인했음, 올리기'); await until(async () => (await uploads()).length === 2, 'PDF 올림');
    for (const f of [files.picture, files.hwpxPicture, files.rtf]) { await choose(f); await opened(); assert.match(await dialogText(), /직접 확인[\s\S]*읽지 못함/); await press('올리지 않기'); }
    await choose(files.plainDocx); await until(async () => (await uploads()).length === 3, '그림 없는 문서'); assert.equal((await uploads())[2], '안내.docx');
  });
  if (name === 'claude') await test('PDF·HWP·사진·엑셀도 PC 안에서 읽어 검사', async () => {
    const waitOpen = (what) => until(isOpen, what, 45000), began = Date.now(), times = [];
    for (const [f, wants, ask] of [['엑셀', ['봉하늬', '1023456789']], ['한글', ['김민수', '치매']], ['배포용', ['배포용 문서라 읽지 못함'], true], ['글자PDF', ['김민수', '520418-1234567', '010-2345-6789', '오순덕']], ['신청서사진', ['김민수', '520418-1234567', '010-2345-6789', '오순덕', '놓칠 수 있음']], ['기운사진', ['김민수', '520418-1234567', '010-2345-6789']], ['그림문서', ['520418-1234567', '놓칠 수 있음']], ['스캔PDF', ['520418-1234567', '010-2345-6789']], ['안내사진', ['찾지 못했습니다', '놓칠 수 있음'], true]]) {
      const t = Date.now(); await choose(files[f]); await waitOpen(f); times.push(f + ' ' + ((Date.now() - t) / 1000).toFixed(1) + '초'); const text = await dialogText(); for (const w of wants) assert.ok(text.includes(w), `${f}: ${w} 없음\n${text}`); if (f === '스캔PDF') await shot('스캔'); assert.equal(/확인했음, 올리기/.test(text), !!ask, f); await press('올리지 않기');
    }
    assert.deepEqual(await uploads(), []); for (const f of ['깨끗PDF', '깨끗한글']) { const n = (await uploads()).length; await choose(files[f]); await until(async () => (await uploads()).length > n, f, 20000); }
    console.log('    ' + times.join(', ') + ` (모두 ${((Date.now() - began) / 1000).toFixed(0)}초)`); noLeak('김민수', '520418');
  }, true);
  if (name === 'gemini') await test('읽지 못한 것을 깨끗하다고 넘기지 않음', async () => {
    const times = [];
    for (const [f, wants, hard] of [['엑셀2', ['탁리안', '010-5555-6666']], ['깨진그림', ['520418-1234567', '1개는 읽지 못함'], true], ['입력서식', ['봉하늬', '010-7777-1234']], ['팩스PDF', ['520418-1234567', '010-2345-6789'], true], ['한줄캡처', ['010-2345-6789']], ['긴캡처', ['520418-1234567'], true]]) {
      const t = Date.now(); await choose(files[f]); await until(isOpen, f, 45000); times.push(f + ' ' + ((Date.now() - t) / 1000).toFixed(1) + '초'); const text = await dialogText(); for (const w of wants) assert.ok(text.includes(w), `${f}: ${w} 없음\n${text}`); if (hard) assert.doesNotMatch(text, /그대로 올리기|확인했음/); await press('올리지 않기');
    }
    assert.deepEqual(await uploads(), []); console.log('    ' + times.join(', '));
  }, true);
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

/** 확장이 쓰는 저장 파일을 직접 뒤져, 원문이 남은 말을 돌려준다. */
function onDisk(words) {
  const base = path.join(root, 'p/Default'), data = [];
  for (const dir of [path.join(base, 'Local Extension Settings', id), path.join(base, 'IndexedDB')]) if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir, { recursive: true })) { const p = path.join(dir, f); if (!f.endsWith('LOCK') && fs.statSync(p).isFile()) data.push(fs.readFileSync(p)); }
  assert.ok(data.length > 2, '저장 파일을 찾지 못함'); return words.filter((w) => data.some((d) => d.includes(Buffer.from(w)) || d.includes(Buffer.from(w, 'utf16le'))));
}

try {
  if (reading) await makePapers();
  await Promise.all(Object.keys(SITES).filter((n) => (!only || n === only) && !(reading && n === 'chatgpt')).map((n) => site(n).catch((e) => { failures.push(`${n}: ${e.message}`); console.log('실패', n, e.stack); })));
  if (reading) throw 'done';
  const popup = await browser.open(`chrome-extension://${id}/popup.html`); await until(() => popup.run('document.querySelectorAll("#types input").length === 12').catch(() => false), '설정 창');
  const click = (id) => popup.run(`document.getElementById('${id}').click()`), count = (n) => until(async () => (await popup.run('document.getElementById("count").textContent')) === String(n), '예외 ' + n + '개');
  await count(3); assert.doesNotMatch(await popup.run('document.documentElement.outerHTML'), /한보람|한슬기|한아름/); assert.deepEqual(popup.errors, []);
  await popup.run(`document.getElementById('word').value = '한보람'`); await click('drop'); await count(2); await popup.run(`document.getElementById('word').value = '033-745-1234'`); await click('add'); await count(3); console.log('통과 예외 값은 개수만 보이고, 같은 말을 적어 빼거나 더함');
  await popup.run(`document.getElementById('custom').value = '한빛사업\\n'; document.querySelector('#types [value=email]').click(); document.getElementById('custom').dispatchEvent(new Event('input', { bubbles: true }))`); await until(async () => /저장/.test(await popup.run('document.getElementById("saved").textContent')), '저장'); await sleep(600);
  const opened = () => popup.run("chrome.runtime.sendMessage({ type: 'open' })"), saved = await popup.run('chrome.storage.local.get()');
  assert.deepEqual(Object.keys(saved).sort(), ['allowSend', 'off', 'sensitiveAlone', 'vault']); assert.deepEqual(saved.off, ['email']); assert.deepEqual((await opened()).custom, ['한빛사업']); assert.ok(!/한빛사업|김민수|최서연|한슬기|한아름|033|010/.test(JSON.stringify(saved)), '원문이 저장됨'); console.log('통과 저장소에 원문이 없음');
  // 0.3.0에서 올라온 경우: 원문을 옮기고 지운다
  await popup.run("chrome.storage.local.set({ allow: ['옛예외이름', '033-111-2222'], custom: ['옛민감어'] })"); await sleep(200); assert.deepEqual(onDisk(['옛예외이름', '옛민감어']), ['옛예외이름', '옛민감어'], '시험이 원문을 찾아낼 수 있어야 함'); let state = await opened(); assert.equal(state.allow.length, 5); assert.deepEqual(state.custom, ['한빛사업', '옛민감어']); assert.deepEqual(await popup.run("chrome.storage.local.get(['allow', 'custom'])"), {}); console.log('통과 예전 버전이 저장한 원문을 바꾸고 지움');
  // 옮기던 중 저장소를 비운 직후 크롬이 꺼진 상황
  await popup.run(`(async () => { const { vault } = await chrome.storage.local.get('vault'); const o = indexedDB.open('prompt-shield', 1); await new Promise((d) => { o.onsuccess = d; }); const tx = o.result.transaction('keys', 'readwrite'); tx.objectStore('keys').put({ vault, settings: { off: ['email'], sensitiveAlone: false, allowSend: true } }, 'moving'); await new Promise((d) => { tx.oncomplete = d; }); o.result.close(); await chrome.storage.local.clear(); })()`);
  state = await opened(); assert.equal(state.allow.length, 5); assert.deepEqual(state.custom, ['한빛사업', '옛민감어']); assert.equal(state.lost, undefined); assert.deepEqual((await popup.run('chrome.storage.local.get()')).off, ['email']); console.log('통과 옮기다 꺼져도 등록한 말을 잃지 않음');
  const again = await browser.open(SITES.chatgpt.url, (r) => (r.url === SITES.chatgpt.url ? { type: 'text/html', body: '<!doctype html><meta charset="utf-8"><textarea></textarea><button aria-label="Send" onclick="window.sent = (window.sent ?? 0) + 1">보내기</button>' } : { body: '{}' })); await sleep(700);
  const tryText = (t) => again.run(`(() => { window.sent = 0; document.querySelector('textarea').value = ${JSON.stringify(t)}; document.querySelector('button').click(); return window.sent; })()`), shut = async () => { await again.key('Escape'); await sleep(150); };
  assert.equal(await tryText('대표번호 033-111-2222'), 1); assert.equal(await tryText('한슬기 씨 문의'), 1); assert.equal(await tryText('한보람 씨 문의'), 0); await shut(); assert.equal(await tryText('옛민감어 관련'), 0); await shut(); console.log('통과 새 탭에서도 예외 값과 꼭 막을 말이 그대로 적용됨');
  await click('clear'); await count(0); await sleep(300); assert.equal(await tryText('한슬기 씨 문의'), 0); await shut(); console.log('통과 모두 지우면 열려 있던 탭에도 바로 적용');
  assert.equal(await popup.run("chrome.runtime.sendMessage({ type: 'allow', hash: '한보람' })"), null); assert.equal((await opened()).allow.length, 0); console.log('통과 원문을 지문 자리에 넣으려 하면 거절');
  await popup.run("chrome.storage.local.set({ vault: { iv: 'AAAAAAAAAAAAAAAA', data: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' } })"); state = await opened(); assert.equal(state.lost, true); assert.deepEqual(state.custom, []); console.log('통과 열 수 없는 금고는 비우고 알림'); await popup.run("chrome.runtime.sendMessage({ type: 'custom', custom: ['지울말'] })"); state = await popup.run("chrome.runtime.sendMessage({ type: 'reset' })"); assert.deepEqual([state.custom, state.allow, state.lost], [[], [], undefined]); assert.deepEqual((await opened()).secret, state.secret); console.log('통과 비우고 다시 시작');
  await popup.run("chrome.runtime.sendMessage({ type: 'custom', custom: ['디스크검사어'] })"); assert.equal((await opened()).lost, undefined);
  const { targetInfos } = await browser.cdp('Target.getTargets'), worker = targetInfos.find((t) => t.type === 'service_worker' && t.url.includes(id)); assert.ok(worker);
  const { sessionId } = await browser.cdp('Target.attachToTarget', { targetId: worker.targetId, flatten: true }); assert.equal((await browser.cdp('Runtime.evaluate', { expression: "fetch('https://example.com/').then(() => 'ok', () => 'x')", awaitPromise: true, returnByValue: true }, sessionId)).result.value, 'x'); console.log('통과 금고지기도 외부 접속 불가');
  assert.equal(await popup.run(`fetch('https://example.com/').then(() => 'ok', () => 'x')`), 'x'); console.log('통과 설정 창에서도 외부 접속 불가');
  const room = await browser.open(`chrome-extension://${id}/reader.html`); await sleep(500);
  assert.deepEqual(await room.run(`Promise.all([fetch('https://example.com/').then(() => 'ok', () => 'x'), new Promise((d) => { const i = new Image(); i.onload = () => d('ok'); i.onerror = () => d('x'); i.src = 'https://example.com/a.png'; }), new Promise((d) => { try { const w = new WebSocket('wss://example.com/'); w.onopen = () => d('ok'); w.onerror = () => d('x'); } catch { d('x'); } }), import('https://example.com/a.js').then(() => 'ok', () => 'x')])`), ['x', 'x', 'x', 'x']);
  assert.ok(room.errors.length === 0); console.log('통과 파일 읽는 방은 외부 접속 불가(fetch·그림·WebSocket·스크립트)');
  if (shots) { await popup.call('Emulation.setDeviceMetricsOverride', { width: 380, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(200); fs.writeFileSync(path.join(shots, '설정.png'), await popup.photo()); }
} catch (e) { if (e !== 'done') { failures.push(e.message); console.log('실패', e.stack); } }
await browser.close();
if (!reading) {
// 크롬을 끈 뒤 디스크에 원문이 남았는지 직접 찾는다
try {
  assert.deepEqual(onDisk(['한보람', '한슬기', '한아름', '한빛사업', '디스크검사어', '033-745-1234', '옛예외이름', '033-111-2222', '옛민감어']), []); console.log('통과 크롬을 끈 뒤 디스크에도 원문 없음');
} catch (e) { failures.push(e.message); console.log('실패', e.message); }
// 금고지기가 답하지 않으면 보내지 않는다
try {
  const copy = path.join(root, 'silent'); fs.cpSync(path.join(here, '../extension'), copy, { recursive: true }); fs.writeFileSync(path.join(copy, 'background.js'), 'let ready = false, slow = 0; chrome.runtime.onMessage.addListener((m, s, reply) => { if (m.type === "ready") ready = true; if (m.type === "slow") slow = 1500; setTimeout(() => reply(ready ? { secret: "A".repeat(43) + "=", allow: [], custom: ["막을말"] } : null), m.type === "open" ? slow : 0); return true; });');
  const second = launch(path.join(root, 'q')); const { id: other } = await second.cdp('Extensions.loadUnpacked', { path: copy });
  const tab = await second.open(SITES.chatgpt.url, (r) => (r.url === SITES.chatgpt.url ? { type: 'text/html', body: '<!doctype html><meta charset="utf-8"><textarea>평범한 질문</textarea><button aria-label="Send" onclick="window.sent = 1">보내기</button>' } : { body: '{}' })); await sleep(700);
  await tab.run("document.querySelector('button').click()"); assert.equal(await tab.run('window.sent'), undefined); assert.equal(await tab.run("fetch('/backend-api/f/conversation', { method: 'POST', body: '{}' }).then(() => 'ok', () => 'x')"), 'x'); console.log('통과 등록한 말을 읽지 못하면 전송을 막음');
  assert.equal(await tab.run("document.querySelector('textarea').value = '연락처 010-2345-6789'; fetch('/draft', { method: 'POST', body: '010-2345-6789' }).then(() => 'ok', () => 'x')"), 'x'); console.log('통과 그동안에도 입력 중 새는 요청은 기본 규칙으로 막음');
  const panel = await second.open(`chrome-extension://${other}/popup.html`); await until(() => panel.run("!document.getElementById('reset').hidden").catch(() => false), '복구 단추'); assert.equal(await panel.run("document.getElementById('custom').disabled"), true); console.log('통과 목록을 읽지 못하면 덮어쓰지 못하게 잠그고 복구 단추를 보임');
  await panel.run("chrome.runtime.sendMessage({ type: 'ready' })"); await tab.run("document.querySelector('textarea').value = '평범한 질문'"); await until(() => tab.run("document.querySelector('button').click(), window.sent === 1"), '다시 전송', 8000); await tab.run("window.sent = 0; document.querySelector('textarea').value = '막을말 관련'; document.querySelector('button').click()"); assert.equal(await tab.run('window.sent'), 0); 
  // 금고가 늦게 열려도 한 번만 누르면 된다
  await panel.run("chrome.runtime.sendMessage({ type: 'slow' })"); const page = (r) => (r.url === SITES.chatgpt.url ? { type: 'text/html', body: '<!doctype html><meta charset="utf-8"><textarea>평범한 질문</textarea><button aria-label="Send" onclick="window.sent = (window.sent ?? 0) + 1">보내기</button>' } : { body: '{}' });
  const late = await second.open(SITES.chatgpt.url, page); await until(() => late.run("!!document.querySelector('button')").catch(() => false), '늦은 화면'); await late.run("document.querySelector('button').click()"); assert.equal(await late.run('window.sent'), undefined); await until(() => late.run('window.sent === 1'), '이어서 전송'); await sleep(300); assert.equal(await late.run('window.sent'), 1);
  const edited = await second.open(SITES.chatgpt.url, page); await until(() => edited.run("!!document.querySelector('button')").catch(() => false), '늦은 화면 2'); await edited.run("document.querySelector('button').click(); document.querySelector('textarea').value = '고친 질문'"); await sleep(2200); assert.equal(await edited.run('window.sent'), undefined); console.log('통과 금고가 늦게 열리면 기다렸다가 이어서 보내고, 그사이 고친 글은 보내지 않음');
  await second.close(); console.log('통과 새로고침 없이 다시 읽어 전송이 풀림');
} catch (e) { failures.push(e.message); console.log('실패', e.stack); }
}
clearTimeout(guard); fs.rm(root, { recursive: true, force: true }, () => {});
console.log(failures.length ? `${part}부 ${failures.length}개 실패` : `${part}부 모두 통과`); process.exitCode = failures.length ? 1 : 0;
