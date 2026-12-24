const { TYPES } = globalThis.PromptShieldDetector;
const $ = (id) => document.getElementById(id);
const lines = (id) => [...new Set($(id).value.split('\n').map((t) => t.trim()).filter(Boolean))];
const settings = await chrome.storage.local.get({ off: [], custom: [], allow: [], sensitiveAlone: false, allowSend: true });

for (const [id, { label }] of Object.entries(TYPES)) {
  if (id === 'custom') continue;
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', value: id, checked: !settings.off.includes(id) });
  const row = document.createElement('label'); row.append(box, label); $('types').append(row);
}
$('allowSend').checked = settings.allowSend; $('sensitiveAlone').checked = settings.sensitiveAlone;
$('custom').value = settings.custom.join('\n'); $('allow').value = settings.allow.join('\n');

let timer;
async function save() {
  await chrome.storage.local.set({
    off: [...document.querySelectorAll('#types input:not(:checked)')].map((b) => b.value),
    allowSend: $('allowSend').checked, sensitiveAlone: $('sensitiveAlone').checked, custom: lines('custom'), allow: lines('allow'),
  });
  $('saved').textContent = '저장했습니다'; clearTimeout(timer); timer = setTimeout(() => { $('saved').textContent = ''; }, 1500);
}
document.addEventListener('input', save);
