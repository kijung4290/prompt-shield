// 파일을 읽는 방. 보이지 않는 확장 내부 페이지에서 PDF와 사진의 글자를 꺼낸다.
// 외부 라이브러리는 여기서만 쓴다. manifest.json의 보안 정책 때문에 이 페이지는 확장 안의 파일 말고는 어디에도 접속할 수 없다.
import * as pdfjs from './vendor/pdf/pdf.min.mjs';
import Tesseract from './vendor/ocr/tesseract.esm.min.js';

const here = (path) => new URL(path, location.href).href;
pdfjs.GlobalWorkerOptions.workerSrc = here('vendor/pdf/pdf.worker.min.mjs');

const MAX_PAGES = 300;   // 글자를 읽을 쪽 수
const SCAN_TIME = 20_000; // 파일 하나에서 사진 속 글자를 읽는 데 쓰는 시간
const ENOUGH = 2400;     // 글자 인식 전에 긴 쪽을 이 크기로 맞춘다

const engines = {}; // 읽는 방식마다 하나씩 두어 동시에 읽는다
const engine = (mode) => (engines[mode] ??= Tesseract.createWorker('kor', 1, {
  workerPath: here('vendor/ocr/worker.min.js'), corePath: here('vendor/ocr/tesseract-core-simd-lstm.wasm.js'), langPath: here('vendor/ocr'), workerBlobURL: false, cacheMethod: 'none',
}).then(async (worker) => { await worker.setParameters({ tessedit_pageseg_mode: mode }); return worker; }));

/** 확대하고 흑백으로 바꾼 뒤, 주변보다 어두운 정도만 남긴다. 그늘지거나 회색으로 찍힌 종이도 흰 바탕이 된다. */
function prepare(source, width, height, x = 0, y = 0) {
  const scale = Math.min(4, ENOUGH / Math.max(width, height)), w = Math.round(width * scale), h = Math.round(height * scale);
  const paint = (cw, ch, image, ...from) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch); g.imageSmoothingQuality = 'high'; g.drawImage(image, ...from, 0, 0, cw, ch); return [c, g]; };
  const [canvas, g] = paint(w, h, source, x, y, width, height), [small] = paint(Math.ceil(w / 40), Math.ceil(h / 40), canvas), [, around] = paint(w, h, small);
  const image = g.getImageData(0, 0, w, h), d = image.data, base = around.getImageData(0, 0, w, h).data;
  const gray = (p, i) => (p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8;
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, (gray(d, i) / Math.max(gray(base, i), 1) - 0.5) * 640));
  g.putImageData(image, 0, 0);
  return canvas;
}

/** 표의 선을 지운다. 칸 선에 붙은 글자는 선까지 글자로 읽혀 놓치기 쉽다. */
function withoutLines(canvas) {
  const [w, h] = [canvas.width, canvas.height], copy = document.createElement('canvas'); copy.width = w; copy.height = h;
  const g = copy.getContext('2d'); g.drawImage(canvas, 0, 0);
  const image = g.getImageData(0, 0, w, h), d = image.data, dark = new Uint8Array(w * h), LONG = 90;
  for (let i = 0; i < dark.length; i++) dark[i] = d[i * 4] < 170 ? 1 : 0;
  const erase = (lines, length, at) => { for (let y = 0; y < lines; y++) for (let x = 0, run = 0; x <= length; x++) { if (x < length && dark[at(x, y)]) { run++; continue; } if (run >= LONG) for (let k = x - run; k < x; k++) { const p = at(k, y) * 4; d[p] = d[p + 1] = d[p + 2] = 255; } run = 0; } };
  erase(h, w, (x, y) => y * w + x); erase(w, h, (y, x) => y * w + x);
  g.putImageData(image, 0, 0);
  return copy;
}

