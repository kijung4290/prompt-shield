const { TYPES, clean } = globalThis.PromptShieldDetector, { hasher } = globalThis.PromptShieldHash;
const $ = (id) => document.getElementById(id);
const settings = await chrome.storage.local.get({ off: [], sensitiveAlone: false, allowSend: true });
let vault = null; const editable = () => { for (const id of ['custom', 'word', 'add', 'drop', 'clear']) $(id).disabled = !vault; };
editable(); // 등록한 말을 읽기 전에 고치면 예전 목록을 덮어쓰게 된다

for (const [id, { label }] of Object.entries(TYPES)) {
  if (id === 'custom') continue;
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', value: id, checked: !settings.off.includes(id) });
  const row = document.createElement('label'); row.append(box, label); $('types').append(row);
}
$('allowSend').checked = settings.allowSend; $('sensitiveAlone').checked = settings.sensitiveAlone;

let timer;
function say(text, bad = false) { $('saved').textContent = text; $('saved').className = bad ? 'bad' : ''; clearTimeout(timer); if (!bad) timer = setTimeout(() => { $('saved').textContent = ''; }, 2000); }
const show = () => { $('count').textContent = vault.allow.length; };
for (const pause of [0, 300, 1000]) {
  await new Promise((r) => setTimeout(r, pause)); vault = await chrome.runtime.sendMessage({ type: 'open' }).catch(() => null); if (vault) break;
}
editable();
if (vault) { $('custom').value = vault.custom.join('\n'); show(); } else { say('등록한 말을 읽지 못해 전송을 막고 있습니다. 크롬을 다시 시작해도 같으면 아래 단추로 비워 주세요.', true); $('reset').hidden = false; }
if (vault?.lost) { say('저장해 둔 말을 읽을 수 없어 비웠습니다. 다시 등록해 주세요.', true); chrome.runtime.sendMessage({ type: 'seen' }).catch(() => {}); }

/** 등록한 말은 background.js만 저장한다. */
async function change(message, done) {
  const answer = await chrome.runtime.sendMessage(message).catch(() => null);
  if (!answer) { say('저장하지 못했습니다.', true); return; }
  vault = answer; show(); say(done);
}
document.addEventListener('change', async ({ target }) => {
  if (target.type !== 'checkbox') return;
  await chrome.storage.local.set({ off: [...document.querySelectorAll('#types input:not(:checked)')].map((b) => b.value), allowSend: $('allowSend').checked, sensitiveAlone: $('sensitiveAlone').checked });
  say('저장했습니다');
});
// 적자마자 창을 닫아도 남도록 기다리지 않고 저장한다
$('custom').addEventListener('input', () => { if (vault) change({ type: 'custom', custom: [...new Set($('custom').value.split('\n').map((t) => t.trim()).filter(Boolean))] }, '저장했습니다'); });
$('reset').addEventListener('click', async () => { if (await chrome.runtime.sendMessage({ type: 'reset' }).catch(() => null)) location.reload(); else say('비우지 못했습니다. 확장을 지우고 다시 설치해 주세요.', true); });

const mark = () => { const word = clean($('word').value).trim(); return word && vault ? hasher(vault.secret)(word) : null; };
$('exception').addEventListener('submit', async (event) => { event.preventDefault(); const hash = mark(); if (hash) { await change({ type: 'allow', hash }, '추가했습니다'); $('word').value = ''; } });
$('drop').addEventListener('click', async () => { const hash = mark(); if (!hash) return; if (!vault.allow.includes(hash)) { say('등록되지 않은 말입니다.', true); return; } await change({ type: 'disallow', hash }, '뺐습니다'); $('word').value = ''; });
$('clear').addEventListener('click', () => change({ type: 'clear' }, '모두 지웠습니다'));
