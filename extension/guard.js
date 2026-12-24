// 전송 막이 본체(격리된 세계). 전송 버튼·엔터, 붙여넣기, 파일, 나가는 요청을 검사한다.
// 입력한 글과 찾은 값은 이 탭의 메모리에만 두고 저장하지 않는다. 등록한 말은 background.js가 암호화해 둔다.
(() => {
  const { TYPES, detect, tagFor, clean } = globalThis.PromptShieldDetector;
  const { readFile } = globalThis.PromptShieldFiles;
  const { hasher } = globalThis.PromptShieldHash;
  const { ask, toast, isOpen } = globalThis.PromptShieldDialog;

  const EDITOR = 'textarea, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]';
  const SEND = /send|submit|save|보내기|전송|제출|저장/i, NOT_SEND = /stop|cancel|feedback|중지|중단|취소|닫기/i;
  const LONG_PASTE = 1000;     // 이보다 긴 글은 사이트가 첨부 파일로 바꿔 바로 올릴 수 있다
  const APPROVED_FOR = 60_000; // '그대로 보내기'가 유효한 시간
  const REMEMBER_FOR = 5_000;  // 보낸 직후 입력칸이 비워져도 기억하는 시간

  // 설정을 읽기 전에는 모두 검사하는 기본값으로 움직인다.
  let settings = { off: [], sensitiveAlone: false, allowSend: true };
  chrome.storage.local.get(settings).then((s) => { settings = s; cache.clear(); });
  chrome.storage.onChanged.addListener((changes) => {
    for (const k in changes) if (k in settings) settings[k] = changes[k].newValue ?? settings[k];
    cache.clear(); if (changes.vault) openVault().catch(() => {});
  });

  // 등록한 말. 받기 전에는 '꼭 막을 말'을 놓칠 수 있으므로 전송을 막는다.
  let vault = null, hash;
  async function openVault() {
    const answer = await chrome.runtime.sendMessage({ type: 'open' });
    if (!answer?.secret) throw new Error('등록한 말을 읽지 못함');
    hash = hasher(answer.secret); vault = { custom: answer.custom, allow: new Set(answer.allow) }; cache.clear();
    return answer;
  }
  const opening = (async () => {
    for (const pause of [200, 800, 2000]) { try { return await openVault(); } catch { await new Promise((r) => setTimeout(r, pause)); } }
    return openVault();
  })();
  opening.then(({ lost }) => { if (lost) toast('저장해 둔 ‘꼭 막을 말’을 읽을 수 없어 비웠습니다. 설정에서 다시 등록해 주세요.'); }, () => {});
  const allowed = (value) => vault.allow.size > 0 && vault.allow.has(hash(value));
  /** 막았다고 알리고, 다음번에는 되도록 다시 읽어 본다. */
  function notReady() { toast('등록한 말을 아직 읽지 못해 막았습니다. 잠시 뒤 다시 해 보세요. 계속되면 프롬프트 쉴드 설정을 열어 주세요.'); openVault().catch(() => {}); }

  const approved = new Map(), recent = new Map(), tags = new Map(), cache = new Map();
  const alive = (map, value) => map.get(value) > Date.now();
  const flat = (s) => clean(s).replace(/\s+/g, ' ').trim();

  /** 아직 허락받지 않은 개인정보 */
  function inspect(text) {
    if (!text.trim()) return [];
    let found = cache.get(text);
    if (!found) { found = detect(text, { ...settings, ...(vault && { custom: vault.custom, allowed }) }); if (cache.size > 20) cache.clear(); cache.set(text, found); }
    const open = found.filter((s) => !alive(approved, flat(s.value)));
    // 남은 것이 민감정보뿐이면 이미 허락한 사람에 대한 것이다
    return !settings.sensitiveAlone && open.every((s) => s.type === 'sensitive') ? [] : open;
  }
  const remember = (found) => { for (const s of found) if (s.type !== 'sensitive') recent.set(flat(s.value), Date.now() + REMEMBER_FOR); };
  const approve = (found) => { for (const s of found) approved.set(flat(s.value), Date.now() + APPROVED_FOR); };
  const hard = (found) => found.some((s) => TYPES[s.type].hard);
  function ignore({ value }) {
    const mark = hash(clean(value).trim()); vault.allow.add(mark); recent.delete(flat(value)); cache.clear();
    try { chrome.runtime.sendMessage({ type: 'allow', hash: mark }).catch(() => {}); } catch { /* 확장이 막 갱신된 탭: 이 탭에서만 적용 */ }
  }
  function itemsOf(found, note) {
    const seen = new Map();
    for (const s of found) { const k = s.type + flat(s.value); seen.has(k) ? seen.get(k).count++ : seen.set(k, { ...s, count: 1 }); }
    return [...seen.values()].map(({ type, value, count }) => ({
      type, value, kind: TYPES[type].label, note: [note, count > 1 && `${count}번`].filter(Boolean).join(' · '),
      ignorable: !TYPES[type].hard && type !== 'custom',
    }));
  }

  // ── 입력칸 읽고 고치기 ──
  const editors = () => [...document.querySelectorAll(EDITOR)].filter((e) => !e.parentElement?.closest(EDITOR) && e.checkVisibility());
  const editorOf = (target) => { let e = target instanceof Element ? target.closest(EDITOR) : null; while (e?.parentElement?.closest(EDITOR)) e = e.parentElement.closest(EDITOR); return e; };

  function read(editor) {
    if (editor instanceof HTMLTextAreaElement) return { text: editor.value, nodes: [] };
    let text = ''; const nodes = [];
    (function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) { nodes.push([text.length, node]); text += node.data; return; }
      if (node.nodeName === 'BR') { text += '\n'; return; }
      const block = node !== editor && /^(?:P|DIV|LI|UL|OL|PRE|BLOCKQUOTE|H\d|TR|TD)$/.test(node.nodeName);
      if (block && text && !text.endsWith('\n')) text += '\n';
      node.childNodes.forEach(walk);
      if (block && !text.endsWith('\n')) text += '\n';
    })(editor);
    return { text, nodes };
  }
  const textOf = (editor) => read(editor).text;

  function select(editor, { nodes }, start, end) {
    if (editor instanceof HTMLTextAreaElement) { editor.setSelectionRange(start, end); return; }
    const at = (offset, last) => { const hit = nodes.findLast(([from, n]) => (last ? from < offset : from <= offset) && offset <= from + n.length); return [hit[1], offset - hit[0]]; };
    const range = document.createRange(); range.setStart(...at(start, false)); range.setEnd(...at(end, true));
    const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /** 사람이 고쳐 쓴 것처럼 바꿔, 사이트의 편집기도 바뀐 글을 알게 한다. */
  async function maskEditor(editor) {
    let wanted; // 누른 순간에 있던 값만 바꾼다. 그 뒤에 쓴 글은 건드리지 않는다.
    for (let round = 0; round < 3; round++) {
      const found = inspect(textOf(editor)).filter((s) => s.type !== 'sensitive' && (!wanted || wanted.has(flat(s.value))));
      wanted ??= new Set(found.map((s) => flat(s.value)));
      if (!found.length) break;
      // 앞에서부터 번호를 매긴다. 성까지 쓴 이름을 먼저 매겨 '민수'가 '김민수'와 같은 번호를 받게 한다.
      [...found].sort((a, b) => (b.value.length > 2) - (a.value.length > 2)).forEach((s) => tagFor(s, tags));
      editor.focus();
      // 뒤에서부터 바꾸면 앞쪽 위치는 그대로다. 편집기가 화면을 새로 그릴 수 있어 매번 다시 읽는다.
      for (const s of found.reverse()) {
        const view = read(editor);
        if (view.text.slice(s.start, s.end) !== s.value) break; // 어긋났으면 다음 바퀴에서 처음부터
        select(editor, view, s.start, s.end); document.execCommand('insertText', false, tagFor(s, tags));
      }
      await wait(60);
    }
    return !inspect(textOf(editor)).length;
  }

  // ── 1. 전송 버튼·엔터 ──
  const stop = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
  const namesOf = (b) => ['aria-label', 'title', 'data-testid', 'id', 'class'].map((n) => b.getAttribute(n) || '').join(' ');
  const isSend = (b) => { const label = namesOf(b) + ' ' + b.textContent.trim().slice(0, 20); return SEND.test(label) && !NOT_SEND.test(label); };
  /** 대신 눌러 줄 전송 버튼. 입력칸을 감싼 상자 안에서만 찾는다(화면 전체에서 찾으면 상관없는 버튼을 누를 수 있다). */
  function sendButtonFor(editor) {
    const limit = (editor?.getBoundingClientRect().height ?? 0) + 240;
    for (let scope = editor?.parentElement; scope && scope.getBoundingClientRect().height < limit; scope = scope.parentElement) {
      const hit = [...scope.querySelectorAll('button, [role="button"]')].findLast((b) => !b.disabled && b.checkVisibility() && /send|submit|보내기|전송|제출/i.test(namesOf(b)) && !NOT_SEND.test(namesOf(b)));
      if (hit) return hit;
    }
    return null;
  }

  function holdSend(event, list, button) {
    if (!vault) { if (list.some((e) => textOf(e).trim())) { stop(event); sendWhenReady(list, button); } return; }
    if (check(list, button)) stop(event);
  }
  /** 개인정보가 있으면 확인 창을 띄우고 true */
  function check(list, button) {
    const blocked = list.map((editor) => [editor, inspect(textOf(editor))]).filter(([, found]) => found.length);
    if (!blocked.length) return false;
    const found = blocked.flatMap(([, f]) => f); remember(found);
    askSend(found, blocked.map(([e]) => e), button);
    return true;
  }
  function press(editor, button) {
    const target = button?.isConnected ? button : sendButtonFor(editor);
    if (target) target.click(); else { editor?.focus(); toast('전송을 한 번 더 눌러 주세요.'); }
  }
  let holding = false;
  /** 페이지가 열리자마자 전송하면 등록한 말을 읽을 때까지 기다렸다가 검사하고 이어서 보낸다. */
  async function sendWhenReady(list, button) {
    if (holding) return; holding = true;
    const before = list.map(textOf).join('\n');
    await opening.catch(() => {}); if (!vault) await openVault().catch(() => {});
    holding = false;
    if (!vault) { notReady(); return; }
    if (list.map(textOf).join('\n') !== before) { toast('기다리는 동안 글이 바뀌어 보내지 않았습니다. 다시 전송해 주세요.'); return; }
    if (!check(list, button)) press(list[0], button);
  }

  async function askSend(found, list, button) {
    const mayPass = settings.allowSend && !hard(found);
    const answer = await ask({
      title: '개인정보가 들어 있어 전송을 멈췄습니다',
      text: '아직 아무것도 보내지 않았습니다.' + (hard(found) ? ' 주민번호·카드번호·신분증번호·비밀키는 가리거나 지워야 보낼 수 있습니다.' : ''),
      items: itemsOf(found), onIgnore: ignore,
      actions: [{ id: 'cancel', label: '돌아가서 고치기' }, { id: 'mask', label: '가린 글로 바꾸기', main: true }, ...(mayPass ? [{ id: 'send', label: '그대로 보내기' }] : [])],
    });
    const [editor] = list;
    if (answer === 'cancel') editor?.focus();
    if (answer === 'mask') {
      const results = []; for (const e of list) results.push(await maskEditor(e));
      toast(results.every(Boolean) ? '가린 글로 바꿨습니다. 확인하고 다시 전송하세요.' : '다 바꾸지 못했습니다. 남은 개인정보를 직접 고쳐 주세요.');
    }
    if (answer === 'send') approve(found);
    if (answer === 'send' || answer === 'empty') press(editor, button);
  }

  addEventListener('keydown', (event) => {
    if (isOpen()) { event.stopImmediatePropagation(); if (event.repeat && event.key === 'Enter') event.preventDefault(); return; }
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    const editor = editorOf(event.composedPath()[0]);
    if (editor) holdSend(event, [editor]);
  }, true);
  for (const type of ['keyup', 'keypress']) addEventListener(type, (event) => { if (isOpen()) event.stopImmediatePropagation(); }, true);
  addEventListener('click', (event) => {
    if (isOpen()) return;
    const target = event.composedPath()[0], button = target instanceof Element && target.closest('button, [role="button"]');
    if (button && isSend(button)) holdSend(event, editors(), button);
  }, true);
  addEventListener('submit', (event) => { if (!isOpen()) holdSend(event, editors()); }, true);

  let typing;
  addEventListener('input', (event) => {
    if (passing) return;
    if (isFileInput(event.target)) { event.stopImmediatePropagation(); return; } // change에서 처리한다
    const editor = editorOf(event.target); clearTimeout(typing);
    if (editor) typing = setTimeout(() => remember(inspect(textOf(editor))), 300);
  }, true);

  // ── 2. 붙여넣기·파일 ──
  const isFileInput = (e) => e instanceof HTMLInputElement && e.type === 'file';
  let passing = false;
  const pass = (target, event) => { passing = true; try { return target.dispatchEvent(event); } finally { passing = false; } };
  const carry = (files, text) => { const data = new DataTransfer(); if (text) data.setData('text/plain', text); for (const f of files) data.items.add(f); return data; };

  const UNSURE = '직접 확인';
  /** 사진은 두 번 읽어 합치므로 같은 번호가 조금 다르게 나온다. 끝 여덟 자리가 같으면 하나만 보인다. */
  function merge(found) {
    const seen = new Set();
    return found.filter(({ value }) => { const tail = value.replace(/\D/g, '').slice(-8); return tail.length < 8 || (!seen.has(tail) && seen.add(tail)); });
  }
  async function mayUpload(files) {
    const say = (more) => toast('파일을 이 PC 안에서 검사하고 있습니다.' + (more ? ` (${more})` : ''), true);
    say();
    await opening.catch(() => {}); if (!vault) await openVault().catch(() => {});
    if (!vault) { notReady(); return false; }
    const found = [], items = [];
    for (const file of files) {
      const { text, notes } = await readFile(file, say), inName = inspect(file.name.normalize('NFC').replaceAll('_', ' ')), inText = merge(inspect(text));
      found.push(...inName, ...inText);
      items.push(...itemsOf(inName, `파일 이름 ${file.name}`), ...itemsOf(inText, file.name));
      if (notes.length) items.push({ kind: UNSURE, value: file.name, note: notes.join(', ') });
    }
    if (!items.length) { toast('개인정보를 찾지 못했습니다. 파일을 올립니다.'); return true; }
    const mayPass = !found.length || (settings.allowSend && !hard(found)), unsure = items.some((i) => i.kind === UNSURE);
    toast('검사를 마쳤습니다.');
    const answer = await ask({
      title: found.length ? '파일에 개인정보가 있어 올리지 않았습니다' : '파일을 직접 확인해 주세요',
      text: '파일은 고르는 순간 올라가므로 먼저 멈췄습니다.' + (found.length ? '' : ' 읽은 글자에서는 개인정보를 찾지 못했습니다.') + (unsure ? ' 다 읽지 못했을 수 있으니 ‘직접 확인’ 파일은 눈으로 봐 주세요.' : ''),
      items, onIgnore: ignore,
      actions: [{ id: 'cancel', label: '올리지 않기', main: true }, ...(mayPass ? [{ id: 'send', label: found.length ? '그대로 올리기' : '확인했음, 올리기' }] : [])],
    });
    if (answer === 'send') approve(found);
    return answer === 'send' || answer === 'empty';
  }

  addEventListener('change', async (event) => {
    const input = event.target;
    if (passing || !isFileInput(input) || !input.files.length) return;
    event.stopImmediatePropagation();
    if (!await mayUpload([...input.files])) { input.value = ''; return; }
    pass(input, new Event('input', { bubbles: true, composed: true })); pass(input, new Event('change', { bubbles: true }));
  }, true);

  addEventListener('drop', async (event) => {
    const files = [...event.dataTransfer?.files ?? []];
    if (passing || !files.length) return;
    stop(event);
    const { clientX, clientY } = event, target = event.composedPath()[0];
    if (await mayUpload(files)) pass(target, new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, clientX, clientY, dataTransfer: carry(files) }));
    else pass(target, new DragEvent('dragleave', { bubbles: true, cancelable: true, composed: true })); // 사이트의 '여기에 놓기' 표시를 거둔다
  }, true);

  addEventListener('paste', async (event) => {
    if (passing) return;
    const data = event.clipboardData, files = [...data?.files ?? []], text = data?.getData('text/plain') ?? '', target = event.composedPath()[0];
    // 파일을 복사하면 글자가 없거나 파일 이름만 글자로 함께 온다
    if (files.length && (!text.trim() || files.every((f) => text.includes(f.name)))) {
      stop(event);
      if (await mayUpload(files)) pass(target, new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: carry(files, text) }));
      return;
    }
    const found = text.length > LONG_PASTE || files.length ? inspect(text) : [];
    if (!found.length && !files.length) return;
    // 첨부로 바뀌거나 함께 복사된 그림(엑셀 표 등)이 올라가지 않도록 입력칸에 글자만 넣는다. 전송할 때 다시 검사한다.
    stop(event); remember(found);
    const editor = editorOf(target) ?? editors()[0];
    if (!editor) { toast('입력칸을 누른 뒤 붙여 넣어 주세요.'); return; }
    if (!editor.contains(document.activeElement)) editor.focus();
    document.execCommand('insertText', false, text);
    toast(found.length ? '개인정보가 있어 첨부로 올리지 않고 입력칸에만 넣었습니다. 전송할 때 확인합니다.' : '글자만 넣었습니다. 그림이 필요하면 그림만 따로 붙여 넣어 주세요.');
  }, true);

  // ── 3. 나가는 요청(network.js가 보내기 직전에 물어본다) ──
  const SKIP = /^(?:tools?|personalized_styles|input_schema|model|timezone|locale|uuid|.*_?ids?)$/i;
  function leaves(value, out, depth = 0) {
    if (depth > 12) return out;
    if (typeof value === 'string') {
      if (/^\s*[[{]/.test(value)) { try { return leaves(JSON.parse(value), out, depth + 1); } catch { /* 보통 글 */ } }
      if (!/^[\w+/=.:%-]{24,}$/.test(value)) out.push(value); // 띄어쓰기 없는 긴 영문·숫자는 식별자로 본다
    } else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) if (!SKIP.test(k)) leaves(v, out, depth + 1);
    return out;
  }
  const fields = (body) => (/^[\w.-]+=\S*$/.test(body) ? [...new URLSearchParams(body).values()] : [body]); // Gemini는 주소 형식으로 보낸다
  const unescape = (s) => { try { return decodeURIComponent(s.replaceAll('+', ' ')); } catch { return s; } };

  const UNREAD = '\0unread'; // 읽지 못한 요청을 허용했다는 표시
  let lastNotice = 0;
  document.addEventListener('prompt-shield:out', (event) => {
    document.dispatchEvent(new CustomEvent('prompt-shield:ack'));
    const { prompt, query, bodies, unread } = JSON.parse(event.detail);
    if (!vault && prompt) { event.preventDefault(); notReady(); return; } // 다른 요청은 기본 규칙으로 아래에서 검사한다
    const unknown = prompt && unread && !alive(approved, UNREAD); // 질문인데 읽지 못하면 보내지 않는다
    if (!query && !bodies.length && !unknown) return;
    // 지금 입력칸에 있거나 방금까지 있던 개인정보가 섞여 나가는지 본다.
    for (const e of editors()) remember(inspect(textOf(e)));
    const raw = [unescape(query), ...bodies].join('\n'), whole = flat(raw.replace(/\\+[nrt]/g, ' ')), decoded = /%[\dA-F]{2}/i.test(raw) ? flat(unescape(raw).replace(/\\+[nrt]/g, ' ')) : '';
    const leaking = [...recent.keys()].filter((v) => alive(recent, v) && !alive(approved, v) && (whole.includes(v) || decoded.includes(v)));
    // 질문을 보내는 주소라면 본문도 직접 검사한다(입력칸을 알아보지 못했을 때의 마지막 확인).
    const found = prompt ? bodies.flatMap(fields).flatMap((b) => leaves(b, [])).flatMap(inspect) : [];
    if (!leaking.length && !found.length && !unknown) return;
    event.preventDefault();
    if (isOpen()) return;
    if (found.length || unknown) askPrompt(found, unknown);
    else if (Date.now() - lastNotice > 15_000) { lastNotice = Date.now(); toast('입력 중인 개인정보를 사이트가 미리 보내려 해서 막았습니다.'); }
  });

  async function askPrompt(found, unknown) {
    const mayPass = settings.allowSend && !hard(found);
    const answer = await ask({
      title: found.length ? '개인정보가 든 요청을 막았습니다' : '검사할 수 없는 요청을 막았습니다',
      text: (found.length ? '사이트가 보내려던 내용에 개인정보가 있어' : '사이트가 질문을 읽을 수 없는 형식으로 보내려 해서') + ' 나가기 직전에 막았습니다. 오류 표시가 보일 수 있습니다.',
      items: [...itemsOf(found), ...(unknown ? [{ kind: '검사 못 함', value: '질문 본문' }] : [])], onIgnore: ignore,
      actions: [{ id: 'cancel', label: '닫기', main: true }, ...(mayPass ? [{ id: 'send', label: '1분 동안 허용' }] : [])],
    });
    if (answer === 'send') { approve(found); if (unknown) approved.set(UNREAD, Date.now() + APPROVED_FOR); toast('1분 안에 다시 전송하세요.'); }
  }
})();
