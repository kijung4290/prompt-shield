// 첨부 파일에서 글자를 꺼낸다. 모두 이 PC의 메모리 안에서만 처리한다.
// 읽을 수 없는 형식(PDF·사진·HWP 등)은 null을 돌려주고, 화면에서 사용자에게 직접 확인받는다.
(() => {
  const TEXT = /\.(?:txt|csv|tsv|md|markdown|json|jsonl|xml|html?|ya?ml|log|ini|sql|srt|vtt|rtf|py|js|mjs|ts|tsx|jsx|css|java|c|cpp|cs|go|rb|php|sh|ps1|gs)$/i;
  const PARTS = {
    docx: /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/,
    xlsx: /^xl\/(?:sharedStrings|worksheets\/[^/]+|comments[^/]*)\.xml$/,
    pptx: /^ppt\/(?:slides|notesSlides)\/[^/]+\.xml$/,
    hwpx: /^Contents\/(?:section|header)\d*\.xml$/,
  };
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
    const count = view.getUint16(end + 10, true), out = [];
    let at = view.getUint32(end + 16, true);
    for (let i = 0; i < count; i++) {
      if (view.getUint32(at, true) !== 0x02014b50) throw new Error('ZIP 목록이 손상됨');
      const flags = view.getUint16(at + 8, true), method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      if (!wanted.test(name)) continue;
      if (flags & 1 || (method !== 0 && method !== 8)) throw new Error('암호가 걸렸거나 모르는 압축 방식');
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      out.push(new TextDecoder().decode(method ? await inflate(data) : data));
    }
    if (!out.length) throw new Error('본문이 없음');
    return out;
  }

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const xmlText = (xml) => xml
    .replace(/<\/(?:w:p|a:p|hp:p|si|row|c)>|<(?:w:br|w:cr|hp:lineBreak)\b[^>]*>/g, '\n').replace(/<(?:w:tab|hp:tab)\b[^>]*>/g, ' ').replace(/<[^>]+>/g, '')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => (name ? ENTITIES[name] ?? all : String.fromCodePoint(dec ? +dec : parseInt(hex, 16))));

  /** @returns {Promise<string | null>} 파일의 글자. 검사할 수 없으면 null */
  async function readFile(file) {
    try {
      if (file.size > MAX) return null;
      const kind = file.name.split('.').pop().toLowerCase();
      if (PARTS[kind]) return (await unzip(new Uint8Array(await file.arrayBuffer()), PARTS[kind])).map(xmlText).join('\n').normalize('NFC');
      if (TEXT.test(file.name) || file.type.startsWith('text/')) return decode(new Uint8Array(await file.arrayBuffer())).normalize('NFC');
    } catch { /* 읽지 못하면 검사할 수 없는 파일로 본다 */ }
    return null;
  }

  globalThis.PromptShieldFiles = { readFile };
})();
