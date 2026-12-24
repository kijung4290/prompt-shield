// 확인 창과 짧은 알림. 페이지가 내용을 볼 수 없도록 닫힌 shadow DOM 안에 그린다.
(() => {
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: Pretendard, "Malgun Gothic", system-ui, sans-serif; }
    dialog, .toast { color-scheme: light dark; color: light-dark(#1d2433, #eef1f7); background: light-dark(#fff, #232833); border: 1px solid light-dark(#d9dee8, #3a4150); }
    dialog { width: min(480px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 24px; border-radius: 18px; box-shadow: 0 24px 64px #0005; overflow: auto; }
    dialog::backdrop { background: #0f172a80; }
    h2 { margin: 0 0 6px; font-size: 19px; line-height: 1.4; }
    p { margin: 0 0 14px; font-size: 14px; line-height: 1.6; color: light-dark(#566076, #b3bccd); }
    ul { list-style: none; margin: 0 0 18px; padding: 0; max-height: 260px; overflow: auto; }
    li { display: flex; align-items: center; gap: 10px; padding: 9px 2px; border-top: 1px solid light-dark(#e8ebf1, #333a48); font-size: 14px; }
    .kind { flex: none; padding: 3px 8px; border-radius: 999px; font-size: 12px; font-weight: 700; background: light-dark(#fdecea, #57302f); color: light-dark(#a32018, #ffc9c4); }
    .value { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button { min-height: 42px; padding: 0 16px; border: 1px solid light-dark(#cfd6e3, #475064); border-radius: 12px; background: transparent; color: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
    button:hover { background: light-dark(#f2f4f9, #2e3543); }
    button:focus-visible { outline: 3px solid light-dark(#2563eb, #8ab4ff); outline-offset: 2px; }
    button.main { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }
    button.main:hover { background: #1e40af; }
    li button { min-height: 32px; padding: 0 10px; font-size: 12px; border-radius: 9px; }
    .toast { position: fixed; inset: auto 20px 20px auto; margin: 0; max-width: 360px; padding: 13px 16px; border-radius: 14px; box-shadow: 0 12px 32px #0004; font-size: 14px; line-height: 1.5; }
  `;
  const make = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
  const MANY = 100; // 창에 보일 항목 수
  let host, root, current = null, timer;

  function mount() {
    if (!host) {
      host = document.createElement('prompt-shield');
      root = host.attachShadow({ mode: 'closed' });
      const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); root.adoptedStyleSheets = [sheet];
    }
    if (!host.isConnected) document.documentElement.append(host);
  }

  /**
   * 고를 때까지 기다린다. 창을 닫으면 'cancel'.
   * items: { kind, value, note?, ignorable? }[], actions: { id, label, main? }[] (첫 번째가 처음 초점)
   * onIgnore(item): '개인정보 아님'을 눌렀을 때. 남은 항목이 없으면 'empty'로 끝난다.
   */
  function ask({ title, text, items, actions, onIgnore }) {
    if (current?.open) return Promise.resolve('busy');
    mount();
    return new Promise((resolve) => {
      let left = items.length;
      const dialog = make('dialog'), finish = (id) => { dialog.close(); dialog.remove(); resolve(id); };
      const list = make('ul', {}, ...items.slice(0, MANY).map((item) => {
        const row = make('li', {}, make('span', { className: 'kind', textContent: item.kind }), make('span', { className: 'value', textContent: item.value + (item.note ? ` · ${item.note}` : '') }));
        if (item.ignorable) row.append(make('button', { type: 'button', textContent: '개인정보 아님', title: '앞으로 이 값은 검사하지 않습니다', onclick: () => { onIgnore(item); row.remove(); if (!--left) finish('empty'); } }));
        return row;
      }), ...(items.length > MANY ? [make('li', { textContent: `이 밖에 ${items.length - MANY}개가 더 있습니다.` })] : []));
      const buttons = actions.map((a) => make('button', { type: 'button', className: a.main ? 'main' : '', textContent: a.label, onclick: () => finish(a.id) }));
      dialog.append(make('h2', { textContent: title, id: 'title' }), make('p', { textContent: text }), list, make('div', { className: 'actions' }, ...buttons));
      dialog.setAttribute('aria-labelledby', 'title');
      for (const type of ['cancel', 'close']) dialog.addEventListener(type, () => finish('cancel')); // Esc. 이미 고른 뒤라면 아무 일도 하지 않는다
      root.append(dialog); current = dialog; dialog.showModal(); buttons[0].focus();
    });
  }

  /** stay: 다음 알림이 올 때까지 둔다 */
  function toast(message, stay = false) {
    mount(); clearTimeout(timer); root.querySelector('.toast')?.remove();
    const box = make('div', { className: 'toast', textContent: message, popover: 'manual' }); box.setAttribute('role', 'status');
    root.append(box); box.showPopover(); if (!stay) timer = setTimeout(() => box.remove(), 6000);
  }

  globalThis.PromptShieldDialog = { ask, toast, isOpen: () => !!current?.open };
})();
