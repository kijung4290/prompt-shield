// 첨부 파일에서 글자를 꺼낸다. 모두 이 PC의 메모리 안에서만 처리한다. PDF와 사진은 외부 접속이 막힌 reader.html에 맡긴다.
// 읽지 못한 것은 '없음'으로 넘기지 않고 알려서, 사용자가 직접 확인하게 한다.
(() => {
  const TEXT = /\.(?:txt|csv|tsv|md|markdown|json|jsonl|xml|html?|ya?ml|log|ini|sql|srt|vtt|svg|py|js|mjs|ts|tsx|jsx|css|java|c|cpp|cs|go|rb|php|sh|ps1|gs)$/i;
  const PARTS = {
    docx: /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/,
    xlsx: /^xl\/(?:sharedStrings|workbook|worksheets\/[^/]+|drawings\/[^/]+|comments[^/]*)\.xml$/,
    pptx: /^ppt\/(?:slides|notesSlides)\/[^/]+\.xml$/,
    hwpx: /^Contents\/(?:section|header)\d*\.xml$/,
  };
  const ATTACHED = /(?:^|\/)(?:media|embeddings|BinData)\/[^/]+$/i; // 문서 안에 붙은 그림·개체
  const PICTURE = /\.(?:png|jpe?g|bmp|gif|webp|avif)$/i;
  const MAX_PICTURES = 10;
  const MAX = 50 * 1024 * 1024;

  function decode(bytes) {
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('euc-kr').decode(bytes); }
  }

  async function inflate(bytes) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const chunks = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > MAX) { reader.cancel(); throw new Error('너무 큼'); }
      chunks.push(value);
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer());
  }

  async function unzip(bytes, wanted) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('ZIP이 아님');
    const count = view.getUint16(end + 10, true), parts = [], pictures = []; let bad = 0;
    let at = view.getUint32(end + 16, true);
    for (let i = 0; i < count; i++) {
      if (view.getUint32(at, true) !== 0x02014b50) throw new Error('ZIP 목록이 손상됨');
      const flags = view.getUint16(at + 8, true), method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      const picture = ATTACHED.test(name);
      if (!picture && !wanted.test(name)) continue;
      if (flags & 1 || (method !== 0 && method !== 8)) throw new Error('암호가 걸렸거나 모르는 압축 방식');
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      // 하나를 풀지 못해도 나머지는 검사한다
      const content = method ? await inflate(data).catch(() => null) : data;
      if (picture) pictures.push({ name, content }); else if (content) parts.push({ name, xml: new TextDecoder().decode(content) }); else bad++;
    }
    if (!parts.length) throw new Error('본문이 없음');
    return { parts, pictures, bad };
  }

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const xmlText = (xml) => xml
    .replace(/<\/(?:w:p|a:p|hp:p|si|row|c)>|<(?:w:br|w:cr|hp:lineBreak)\b[^>]*>/g, '\n').replace(/<(?:w:tab|hp:tab)\b[^>]*>/g, ' ').replace(/<[^>]+>/g, '')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => (name ? ENTITIES[name] ?? all : String.fromCodePoint(dec ? +dec : parseInt(hex, 16))));

  /** 엑셀은 칸 위치를 살려 표(탭으로 나눈 글)로 만든다. 그래야 '성명' 열을 알아본다. */
  function sheets(list) {
    const parts = list.map(({ name, xml }) => ({ name, xml: xml.replace(/<(\/?)[A-Za-z]\w*:/g, '<$1') })); // <x:row>처럼 앞말이 붙는 파일도 있다
    const shared = (parts.find((p) => p.name.endsWith('sharedStrings.xml'))?.xml.match(/<si>[\s\S]*?<\/si>|<si\/>/g) ?? []).map((s) => xmlText(s.replace(/<rPh[\s\S]*?<\/rPh>/g, '')).trim());
    const column = (ref) => [...ref.replace(/\d/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
    return parts.filter((p) => !p.name.endsWith('sharedStrings.xml')).map(({ name, xml }) => {
      const outside = xmlText(xml.replace(/<sheetData\b[\s\S]*<\/sheetData>/, '')); // 머리글·바닥글, 고르기 목록
      if (!name.includes('worksheets/')) return xmlText(xml) + [...xml.matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => '\n' + xmlText(m[1])).join('');
      const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(([, row]) => {
        const cells = [];
        for (const [, attributes, body = ''] of row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const at = Math.min(column(attributes.match(/\br="([A-Z]+)/)?.[1] ?? ''), 500), value = xmlText(body.match(/<(?:v|is)\b[^>]*>([\s\S]*?)<\/(?:v|is)>/)?.[1] ?? '');
          cells[at < 0 ? cells.length : at] = (/t="s"/.test(attributes) ? shared[value] ?? '' : value).replace(/\s+/g, ' ').trim();
        }
        return Array.from(cells, (c) => c ?? '').join('\t');
      }).filter((row) => row.trim());
      return (rows.length ? rows.join('\n') : xmlText(xml)) + '\n\n' + outside;
    }).join('\n\n');
  }

  /** 옛 한글 문서(HWP 5)를 담는 상자(OLE)를 열어 이름별 내용을 돌려준다. */
  function openOle(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), u32 = (at) => view.getUint32(at, true);
    if (u32(0) !== 0xE011CFD0) throw new Error('OLE가 아님');
    const size = 1 << view.getUint16(30, true), mini = 1 << view.getUint16(32, true), per = size / 4, NONE = 0xFFFFFFFC;
    const place = (sector) => (sector + 1) * size;
    const tables = []; for (let i = 0; i < 109; i++) if (u32(76 + i * 4) < NONE) tables.push(u32(76 + i * 4));
    for (let next = u32(68), left = u32(72); next < NONE && left-- > 0; next = u32(place(next) + size - 4)) for (let i = 0; i < per - 1; i++) { const s = u32(place(next) + i * 4); if (s < NONE) tables.push(s); }
    const after = (sector) => u32(place(tables[Math.floor(sector / per)]) + (sector % per) * 4);
    const chain = (start) => { const out = []; for (let s = start; s < NONE; s = after(s)) { if (out.push(bytes.subarray(place(s), place(s) + size)) > bytes.length / size) throw new Error('고리'); } return join(out); };
    const join = (list) => { const out = new Uint8Array(list.reduce((n, b) => n + b.length, 0)); let at = 0; for (const b of list) { out.set(b, at); at += b.length; } return out; };
    const folder = chain(u32(48)), dir = new DataView(folder.buffer), miniTable = u32(60) < NONE ? new DataView(chain(u32(60)).buffer) : null;
    const entry = (i) => { const at = i * 128, length = dir.getUint16(at + 64, true); return { name: new TextDecoder('utf-16le').decode(folder.subarray(at, at + Math.max(length - 2, 0))), type: folder[at + 66], left: dir.getUint32(at + 68, true), right: dir.getUint32(at + 72, true), child: dir.getUint32(at + 76, true), start: dir.getUint32(at + 116, true), size: dir.getUint32(at + 120, true) }; };
    const root = entry(0), small = root.start < NONE ? chain(root.start) : new Uint8Array(), files = new Map(), seen = new Set();
    const read = (e) => {
      if (e.size >= u32(56)) return chain(e.start).subarray(0, e.size);
      const out = []; for (let s = e.start, left = e.size; left > 0 && s < NONE; s = miniTable.getUint32(s * 4, true), left -= mini) out.push(small.subarray(s * mini, s * mini + mini));
      return join(out).subarray(0, e.size);
    };
    (function walk(i, path) {
      if (i * 128 >= folder.length || seen.has(i)) return; seen.add(i);
      const e = entry(i); walk(e.left, path); walk(e.right, path);
      if (e.type === 1) walk(e.child, path + e.name + '/'); else if (e.type === 2) files.set(path + e.name, () => read(e));
    })(root.child, '');
    return files;
  }

  async function readHwp(bytes) {
    const files = openOle(bytes), head = files.get('FileHeader')?.();
    if (!head || !new TextDecoder().decode(head.subarray(0, 17)).startsWith('HWP Document File')) throw new Error('HWP가 아님');
    const flags = head[36]; // 1: 압축, 2: 암호, 4: 배포용(본문이 암호화됨)
    if (flags & 6) return { text: '', pictures: [], notes: [flags & 2 ? '암호가 걸려 읽지 못함' : '배포용 문서라 읽지 못함'] };
    const open = async (get) => (flags & 1 ? inflate(get()) : get()), lines = [], pictures = [];
    for (const [name, get] of files) {
      if (name.startsWith('BinData/')) { pictures.push({ name, content: await open(get).catch(() => { try { return get(); } catch { return null; } }) }); continue; }
      if (!/^BodyText\/Section\d+$/.test(name)) continue;
      const data = await open(get), view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      for (let at = 0; at + 4 <= data.length;) {
        const header = view.getUint32(at, true); let length = header >>> 20; at += 4;
        if (length === 0xFFF) { length = view.getUint32(at, true); at += 4; }
        if ((header & 0x3FF) === 67) { // 문단 글자. 0~31번은 조종 문자이고 일부는 여덟 칸을 차지한다
          let line = '';
          for (let i = at; i + 2 <= at + length; i += 2) {
            const c = view.getUint16(i, true);
            if (c > 31) line += String.fromCharCode(c); else if (c === 9) { line += '\t'; i += 14; } else if (c === 10 || c === 13) line += '\n'; else if (c === 24) line += '-'; else if (c === 30 || c === 31) line += ' '; else if (c !== 0 && c < 24) i += 14;
          }
          lines.push(line.trimEnd());
        }
        at += length;
      }
    }
    if (!lines.length) throw new Error('본문이 없음');
    return { text: lines.join('\n'), pictures, notes: [] };
  }

  // ── 파일 읽는 방(reader.html): PDF와 사진은 외부 접속이 막힌 확장 내부 페이지에 맡긴다 ──
  const WAIT_ROOM = 10_000, WAIT_FILE = 90_000, KEEP_ROOM = 60_000;
  let room, closing; const waiting = new Map();
  function openRoom() {
    clearTimeout(closing); closing = setTimeout(closeRoom, KEEP_ROOM + WAIT_FILE); // 안 쓰면 닫아 메모리를 돌려준다
    return room ??= new Promise((resolve, reject) => {
      const host = document.createElement('prompt-shield-reader'), frame = document.createElement('iframe'), { port1, port2 } = new MessageChannel();
      host.style.display = 'none'; frame.src = chrome.runtime.getURL('reader.html');
      frame.onload = () => frame.contentWindow.postMessage('prompt-shield', '*', [port2]); // 통로만 건네고 파일은 통로로만 보낸다
      port1.onmessage = ({ data }) => { data.ready ? resolve({ port: port1, host }) : waiting.get(data.id)?.(data); };
      setTimeout(() => { reject(new Error('방을 열지 못함')); }, WAIT_ROOM);
      host.attachShadow({ mode: 'closed' }).append(frame); document.documentElement.append(host);
    }).catch((e) => { room = null; throw e; });
  }
  function closeRoom() { room?.then(({ host }) => host.remove(), () => {}); room = null; }
  let count = 0;
  async function askRoom(kind, blob, progress) {
    const { port } = await openRoom(), id = ++count;
    return new Promise((resolve) => {
      const done = (answer) => { clearTimeout(timer); waiting.delete(id); resolve(answer); };
      const timer = setTimeout(() => { done({ text: '', notes: ['시간이 너무 걸려 읽지 못함'] }); closeRoom(); }, WAIT_FILE);
      waiting.set(id, (data) => { data.progress ? progress(data.progress) : done(data); });
      port.postMessage({ id, kind, blob });
    });
  }

  async function readPictures(pictures, progress) {
    const list = pictures.filter((p) => p.content && PICTURE.test(p.name)).sort((a, b) => b.content.length - a.content.length), look = list.slice(0, MAX_PICTURES), texts = [], notes = new Set();
    for (const [i, { content }] of look.entries()) {
      progress(`문서 안 그림 ${i + 1}/${look.length}`);
      const answer = await askRoom('picture', new Blob([content]), progress); texts.push(answer.text); answer.notes.forEach((n) => notes.add(n));
    }
    const missed = pictures.length - look.length;
    return { text: texts.join('\n'), notes: [...notes, ...(missed ? [`문서 안에 붙은 그림·개체 ${missed}개는 읽지 못함`] : [])] };
  }

  /**
   * @param {(message: string) => void} progress 오래 걸릴 때 진행 상황을 알린다
   * @returns {Promise<{ text: string, notes: string[] }>} notes는 다 확인하지 못한 까닭. 비어 있으면 끝까지 읽은 파일이다.
   */
  async function readFile(file, progress = () => {}) {
    try {
      if (file.size > MAX) return { text: '', notes: ['파일이 커서 읽지 못함'] };
      const kind = file.name.split('.').pop().toLowerCase(), bytes = async () => new Uint8Array(await file.arrayBuffer());
      const nfc = ({ text, notes }) => ({ text: text.normalize('NFC'), notes });
      if (PARTS[kind] || kind === 'hwp') {
        let text, pictures, notes = [];
        if (kind === 'hwp') ({ text, pictures, notes } = await readHwp(await bytes()));
        else { const opened = await unzip(await bytes(), PARTS[kind]); pictures = opened.pictures; if (opened.bad) notes = ['일부 내용을 읽지 못함']; text = kind === 'xlsx' ? sheets(opened.parts) : opened.parts.map((p) => xmlText(p.xml)).join('\n'); }
        const seen = pictures.length ? await readPictures(pictures, progress).catch(() => ({ text: '', notes: ['문서 안에 붙은 그림·개체를 읽지 못함'] })) : { text: '', notes: [] };
        return nfc({ text: text + '\n' + seen.text, notes: [...notes, ...seen.notes] });
      }
      if (kind === 'pdf') return nfc(await askRoom('pdf', file, progress));
      if (PICTURE.test(file.name) || /^image\/(?:png|jpeg|bmp|gif|webp|avif)$/.test(file.type)) return nfc(await askRoom('picture', file, progress));
      // RTF는 한글이 코드로 적혀 있어 그대로 읽으면 놓친다
      if (kind !== 'rtf' && (TEXT.test(file.name) || file.type.startsWith('text/'))) return nfc({ text: decode(await bytes()), notes: [] });
    } catch { /* 읽지 못한 파일로 본다 */ }
    return { text: '', notes: ['내용을 읽지 못함'] };
  }

  globalThis.PromptShieldFiles = { readFile };
})();
