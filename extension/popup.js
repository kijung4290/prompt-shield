const { TYPES, clean } = globalThis.PromptShieldDetector, { hasher } = globalThis.PromptShieldHash;
const $ = (id) => document.getElementById(id);
const settings = await chrome.storage.local.get({ off: [], sensitiveAlone: false, allowSend: true });
let vault = await chrome.runtime.sendMessage({ type: 'open' });

for (const [id, { label }] of Object.entries(TYPES)) {
  if (id === 'custom') continue;
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', value: id, checked: !settings.off.includes(id) });
  const row = document.createElement('label'); row.append(box, label); $('types').append(row);
}
$('allowSend').checked = settings.allowSend; $('sensitiveAlone').checked = settings.sensitiveAlone;

let timer;
function say(text, bad = false) { $('saved').textContent = text; $('saved').className = bad ? 'bad' : ''; clearTimeout(timer); if (!bad) timer = setTimeout(() => { $('saved').textContent = ''; }, 2000); }
const show = () => { $('count').textContent = vault.allow.length; };
if (vault) { $('custom').value = vault.custom.join('\n'); show(); } else say('등록한 말을 읽지 못했습니다. 크롬을 다시 시작해 주세요.', true);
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
let typing;
$('custom').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(saveCustom, 400); });
$('custom').addEventListener('blur', () => { if (typing) { clearTimeout(typing); saveCustom(); } });
function saveCustom() { typing = null; return change({ type: 'custom', custom: [...new Set($('custom').value.split('\n').map((t) => t.trim()).filter(Boolean))] }, '저장했습니다'); }

const mark = () => { const word = clean($('word').value).trim(); return word && vault ? hasher(vault.secret)(word) : null; };
$('exception').addEventListener('submit', async (event) => { event.preventDefault(); const hash = mark(); if (hash) { await change({ type: 'allow', hash }, '추가했습니다'); $('word').value = ''; } });
$('drop').addEventListener('click', async () => { const hash = mark(); if (!hash) return; if (!vault.allow.includes(hash)) { say('등록되지 않은 말입니다.', true); return; } await change({ type: 'disallow', hash }, '뺐습니다'); $('word').value = ''; });
$('clear').addEventListener('click', () => change({ type: 'clear' }, '모두 지웠습니다'));
