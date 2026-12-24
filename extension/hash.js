// 예외 값의 지문(HMAC-SHA-256). 원문 대신 이것만 저장한다.
// 전송을 멈출지 그 자리에서 정해야 하므로, 기다려야 하는 crypto.subtle 대신 바로 답하는 계산을 쓴다.
(() => {
  const K = new Uint32Array(64), START = new Uint32Array(8);
  for (let n = 2, i = 0; i < 64; n++) { // 소수의 제곱근·세제곱근 소수부(SHA-256 표준 상수)
    let prime = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (!prime) continue;
    if (i < 8) START[i] = (Math.sqrt(n) % 1) * 2 ** 32;
    K[i++] = (Math.cbrt(n) % 1) * 2 ** 32;
  }
  const W = new Uint32Array(64), turn = (x, n) => (x >>> n) | (x << (32 - n));
  function block(state, view, at) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(at + i * 4);
    for (let i = 16; i < 64; i++) { const a = W[i - 15], b = W[i - 2]; W[i] = W[i - 16] + (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) + W[i - 7] + (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10)); }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i++) {
      const x = (h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0, y = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + x) | 0; d = c; c = b; b = a; a = (x + y) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => { state[i] += v; });
  }
  /** 앞의 64바이트(열쇠)를 이미 넣은 상태에서 이어서 계산한다. */
  function finish(start, data) {
    const state = start.slice(), padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64), view = new DataView(padded.buffer);
    padded.set(data); padded[data.length] = 0x80; view.setUint32(padded.length - 4, (64 + data.length) * 8);
    for (let at = 0; at < padded.length; at += 64) block(state, view, at);
    const out = new Uint8Array(32), o = new DataView(out.buffer); state.forEach((v, i) => o.setUint32(i * 4, v));
    return out;
  }
  const encode = (bytes) => btoa(String.fromCharCode(...bytes)), decode = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

  /** @param {string} secret 설치할 때 만든 32바이트 임의 값(base64) @returns {(text: string) => string} */
  function hasher(secret) {
    const key = decode(secret), utf8 = new TextEncoder();
    const [inner, outer] = [0x36, 0x5C].map((pad) => { const first = new Uint8Array(64).fill(pad); key.forEach((b, i) => { first[i] ^= b; }); const state = START.slice(); block(state, new DataView(first.buffer), 0); return state; });
    return (text) => encode(finish(outer, finish(inner, utf8.encode(text))));
  }

  globalThis.PromptShieldHash = { hasher, encode, decode };
})();
