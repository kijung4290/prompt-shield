// 시험용 크롬: 임시 프로필로 띄우고 DevTools 명령을 주고받는다. 페이지의 모든 요청을 가로채 밖으로 나가지 않게 한다.
import { spawn } from 'node:child_process';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, what, ms = 6000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) { const v = await fn(); if (v) return v; }
  throw new Error('시간 초과: ' + what);
}
export function launch(profile, args = []) {
  const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',
    ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, ...args, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let next = 0, rest = ''; const waiting = new Map(), listeners = new Map();
  chrome.stdio[4].setEncoding('utf8').on('data', (d) => {
    const parts = (rest + d).split('\0'); rest = parts.pop();
    for (const p of parts) {
      const m = JSON.parse(p), w = waiting.get(m.id);
      if (w) { waiting.delete(m.id); m.error ? w[1](new Error(m.error.message)) : w[0](m.result); } else if (m.method) listeners.get(m.sessionId)?.(m.method, m.params);
    }
  });
  const cdp = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++next, [ok, no]); chrome.stdio[3].write(JSON.stringify({ id: next, method, params, sessionId }) + '\0'); });
  return {
    cdp,
    /** answer(request) → {status?, type?, headers?, body} 를 주면 그 내용으로 답하고, 안 주면 인터넷으로 보낸다. */
    async open(url, answer) {
      const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
      const call = (method, params) => cdp(method, params, sessionId), worlds = new Map(), errors = [];
      listeners.set(sessionId, async (method, p) => {
        if (method === 'Runtime.executionContextCreated' && p.context.auxData?.frameId === targetId) worlds.set(p.context.name || 'page', p.context.id);
        if (method === 'Runtime.executionContextsCleared') worlds.clear();
        if (method === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
        if (method !== 'Fetch.requestPaused') return;
        const a = answer(p.request);
        if (!a) return call('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
        call('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: a.status ?? 200, responseHeaders: Object.entries({ 'content-type': a.type ?? 'application/json', ...a.headers }).map(([name, value]) => ({ name, value })), body: Buffer.from(a.body ?? '').toString('base64') }).catch(() => {});
      });
      await Promise.all([call('Runtime.enable'), call('Page.enable'), call('Emulation.setFocusEmulationEnabled', { enabled: true }), call('Emulation.setDeviceMetricsOverride', { width: 1000, height: 760, deviceScaleFactor: 1, mobile: false }), answer && call('Fetch.enable', { patterns: [{ urlPattern: '*' }] })]);
      await call('Page.navigate', { url });
      const run = async (expression, world) => {
        const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, ...(world && { contextId: worlds.get(world) }) });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      };
      const key = async (k, modifiers = 0) => {
        const code = { Enter: 13, Escape: 27, Tab: 9, a: 65, v: 86 }[k], base = { key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: code, modifiers };
        await call('Input.dispatchKeyEvent', { type: k === 'Enter' ? 'keyDown' : 'rawKeyDown', ...base, ...(k === 'Enter' && { text: '\r' }), ...(modifiers === 2 && k === 'a' && { commands: ['selectAll'] }) });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      };
      return { call, run, key, errors, worlds,
        type: (text) => call('Input.insertText', { text }),
        async click(x, y) { for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); },
        async photo() { return Buffer.from((await call('Page.captureScreenshot')).data, 'base64'); },
      };
    },
    async close() { await Promise.race([cdp('Browser.close').catch(() => {}), sleep(3000)]); await sleep(500); chrome.kill(); },
    kill: () => chrome.kill(),
  };
}
