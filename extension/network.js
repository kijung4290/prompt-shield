// 페이지와 같은 세계(MAIN)에서 돌며, 나가는 요청을 보내기 직전에 멈춰 세운다.
// 여기서는 검사하지 않는다. 검사 결과(민감어 목록 등)를 페이지가 볼 수 없도록 격리된 쪽(guard.js)에 물어보고 '예/아니요'만 받는다.
(() => {
  const PROMPT = /\/backend-(?:api|anon)\/(?:f\/)?conversation$|\/(?:retry_)?completion$|\/StreamGenerate$/;
  const doc = document, NativeEvent = CustomEvent, decoder = new TextDecoder();
  const { dispatchEvent, addEventListener, removeEventListener } = EventTarget.prototype;
  const { parse, stringify } = JSON;

  const parseUrl = (address) => { try { return new URL(address, doc.baseURI); } catch { return null; } };
  const isPrompt = (address) => PROMPT.test(parseUrl(address)?.pathname);

  /** unread: 본문이 있지만 글자로 읽지 못함 */
  function mayLeave(address, { bodies, unread = false }) {
    const url = parseUrl(address), prompt = isPrompt(address);
    if (!url || !/^(?:https?|wss?):$/.test(url.protocol)) return true;
    let alive = false; const ack = () => { alive = true; };
    addEventListener.call(doc, 'prompt-shield:ack', ack);
    // dispatchEvent는 듣는 쪽이 끝날 때까지 기다리므로 요청이 나가기 전에 답을 받는다.
    const ok = dispatchEvent.call(doc, new NativeEvent('prompt-shield:out', { cancelable: true, detail: stringify({ prompt, query: url.search, bodies, unread }) }));
    removeEventListener.call(doc, 'prompt-shield:ack', ack);
    if (alive) return ok;
    if (prompt) alert('프롬프트 쉴드가 작동하지 않아 전송을 막았습니다. 페이지를 새로고침해 주세요.');
    return !prompt; // 검사기가 답하지 않으면 보내지 않는다
  }

  // 바로 글자로 바꿀 수 있는 본문
  function read(body) {
    if (body == null) return { bodies: [] };
    if (typeof body === 'string') return { bodies: [body] };
    if (body instanceof URLSearchParams) return { bodies: [...body.values()] };
    if (body instanceof FormData) return { bodies: [...body.values()].filter((v) => typeof v === 'string') }; // 파일은 고를 때 검사했다
    if ((body instanceof ArrayBuffer || ArrayBuffer.isView(body)) && body.byteLength < 5e6) {
      const text = decoder.decode(body);
      return { bodies: [text], unread: text.includes('\uFFFD') }; // 압축 등 글자가 아닌 내용
    }
    return { bodies: [], unread: true };
  }
  const textBlob = (b) => b instanceof Blob && !(b instanceof File) && b.size < 5e6 && /json|text|urlencoded/.test(b.type);
  const refused = () => new TypeError('Failed to fetch');

  window.fetch = new Proxy(window.fetch, {
    apply(target, self, args) {
      const [input, init] = args;
      const go = () => Reflect.apply(target, self, args);
      const request = input instanceof Request ? input : null;
      const address = request ? request.url : String(input), body = init?.body;
      const after = (text) => { if (!mayLeave(address, { bodies: [text] })) throw refused(); return go(); };
      if (textBlob(body)) return body.text().then(after);
      if (body == null && request?.body && !request.bodyUsed && (isPrompt(address) || /json|text|urlencoded/.test(request.headers.get('content-type') || ''))) return request.clone().text().then(after);
      return mayLeave(address, read(body)) ? go() : Promise.reject(refused());
    },
  });

  const opened = new WeakMap();
  XMLHttpRequest.prototype.open = new Proxy(XMLHttpRequest.prototype.open, {
    apply(target, self, args) { opened.set(self, args); return Reflect.apply(target, self, args); },
  });
  XMLHttpRequest.prototype.send = new Proxy(XMLHttpRequest.prototype.send, {
    apply(target, self, args) {
      const request = opened.get(self), [, address, async = true] = request ?? [];
      const go = (content) => {
        if (address === undefined || mayLeave(address, content)) return Reflect.apply(target, self, args);
        // 없는 주소로 바꿔, 네트워크에 나가지 않고 브라우저가 보통의 통신 오류로 끝내게 한다.
        self.open('GET', 'blob:null/prompt-shield', async);
        return Reflect.apply(target, self, []);
      };
      if (!async || !textBlob(args[0])) return go(read(args[0]));
      // 읽는 동안 사이트가 취소하거나 다시 열었으면 보내지 않는다
      args[0].text().then((text) => { if (opened.get(self) === request && self.readyState === 1) go({ bodies: [text] }); });
    },
  });

  navigator.sendBeacon = new Proxy(navigator.sendBeacon, {
    apply(target, self, args) {
      const go = (content) => mayLeave(args[0], content) && Reflect.apply(target, self, args);
      if (!textBlob(args[1])) return go(read(args[1]));
      args[1].text().then((text) => go({ bodies: [text] }));
      return true;
    },
  });
  const queues = new WeakMap(); // Blob은 읽는 데 시간이 걸리므로, 뒤에 온 것도 줄을 세워 순서를 지킨다
  WebSocket.prototype.send = new Proxy(WebSocket.prototype.send, {
    apply(target, self, args) {
      const [data] = args, go = (content) => { if (mayLeave(self.url, content)) Reflect.apply(target, self, args); };
      if (!(data instanceof Blob) && !queues.has(self)) return go(read(data));
      const turn = Promise.resolve(queues.get(self)).then(async () => go(data instanceof Blob ? { bodies: [await data.text()] } : read(data))).catch(() => {})
        .finally(() => { if (queues.get(self) === turn) queues.delete(self); });
      queues.set(self, turn);
    },
  });

  // 문서에 붙이지 않은 파일 선택 칸은 선택 이벤트가 밖으로 전해지지 않으므로 붙여 둔다.
  for (const name of ['click', 'showPicker']) {
    HTMLInputElement.prototype[name] = new Proxy(HTMLInputElement.prototype[name], {
      apply(target, self, args) {
        if (self.type === 'file' && !self.isConnected) { self.style.display = 'none'; doc.documentElement.append(self); }
        return Reflect.apply(target, self, args);
      },
    });
  }
})();