/** 글은 문단으로(3), 표는 선을 지우고 칸마다(11) 읽어야 잘 읽히므로 두 번 읽어 합친다. */
async function recognize(canvas) {
  const texts = await Promise.all([['3', canvas], ['11', withoutLines(canvas)]].map(async ([mode, image]) => (await (await engine(mode)).recognize(image, { rotateAuto: true })).data.text));
  // 칸 선은 지우고, 숫자 사이에서 흔히 헷갈리는 글자를 숫자로 되돌린다
  return texts.join('\n\n').replace(/[|_]/g, ' ').replace(/(?<=\d)[oO](?=[\d-])/g, '0').replace(/(?<=[\d-])[lI](?=\d)/g, '1');
}

const GUESSED = '사진 속 글자는 놓칠 수 있음';

async function readPicture(blob) {
  const bitmap = await createImageBitmap(blob), { width, height } = bitmap;
  if (Math.max(width, height) < 80 || Math.min(width, height) < 10) return { text: '', notes: [] }; // 아이콘·구분선
  // 긴 대화 캡처는 통째로 줄이면 글자가 뭉개지므로, 조금씩 겹치게 잘라 읽는다
  const long = Math.max(width, height), short = Math.min(width, height), part = long > ENOUGH && long > short * 2 ? Math.round(short * 1.6) : long;
  const texts = [], began = performance.now(), notes = [GUESSED];
  for (let at = 0; at < long; at += Math.round(part * 0.9)) {
    if (performance.now() - began > SCAN_TIME) { notes.push(`긴 사진의 앞쪽 ${Math.round((at / long) * 100)}%만 봄`); break; }
    const size = Math.min(part, long - at);
    texts.push(await recognize(height >= width ? prepare(bitmap, width, size, 0, at) : prepare(bitmap, size, height, at, 0)));
    if (at + size >= long) break;
  }
  return { text: texts.join('\n'), notes };
}

const { OPS } = pdfjs, PAINT = new Set(Object.keys(OPS).filter((n) => /^paint|fill|stroke|constructPath/i.test(n)).map((n) => OPS[n]));
const PICTURES = new Set(Object.keys(OPS).filter((n) => /^paint.*Image/.test(n)).map((n) => OPS[n])); // 흑백 스캔(ImageMask)도 들어간다
/** 이 쪽에 무언가 그려져 있는지, 글자가 들어 있을 만한 그림이 있는지. 쪽마다 되풀이되는 그림(기관 로고)은 처음 한 번만 센다. */
async function drawings(page, seen) {
  const { fnArray, argsArray } = await page.getOperatorList(); let picture = false;
  fnArray.forEach((fn, i) => {
    if (!PICTURES.has(fn)) return;
    const [first, w, h] = argsArray[i] ?? [], width = first?.width ?? w, height = first?.height ?? h, id = typeof first === 'string' && first.startsWith('g_') ? first : null;
    if (id && seen.has(id)) return; if (id) seen.add(id);
    // 크기를 모르면 있는 것으로 본다
    if (!(width > 0 && height > 0) || (Math.max(width, height) >= 200 && Math.min(width, height) >= 12)) picture = true;
  });
  return { picture, painted: fnArray.filter((fn) => PAINT.has(fn)).length };
}

/** 서식 칸에 입력한 값과 메모는 본문 글자에 들어 있지 않다. */
const typed = (annotations) => annotations.flatMap((a) => {
  const value = [a.fieldValue].flat().filter((v) => typeof v === 'string' && v && v !== 'Off').join(' ');
  return [value && `${a.alternativeText || a.fieldName || '입력값'}: ${value}`, a.contentsObj?.str, a.titleObj?.str];
}).filter(Boolean);

/** 글자 조각의 위치를 보고 떨어진 칸은 탭으로, 다른 줄은 줄바꿈으로 나눈다. */
function layout(items) {
  let out = '', last = null;
  for (const { str, transform, width, height } of items) {
    if (!str?.trim()) continue; // 빈칸 조각은 아래에서 간격으로 다시 잰다
    const [, , , , x, y] = transform, size = height || Math.abs(transform[3]) || 10;
    if (last) { const gap = x - last.end; out += Math.abs(y - last.y) > size * 0.5 || gap < -size ? '\n' : gap > size * 0.8 ? '\t' : gap > size * 0.15 ? ' ' : ''; }
    out += str; last = { y, end: x + width };
  }
  return out;
}

