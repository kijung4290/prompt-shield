// 실제 사이트가 쓰는 편집기(ProseMirror: ChatGPT·Claude, Quill: Gemini)로 만든 시험용 채팅 화면
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { schema } from 'prosemirror-schema-basic';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, splitBlock } from 'prosemirror-commands';
import { history } from 'prosemirror-history';
import Quill from 'quill';

const box = document.getElementById('editor'), kind = document.body.dataset.editor;
window.sent = []; let getText, clear;
window.send = () => { const text = getText(); if (!text.trim()) return; clear(); window.sent.push(text); window.deliver(text); };
if (kind === 'prosemirror') {
  const view = new EditorView(box, { state: EditorState.create({ schema, plugins: [history(), keymap({ Enter: () => { window.send(); return true; }, 'Shift-Enter': splitBlock }), keymap(baseKeymap)] }) });
  getText = () => view.state.doc.textBetween(0, view.state.doc.content.size, '\n'); clear = () => view.dispatch(view.state.tr.delete(0, view.state.doc.content.size));
} else if (kind === 'quill') {
  const quill = new Quill(box);
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); window.send(); } }, true);
  getText = () => quill.getText().replace(/\n$/, ''); clear = () => quill.setText('');
} else {
  const area = document.createElement('textarea'); box.append(area);
  area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); window.send(); } });
  getText = () => area.value; clear = () => { area.value = ''; };
}
window.modelText = () => getText();
document.getElementById('send').onclick = () => window.send();
