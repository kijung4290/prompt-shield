// 금고지기. 사용자가 등록한 말을 암호화해 이 PC에만 저장한다. 외부와 통신하지 않는다.
//  - 검사하지 않을 말: 원문을 받지도 저장하지도 않는다. 지문(HMAC)만 둔다.
//  - 꼭 막을 말: 글에서 찾으려면 원문이 필요하므로 AES-256-GCM으로 암호화한다.
// 암호 열쇠는 꺼낼 수 없는(non-extractable) 형태로 확장 전용 IndexedDB에 따로 둔다.
import './detector.js';
import './hash.js';
const { clean } = globalThis.PromptShieldDetector, { hasher, encode, decode } = globalThis.PromptShieldHash;

const empty = () => ({ secret: encode(crypto.getRandomValues(new Uint8Array(32))), allow: [], custom: [] });
const wait = (request) => new Promise((ok, no) => { request.onsuccess = () => ok(request.result); request.onerror = () => no(request.error); });

let key;
const aesKey = () => (key ??= (async () => {
  const open = indexedDB.open('prompt-shield', 1); open.onupgradeneeded = () => open.result.createObjectStore('keys');
  const db = await wait(open), fresh = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const store = db.transaction('keys', 'readwrite').objectStore('keys'), saved = await wait(store.get('vault'));
  if (saved) return saved;
  await wait(store.put(fresh, 'vault')); return fresh;
})().catch((e) => { key = null; throw e; }));

async function save(vault) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(), new TextEncoder().encode(JSON.stringify(vault))));
  await chrome.storage.local.set({ vault: { iv: encode(iv), data: btoa(data.reduce((s, b) => s + String.fromCharCode(b), '')) } });
}

async function load() {
  const stored = await chrome.storage.local.get(['vault', 'allow', 'custom']); let vault = null;
  if (stored.vault) {
    const aes = await aesKey();
    try { vault = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(stored.vault.iv) }, aes, decode(stored.vault.data)))); }
    catch { vault = { ...empty(), lost: true }; await save(vault); } // 열쇠가 없어졌으면 비우고 사용자에게 알린다
  }
  if (!vault) { vault = empty(); await save(vault); }
  // 0.3.0까지 원문으로 저장한 값을 옮기고 원문은 지운다
  if (stored.allow || stored.custom) {
    const hash = hasher(vault.secret);
    vault.allow = [...new Set([...vault.allow, ...(stored.allow ?? []).map((t) => hash(clean(t).trim()))])]; vault.custom = [...new Set([...vault.custom, ...(stored.custom ?? [])])];
    // remove()만 하면 디스크 기록에 원문이 한동안 남는다. clear()는 저장 파일을 새로 만들므로 모두 비우고 다시 쓴다.
    const { off, sensitiveAlone, allowSend } = await chrome.storage.local.get({ off: [], sensitiveAlone: false, allowSend: true });
    await aesKey(); await chrome.storage.local.clear(); await save(vault); await chrome.storage.local.set({ off, sensitiveAlone, allowSend });
  }
  return vault;
}

const isHash = (h) => typeof h === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(h);
const ACTIONS = {
  open: (vault) => vault,
  allow: (vault, { hash }) => { if (!isHash(hash)) throw new Error('지문이 아님'); return { ...vault, allow: [...new Set([...vault.allow, hash])] }; },
  disallow: (vault, { hash }) => ({ ...vault, allow: vault.allow.filter((h) => h !== hash) }),
  clear: (vault) => ({ ...vault, allow: [] }),
  seen: ({ lost, ...vault }) => vault, // 금고를 비웠다는 안내를 사용자가 봤다
  custom: ({ lost, ...vault }, { custom }) => ({ ...vault, custom: custom.filter((t) => typeof t === 'string') }),
};

let turn = Promise.resolve(); // 여러 탭이 한꺼번에 바꿔도 서로 덮어쓰지 않게 차례로 한다
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !Object.hasOwn(ACTIONS, message?.type)) return false;
  turn = turn.then(async () => {
    const before = await load(), after = ACTIONS[message.type](before, message);
    if (after !== before) await save(after);
    reply(after);
  }).catch(() => reply(null));
  return true;
});
chrome.runtime.onInstalled.addListener(() => { turn = turn.then(load).catch(() => {}); }); // 업데이트하자마자 예전 원문을 정리한다