async function readPdf(blob, progress) {
  const task = pdfjs.getDocument({ data: await blob.arrayBuffer(), cMapUrl: here('vendor/cmaps/'), cMapPacked: true, wasmUrl: here('vendor/pdf/'), disableFontFace: true, isEvalSupported: false });
  try {
    const pdf = await task.promise, pages = Math.min(pdf.numPages, MAX_PAGES), texts = [], scans = [], notes = [], seen = new Set();
    for (let n = 1; n <= pages; n++) {
      const page = await pdf.getPage(n), { items } = await page.getTextContent();
      const text = layout(items), broken = (text.match(/[\uFFFD\uE000-\uF8FF]/g) ?? []).length > text.length / 50; // 글자 정보가 깨진 쪽
      texts.push(text, ...typed(await page.getAnnotations()));
      // 그림이 있거나, 글자가 없는데 무언가 그려진 쪽(글자를 선으로 바꾼 PDF)은 눈으로 보듯 읽는다
      const { picture, painted } = await drawings(page, seen), blank = painted > (text.trim() ? 150 : 0) && text.trim().length < 20;
      if (blank || broken || picture) scans.push({ page, first: blank || broken }); else page.cleanup();
      if (n % 20 === 0) progress(`${n}/${pages}쪽`);
    }
    // 글자를 못 읽은 쪽부터 보고, 정해 둔 시간이 지나면 남은 쪽은 사용자에게 알린다
    scans.sort((a, b) => b.first - a.first); const began = performance.now(); let looked = 0;
    for (const { page } of scans) {
      if (performance.now() - began > SCAN_TIME) break;
      progress(`사진이 있는 쪽 ${++looked}/${scans.length}`);
      const size = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: ENOUGH / Math.max(size.width, size.height) });
      const canvas = document.createElement('canvas'); canvas.width = viewport.width; canvas.height = viewport.height;
      await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport, intent: 'print' }).promise; // 화면용은 보이지 않는 창에서 끝나지 않는다
      texts.push(await recognize(prepare(canvas, canvas.width, canvas.height))); page.cleanup();
    }
    if (scans.length) notes.push(GUESSED);
    if ((await pdf.getMetadata().catch(() => null))?.info?.IsXFAPresent) notes.push('특수 서식(XFA)에 입력한 내용은 읽지 못함');
    const inside = Object.keys(await pdf.getAttachments().catch(() => null) ?? {}).length;
    if (inside) notes.push(`PDF에 첨부된 파일 ${inside}개는 읽지 못함`);
    if (scans.length > looked) notes.push(`사진이 있는 ${scans.length}쪽 중 ${looked}쪽만 봄`);
    if (pdf.numPages > MAX_PAGES) notes.push(`${pdf.numPages}쪽 중 ${MAX_PAGES}쪽만 봄`);
    return { text: texts.join('\n'), notes };
  } finally { await task.destroy(); }
}

// 확장이 보낸 통로(port)로만 파일을 받고 결과를 돌려준다. 글자 인식기는 하나라서 차례로 처리한다.
let turn = Promise.resolve();
addEventListener('message', ({ data, ports: [port] }) => {
  if (data !== 'prompt-shield' || !port) return;
  port.onmessage = ({ data: { id, kind, blob } }) => {
    turn = turn.then(async () => {
      try { port.postMessage({ id, ...await (kind === 'pdf' ? readPdf : readPicture)(blob, (progress) => port.postMessage({ id, progress })) }); }
      catch (e) { port.postMessage({ id, text: '', notes: [e?.name === 'PasswordException' ? '암호가 걸려 읽지 못함' : '내용을 읽지 못함'] }); }
    });
  };
  port.postMessage({ ready: true });
});
