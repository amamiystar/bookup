import * as pdfjs from './pdf.min.js';
{
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ICON = {
  deep: '<svg class="i" viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>',
  send: '<svg class="i" viewBox="0 0 16 16"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/></svg>',
  copy: '<svg class="i" viewBox="0 0 16 16"><rect x="5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M10.5 3H4a1.5 1.5 0 0 0-1.5 1.5V11"/></svg>',
  pin: '<svg class="i" viewBox="0 0 16 16"><path d="M8 10.5V14"/><path d="M5 2.5h6l-1 4 2 2.5H4l2-2.5z"/></svg>',
  x: '<svg class="i" viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  up: '<svg class="i" viewBox="0 0 16 16"><path d="M3 2.5h10M8 13.5V6M4.5 9.5 8 6l3.5 3.5"/></svg>',
  down: '<svg class="i" viewBox="0 0 16 16"><path d="M3 13.5h10M8 2.5V10M4.5 6.5 8 10l3.5-3.5"/></svg>',
  redo: '<svg class="i" viewBox="0 0 16 16"><path d="M13 8a5 5 0 1 1-1.5-3.6"/><path d="M13 2.5v2.5h-2.5"/></svg>',
  warn: '<svg class="i" viewBox="0 0 16 16" style="width:18px;height:18px;margin-top:2px;color:var(--danger)"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75M8 11h.01"/></svg>',
  clock: '<svg class="i" viewBox="0 0 16 16" style="width:18px;height:18px;margin-top:2px;color:var(--text2)"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/></svg>',
  arrow: '<svg class="arrow up" viewBox="0 0 16 8" aria-hidden="true"><path d="M0 8 L8 0 L16 8 Z"/><path d="M0 8 L8 0 L16 8"/></svg>'
};

/* ---------- prefs (this browser only) ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('fl.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('fl.' + k, JSON.stringify(v)); return true; } catch { return false; } }
};
const P = { model: store.get('model', 'sonnet'), depth: store.get('depth', 1), zoom: store.get('zoom', 1), fs: store.get('fs', 1), theme: store.get('theme', 'auto'), popW: store.get('popW', 480) };
const MODELS = { sonnet: { model: 'claude-sonnet-5-5', modelTier: 'default', effort: 'low', name: 'Sonnet' }, haiku: { model: 'claude-haiku-5-5', modelTier: 'quick', effort: 'low', name: 'Haiku' } };
const DEPTH = ['無', '短', '中', '長'];
const FS = [0.93, 1, 1.1, 1.2];

/* ---------- PDF.js worker (own file, same origin) ---------- */
try { pdfjs.GlobalWorkerOptions.workerPort = new Worker('./pdf.worker.min.js', { type: 'module' }); }
catch { pdfjs.GlobalWorkerOptions.workerSrc = './pdf.worker.min.js'; }

/* ---------- state ---------- */
const coarse = () => matchMedia('(pointer:coarse)').matches;
const S = { doc: null, name: '', pages: [], labels: null, chapters: [], cur: 0, tc: new Map(), sel: null, pops: [], firstCall: !store.get('asked', false) };
const sc = $('#sc'), pagesEl = $('#pages');

/* ---------- capabilities ---------- */
let samp = null, imgOK = false, dbx = null, uid = null, dl = null;
// Inside claude.ai the page calls Claude on the subscription (sample). Opened anywhere else
// (the API-key copy of Bookup on GitHub Pages), it calls the Anthropic API with the reader's own key instead.
const IN_CLAUDE = !!window.claude?.use;
const capReady = (async () => {
  if (!IN_CLAUDE) { samp = apiSample(); imgOK = true; setTimeout(() => { memoLoad(); shelfLoad(); cardsLoad(); }); return; }
  try { samp = await claude.use('sample'); if (samp) { const lim = await samp.limits().catch(() => null); imgOK = !!lim?.images; } } catch {}
  try { dl = await claude.use('downloads'); } catch {}
  try { const u = await claude.use('user'); uid = u ? await u.id() : null; dbx = uid ? await claude.use('db') : null; } catch {}
  memoLoad(); shelfLoad(); cardsLoad(); bkLoad();
})();

/* ---------- Claude through the reader's own API key (API-key copy only) ---------- */
// The key stays in this browser's localStorage and is sent only to api.anthropic.com.
const LINKS = { sub: 'https://claude.ai/artifact/FD2DrLWFJEazdMouTFusG8', api: 'https://amamiystar.github.io/bookup/' };
const apiKey = {
  get() { try { return localStorage.getItem('fl.apikey') || ''; } catch { return ''; } },
  set(v) { try { v ? localStorage.setItem('fl.apikey', v) : localStorage.removeItem('fl.apikey'); } catch {} }
};
const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
function apiSample() {
  const fail = (code, text, message) => Object.assign(new Error(message || code), { code, text });
  const call = async (input, opts = {}, withFallback = true) => {
    const key = apiKey.get();
    if (!key) throw fail('no_key');
    const msgs = typeof input === 'string' ? [{ role: 'user', content: input }] : input.map(m => ({ role: m.role, content: m.content }));
    if (opts.images?.length) {
      const last = msgs[msgs.length - 1];
      const imgs = await Promise.all(opts.images.map(async b => ({ type: 'image', source: { type: 'base64', media_type: b.type || 'image/png', data: await b64(b) } })));
      last.content = [...imgs, { type: 'text', text: String(last.content) }];
    }
    const model = opts.model || 'claude-sonnet-5-5';
    const body = { model, max_tokens: 16000, stream: true, messages: msgs, output_config: { effort: opts.effort || 'low' } };
    const headers = { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' };
    // Sonnet: if a safety check declines, let the API retry on a fallback model instead of failing
    if (withFallback && /sonnet|opus/.test(model)) { body.fallbacks = 'default'; headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'; }
    let text = '', stop = null, r;
    try { r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: JSON.stringify(body), signal: opts.signal }); }
    catch (e) { if (e?.name === 'AbortError') throw fail('cancelled', text); throw fail('offline'); }
    if (!r.ok) {
      const j = await r.json().catch(() => ({})); const m = j?.error?.message || '';
      if (r.status === 400 && withFallback && /fallback|beta/i.test(m)) return call(input, opts, false);
      if (r.status === 401 || r.status === 403) throw fail('bad_key', '', m);
      if (r.status === 429) throw fail('api_rate', '', m);
      if (r.status === 400 && /credit|billing|balance/i.test(m)) throw fail('no_credit', '', m);
      if (r.status === 400 && /image/i.test(m)) throw fail('image_rejected', '', m);
      throw fail('upstream_error', '', m);
    }
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
    try {
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const line = chunk.split('\n').find(l => l.startsWith('data:')); if (!line) continue;
          let ev; try { ev = JSON.parse(line.slice(5)); } catch { continue; }
          if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') { text += ev.delta.text; opts.onText?.({ text, delta: ev.delta.text }); }
          else if (ev.type === 'message_delta' && ev.delta?.stop_reason) stop = ev.delta.stop_reason;
          else if (ev.type === 'error') throw fail(ev.error?.type === 'overloaded_error' ? 'upstream_error' : 'upstream_error', text, ev.error?.message);
        }
      }
    } catch (e) { if (e?.name === 'AbortError') throw fail('cancelled', text); throw e?.code ? e : fail('upstream_error', text); }
    if (stop === 'refusal') throw fail('refused', text);
    if (!text) throw fail('empty_completion');
    return { text, truncated: stop === 'max_tokens', modelApplied: true };
  };
  const f = (input, opts) => call(input, opts);
  f.limits = async () => ({ images: true });
  return f;
}

/* ---------- segmented controls ---------- */
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
const isNight = () => P.theme === 'dark' || (P.theme !== 'light' && darkMQ.matches);
darkMQ.addEventListener?.('change', () => syncControls());
function syncControls() {
  $$('.seg[data-k=model] button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === P.model));
  $$('.seg[data-k=depth] button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === P.depth));
  $('#zoomv').textContent = $('#zoomv2').textContent = Math.round(P.zoom * 100) + '%';
  document.documentElement.style.setProperty('--fs', FS[P.fs]);
  // 昼 / 夜 / 自動: 夜 darkens both the screen and the page itself (the page is inverted); 自動 follows the device
  $$('.seg[data-k=theme] button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === P.theme));
  document.documentElement.classList.toggle('invert', isNight());
  if (P.theme === 'light' || P.theme === 'dark') document.documentElement.dataset.theme = P.theme; else delete document.documentElement.dataset.theme;   // auto: follow the device
}
function setPref(k, v) { P[k] = v; store.set(k, v); syncControls(); }
$$('.seg[data-k]').forEach(g => g.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; setPref(g.dataset.k, g.dataset.k === 'depth' ? +b.dataset.v : b.dataset.v); }));
syncControls();

/* ---------- opening a PDF ---------- */
const fileIn = $('#file');
$('#pick').onclick = () => fileIn.click();
$('#open').onclick = () => fileIn.click();
fileIn.onchange = () => { const f = fileIn.files[0], x = pendPick; pendPick = null; fileIn.value = ''; if (!f) return;
  if (x) { pickFor = keyOf(x); openFile(f, Math.min(x.page || 0, (x.pages || 1) - 1)); } else openFile(f); };
addEventListener('focus', () => setTimeout(() => { if (!fileIn.files.length) pendPick = null; }, 1000)); // picker closed without a file
addEventListener('dragover', e => { e.preventDefault(); $('#drop').classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('#drop').classList.remove('over'); });
addEventListener('drop', e => { e.preventDefault(); $('#drop').classList.remove('over');
  const dirs = [...(e.dataTransfer?.items || [])].map(i => i.webkitGetAsEntry?.()).filter(d => d?.isDirectory); if (dirs.length) { foldDrop(dirs); return; }
  const f = [...(e.dataTransfer?.files || [])].find(f => /pdf$/i.test(f.name) || f.type === 'application/pdf'); if (f) openFile(f); });

const idb = { db: null,
  async open() { if (this.db) return this.db; this.db = await new Promise((res, rej) => { const r = indexedDB.open('fl', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); return this.db; },
  async get(k) { try { const d = await this.open(); return await new Promise(res => { const r = d.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(null); }); } catch { return null; } },
  async put(k, v) { try { const d = await this.open(); return await new Promise(res => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(true); t.onerror = t.onabort = () => res(false); }); } catch { return false; } } };
(async () => { const last = await idb.get('last'); if (last?.blob && !S.doc) { const pos = await idb.get('pos'); const at = pos?.name === last.name ? pos : last; $('#recent').hidden = false; $('#reopen').textContent = last.name + (at.label ? ' · p.' + at.label : ''); $('#reopen').onclick = () => openFile(new File([last.blob], last.name), at.page || 0); } })();

async function openFile(file, startPage = 0, byLink = false) {   // byLink: the paper this tab was opened for, so its #p-... stays in the address
  $('#loading').textContent = `${file.name} を開いています…`;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const task = pdfjs.getDocument({ data, isEvalSupported: false });
    task.onProgress = p => { if (p.total) $('#loading').textContent = `開いています… ${Math.round(p.loaded / p.total * 100)}%`; };
    const doc = await task.promise;
    if (S.doc) { S.doc.destroy(); }
    Object.assign(S, { doc, name: file.name, pages: [], tc: new Map(), col: new Map(), sel: null, outlineTxt: null, kind: null, key: null, fp: (doc.fingerprints?.[0] || '').toLowerCase(), moved: false, openPage: startPage });
    if (mBook !== '*') { mBook = ''; store.set('mbook', ''); } draftTurn(); renderMemo(); // memo follows the book that is open
    closeAllPops(true);
    S.labels = await doc.getPageLabels().catch(() => null);
    S.title = await bookTitle(doc, file.name); document.title = S.title + ' - Bookup';   // tells the tabs apart
    if (!byLink) leaveLink();
    S.chapters = await readChapters(doc);
    await buildPages();
    $('#empty').hidden = true; $('#bar').hidden = false; $('#loading').textContent = '';
    if (startPage) S.pages[startPage]?.el.scrollIntoView({ block: 'start' });
    S.blob = file; idb.put('last', { name: file.name, blob: file, page: startPage, label: label(startPage) }); idb.put('pos', { name: file.name, page: startPage, label: label(startPage) });
    updateWhere();
    const tok = S.doc; setTimeout(() => { if (S.doc === tok) { buildRefs(tok).catch(e => console.warn(e)); buildAbbr(tok).catch(e => console.warn(e)); libAdd(file, tok).catch(e => console.warn(e)); } }, 400);
  } catch (e) {
    console.error(e);
    $('#loading').textContent = 'このPDFは開けませんでした。ファイルが壊れていないか確かめてください。';
  }
}

async function bookTitle(doc, name) {
  let t = ''; try { t = ((await doc.getMetadata())?.info?.Title || '').trim(); } catch {}
  if (/goodman/i.test(t + ' ' + name)) return 'J. W. Goodman "Introduction to Fourier Optics" 第4版';
  return t || name.replace(/\.pdf$/i, '');
}
async function readChapters(doc) {
  const out = [];
  try {
    const ol = await doc.getOutline();
    for (const o of ol || []) {
      let dest = o.dest; if (typeof dest === 'string') dest = await doc.getDestination(dest);
      if (!Array.isArray(dest)) continue;
      const idx = typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0]);
      out.push({ idx, name: chapName(o.title) });
    }
  } catch {}
  return out.sort((a, b) => a.idx - b.idx);
}
function chapName(t) {
  let m = /chapter\s*(\d+)/i.exec(t); if (m) return `第${m[1]}章`;
  m = /appendix\s*([A-Z])/i.exec(t); if (m) return `付録${m[1].toUpperCase()}`;
  if (/front|preface|contents/i.test(t)) return '前付け';
  if (/index/i.test(t)) return '索引';
  if (/bibliograph|references/i.test(t)) return '参考文献';
  return t.replace(/\s+/g, ' ').slice(0, 24);
}
const label = i => S.labels?.[i] || String(i + 1);
const chapter = i => { let c = ''; for (const ch of S.chapters) if (ch.idx <= i) c = ch.name; return c; };
const where = i => [chapter(i), 'p.' + label(i)].filter(Boolean).join(' · ');

/* ---------- page layout and rendering ---------- */
function baseWidth() { const W = Math.min(innerWidth, sc.clientWidth || innerWidth); return W >= 1540 ? 880 : W >= 900 ? Math.min(W - 48, 1040) : W >= 600 ? W - 24 : W - 8; }
let io;
async function buildPages() {
  pagesEl.querySelectorAll('.page').forEach(e => e.remove()); hideChip(); // keep the chip element: it lives inside #pages
  const p1 = await S.doc.getPage(1); const vp = p1.getViewport({ scale: 1 });
  S.pw = vp.width; S.ph = vp.height;
  io?.disconnect();
  io = new IntersectionObserver(ents => { for (const en of ents) { const pg = S.pages[+en.target.dataset.i]; if (!pg) continue; pg.near = en.isIntersecting; if (pg.near) renderPage(pg); else unrender(pg); } }, { root: sc, rootMargin: coarse() ? '900px 0px' : '1600px 0px' });
  for (let i = 0; i < S.doc.numPages; i++) {
    const d = el('div', 'page'); d.dataset.i = i; d.setAttribute('aria-label', 'ページ ' + label(i));
    d.append(el('div', 'ph', 'p.' + label(i)));
    pagesEl.append(d); const pg = { i, el: d, state: 0 }; S.pages.push(pg); io.observe(d);
  }
  layoutPages();
}
function layoutPages() {
  const w = Math.round(baseWidth() * P.zoom), h = Math.round(w * S.ph / S.pw);
  S.cssW = w; S.cssH = h;
  if (S.sel) clearSel(); // the selected words are re-drawn at the new size, so the old selection no longer points anywhere
  for (const pg of S.pages) { pg.el.style.width = w + 'px'; pg.el.style.height = h + 'px'; if (pg.state) { unrender(pg, true); if (pg.near) renderPage(pg); } }
}
async function getTC(i) {
  if (!S.tc.has(i)) S.tc.set(i, S.doc.getPage(i + 1).then(p => p.getTextContent()));
  return S.tc.get(i);
}
async function renderPage(pg) {
  if (pg.state) return; pg.state = 1; const tok = pg.tok = {};
  try {
    const page = await S.doc.getPage(pg.i + 1);
    const cssScale = S.cssW / S.pw, dpr = Math.min(devicePixelRatio || 1, 2);
    let scale = Math.min(cssScale * dpr, 2600 / S.pw);
    if (coarse()) scale = Math.min(scale, Math.sqrt(6e6 / (S.pw * S.ph))); // phones: keep each page canvas under ~6 MP
    const vp = page.getViewport({ scale });
    const cv = document.createElement('canvas'); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
    pg.task = page.render({ canvasContext: cv.getContext('2d', { alpha: false }), viewport: vp });
    await pg.task.promise; if (pg.tok !== tok) return;
    const tl = el('div', 'textLayer'); tl.style.setProperty('--scale-factor', cssScale);
    const tc = await getTC(pg.i); if (pg.tok !== tok) return;
    const layer = new pdfjs.TextLayer({ textContentSource: tc, container: tl, viewport: page.getViewport({ scale: cssScale }) });
    await layer.render(); if (pg.tok !== tok) return;
    const end = el('div', 'endOfContent'); tl.append(end);
    pg.divs = layer.textDivs; pg.map = new Map(layer.textDivs.map((d, k) => [d, k])); pg.col = colInfo(pg.i, tc);
    pg.el.querySelector('.ph')?.remove(); pg.el.querySelector('canvas')?.remove(); pg.el.querySelector('.textLayer')?.remove();
    pg.el.append(cv, tl); pg.cv = cv; pg.state = 2; markCites(pg); drawHL(pg);
  } catch (e) { if (e?.name !== 'RenderingCancelledException') console.warn(e); pg.state = 0; }
}
function unrender(pg, force) {
  if (!pg.state) return;
  if (!force && S.sel && S.sel.pages?.includes(pg.i)) return; // keep what is selected
  pg.tok = null; try { pg.task?.cancel(); } catch {}
  const cv = pg.el.querySelector('canvas'); if (cv) { cv.width = cv.height = 0; cv.remove(); } // zero size first: iOS frees canvas memory only then
  pg.el.querySelector('.textLayer')?.remove(); pg.el.querySelectorAll('.cm').forEach(x => x.remove());
  if (!pg.el.querySelector('.ph')) pg.el.append(el('div', 'ph', 'p.' + label(pg.i)));
  pg.cv = null; pg.divs = null; pg.state = 0;
}
// two-column pages: a drag that starts in one column selects only that column, unless the pointer goes over to the other one
let colDrag = null;
function colLock(pg, side) { pg.divs.forEach((d, k) => d.classList.toggle('nosel', !!side && !!pg.col.cls[k] && pg.col.cls[k] !== 'F' && pg.col.cls[k] !== side)); }
document.addEventListener('pointerdown', e => {
  $$('.textLayer .nosel').forEach(d => d.classList.remove('nosel')); colDrag = null;
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  const pgEl = e.target.closest?.('.page'); const pg = pgEl && S.pages[+pgEl.dataset.i];
  if (!pg?.col || !pg.divs || !e.target.closest('.textLayer')) return;
  const r = pgEl.getBoundingClientRect(), side = (e.clientX - r.left) / r.width < pg.col.g ? 'L' : 'R';
  colDrag = { pg, side, r }; colLock(pg, side);
}, true);
document.addEventListener('pointerup', () => { if (colDrag) colDrag.up = true; }, true);
document.addEventListener('pointermove', e => {
  if (!colDrag || colDrag.up) return;
  const f = (e.clientX - colDrag.r.left) / colDrag.r.width, g = colDrag.pg.col.g;
  if ((colDrag.side === 'L' && f > g + 0.03) || (colDrag.side === 'R' && f < g - 0.03)) { colLock(colDrag.pg, null); colDrag = null; } // the reader means both columns
}, { passive: true });
// the selected words as running text: lines joined, line-end hyphens joined, OCR tail repeats dropped, other column left out
function rangeText(r, keepParas) {
  const parts = [];
  for (const pg of S.pages) {
    if (!pg.divs) continue;
    for (const d of pg.divs) {
      if (!r.intersectsNode(d) || d.classList.contains('nosel')) continue;
      let t = d.textContent;
      if (d.contains(r.endContainer) && r.endContainer.nodeType === 3) t = t.slice(0, r.endOffset);
      if (d.contains(r.startContainer) && r.startContainer.nodeType === 3) t = t.slice(r.startOffset);
      t = t.replace(/\s+/g, ' ').trim(); if (!t) continue;
      const q = d.getBoundingClientRect(); parts.push({ t, top: q.top, h: q.height || 1, pg: pg.i });
    }
  }
  if (!parts.length) return '';
  let out = parts[0].t;
  for (let k = 1; k < parts.length; k++) {
    const a = parts[k - 1], b = parts[k], h = Math.max(a.h, b.h);
    const sameLine = a.pg === b.pg && Math.abs(b.top - a.top) < h * 0.5;
    if (keepParas && !sameLine && a.pg === b.pg && b.top - a.top > h * 2.2) out += '\n\n' + b.t; // paragraph gap
    else if (!sameLine && /[A-Za-z]-$/.test(out) && /^[a-z]/.test(b.t)) out = out.slice(0, -1) + b.t; // hyphen at line end
    else if (!sameLine && dupTail(out, b.t)) { const rest = b.t.split(' ').slice(1).join(' '); if (rest) out += ' ' + rest; } // OCR repeats a word's tail on the next line (mathemat|ics ics)
    else out += ' ' + b.t;
  }
  return out;
}
// text layer selection smoothing (as in PDF.js viewer)
document.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') return; const tl = e.target.closest?.('.textLayer'); if (tl) tl.classList.add('selecting'); });
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => $$('.textLayer.selecting').forEach(t => t.classList.remove('selecting')));

// copy from the text layer: PDF.js puts a line break after every OCR word item, so rebuild the text by line
const dupTail = (out, t) => { const w = (out.match(/([A-Za-z]+)$/) || [])[1], f = (t.match(/^([a-z]+)\b/) || [])[1]; return !!(w && f && f.length >= 3 && w.length > f.length && w.endsWith(f)); };
document.addEventListener('copy', e => {
  const s = getSelection(); if (!s || s.isCollapsed || !s.rangeCount) return;
  const r = s.getRangeAt(0), inTL = n => (n.nodeType === 3 ? n.parentElement : n)?.closest?.('.textLayer');
  if (!inTL(r.startContainer) && !inTL(r.endContainer)) return;
  const out = rangeText(r, true); if (!out) return;
  e.clipboardData.setData('text/plain', out); e.preventDefault();
});

function zoomBy(d) {
  if (!S.doc) return;
  const steps = [0.5, 0.67, 0.75, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5, 3];
  let k = steps.findIndex(s => s >= P.zoom - 0.001); if (k < 0) k = 4;
  k = Math.max(0, Math.min(steps.length - 1, k + d));
  const frac = sc.scrollTop / Math.max(1, sc.scrollHeight);
  setPref('zoom', steps[k]); floatPops(); hideChip(); layoutPages();
  sc.scrollTop = frac * sc.scrollHeight;
}
function zoomTo(z, ox, oy, mx, my) { // ox,oy: point in #pages coords; mx,my: same point in viewport coords
  z = Math.max(0.5, Math.min(3, Math.round(z * 20) / 20)); if (Math.abs(z - P.zoom) < 0.01) return;
  const pgEl = S.pages.find(pg => pg.el.offsetTop + pg.el.offsetHeight >= oy) || S.pages[S.pages.length - 1];
  const fy = (oy - pgEl.el.offsetTop) / pgEl.el.offsetHeight, fx = (ox - pgEl.el.offsetLeft) / pgEl.el.offsetWidth;
  const sr = sc.getBoundingClientRect();
  setPref('zoom', z); floatPops(); hideChip(); layoutPages();
  sc.scrollTop = pgEl.el.offsetTop + fy * pgEl.el.offsetHeight - (my - sr.top);
  sc.scrollLeft = pgEl.el.offsetLeft + fx * pgEl.el.offsetWidth - (mx - sr.left);
}
/* trackpad pinch (Mac sends wheel + ctrlKey) and Ctrl/⌘ + wheel: preview with a transform, re-render when it stops */
let wz = null;
sc.addEventListener('wheel', e => {
  if (!(e.ctrlKey || e.metaKey) || !S.doc) return;
  e.preventDefault();
  if (!wz) {
    const pr = pagesEl.getBoundingClientRect();
    wz = { s: 1, mx: e.clientX, my: e.clientY, ox: e.clientX - pr.left, oy: e.clientY - pr.top };
    pagesEl.style.transformOrigin = `${wz.ox}px ${wz.oy}px`; pagesEl.style.willChange = 'transform';
  }
  const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  wz.s = Math.max(0.5 / P.zoom, Math.min(3 / P.zoom, wz.s * Math.exp(-dy * 0.01)));
  pagesEl.style.transform = `scale(${wz.s})`;
  clearTimeout(wz.t); wz.t = setTimeout(() => {
    const w = wz; wz = null; pagesEl.style.transform = ''; pagesEl.style.transformOrigin = ''; pagesEl.style.willChange = '';
    zoomTo(P.zoom * w.s, w.ox, w.oy, w.mx, w.my);
  }, 180);
}, { passive: false });
$('#zin').onclick = () => zoomBy(1); $('#zout').onclick = () => zoomBy(-1);
$$('#menu [data-z]').forEach(b => b.onclick = () => zoomBy(+b.dataset.z));
// keep the reading position across rotation / window width changes: remember where the top of the screen is in page terms
let anchor = null, frozen = 0;
function takeAnchor() {
  if (!S.pages.length || frozen) return;
  const y = sc.scrollTop; let pg = S.pages[0];
  for (const p of S.pages) { if (p.el.offsetTop <= y) pg = p; else break; }
  anchor = { i: pg.i, f: (y - pg.el.offsetTop) / Math.max(1, pg.el.offsetHeight), x: sc.scrollLeft / Math.max(1, sc.scrollWidth) };
}
function restoreAnchor() {
  const pg = anchor && S.pages[anchor.i]; if (!pg) return;
  sc.scrollTop = pg.el.offsetTop + anchor.f * pg.el.offsetHeight; sc.scrollLeft = anchor.x * sc.scrollWidth;
}
const freeze = () => { if (!frozen) takeAnchor(); frozen = performance.now(); };
addEventListener('orientationchange', freeze); screen.orientation?.addEventListener?.('change', freeze);
let rsT, lastW = innerWidth; addEventListener('resize', () => {
  if (S.doc && innerWidth !== lastW) freeze(); // stop scroll events from the reflow moving the anchor
  clearTimeout(rsT); rsT = setTimeout(() => {
  // phones change the height when the address bar slides; re-render pages only when the width changes
  if (S.doc && innerWidth !== lastW) { lastW = innerWidth; layoutPages(); restoreAnchor(); setTimeout(restoreAnchor, 250); } // iOS settles the viewport a little later
  setTimeout(() => { frozen = 0; takeAnchor(); }, 400);
  placeMemo(); S.pops.forEach(placePop); }, 150); });

/* ---------- pinch to zoom (touch): preview with a transform, then re-render at the new size ---------- */
let pinch = null;
const tdist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
sc.addEventListener('touchstart', e => {
  if (e.touches.length !== 2 || !S.doc || boxMode) return;
  const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2, my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
  const pr = pagesEl.getBoundingClientRect();
  pinch = { d0: tdist(e.touches), z0: P.zoom, s: 1, mx, my, ox: mx - pr.left, oy: my - pr.top };
  pagesEl.style.transformOrigin = `${pinch.ox}px ${pinch.oy}px`; pagesEl.style.willChange = 'transform';
}, { passive: true });
sc.addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  const z = Math.max(0.5, Math.min(3, pinch.z0 * tdist(e.touches) / pinch.d0)); pinch.s = z / pinch.z0;
  pagesEl.style.transform = `scale(${pinch.s})`;
}, { passive: false });
function endPinch() {
  if (!pinch) return; const p = pinch; pinch = null;
  pagesEl.style.transform = ''; pagesEl.style.transformOrigin = ''; pagesEl.style.willChange = '';
  const z = Math.round(p.z0 * p.s * 20) / 20; if (Math.abs(z - p.z0) < 0.03) return;
  // keep the point under the fingers where it was: remember which page and where on it
  const pgEl = S.pages.find(pg => pg.el.offsetTop + pg.el.offsetHeight >= p.oy) || S.pages[S.pages.length - 1];
  const fy = (p.oy - pgEl.el.offsetTop) / pgEl.el.offsetHeight, fx = (p.ox - pgEl.el.offsetLeft) / pgEl.el.offsetWidth;
  setPref('zoom', z); floatPops(); hideChip(); layoutPages();
  sc.scrollTop = pgEl.el.offsetTop + fy * pgEl.el.offsetHeight - p.my;
  sc.scrollLeft = pgEl.el.offsetLeft + fx * pgEl.el.offsetWidth - p.mx;
}
sc.addEventListener('touchend', e => { if (e.touches.length < 2) endPinch(); });
sc.addEventListener('touchcancel', endPinch);

/* ---------- bar hide/show, current page ---------- */
let lastY = 0, ticking = false;
sc.addEventListener('scroll', () => {
  if (ticking) return; ticking = true;
  requestAnimationFrame(() => {
    ticking = false; const y = sc.scrollTop, bar = $('#bar');
    if (y > lastY + 8 && y > 80 && !$('#menu').classList.contains('on')) bar.classList.add('hide');
    else if (y < lastY - 8) bar.classList.remove('hide');
    lastY = y; updateWhere(); placeChip(); takeAnchor();
  });
}, { passive: true });
addEventListener('pointermove', e => { if (e.clientY < 12) $('#bar').classList.remove('hide'); }, { passive: true });
function updateWhere() {
  if (!S.pages.length) return;
  const mid = sc.scrollTop + innerHeight * 0.4; let i = 0;
  for (const pg of S.pages) { if (pg.el.offsetTop <= mid) i = pg.i; else break; }
  S.cur = i; $('#where').textContent = where(i);
  clearTimeout(updateWhere.t); updateWhere.t = setTimeout(() => { if (S.blob) { idb.put('pos', { name: S.name, page: i, label: label(i) }); libPos(i); } }, 1500); // position only: re-writing the PDF itself on every scroll is heavy on phones
}

/* ---------- selection chip ---------- */
const chip = $('#chip'), cT = $('#cT'), cN = $('#cN');
let chipT;
document.addEventListener('selectionchange', () => { clearTimeout(chipT); chipT = setTimeout(readSelection, 140); });
let chipPress = 0;
function readSelection() {
  const s = getSelection();
  // a tap on the docked chip can clear the selection on phones before its click arrives: keep the chip for that tap
  if (!s || s.isCollapsed || !s.rangeCount) { if (!S.sel?.box && performance.now() - chipPress > 900) hideChip(); return; }
  const r = s.getRangeAt(0);
  const sp = r.startContainer.parentElement?.closest('.page'), ep = r.endContainer.parentElement?.closest('.page');
  const inText = n => (n.nodeType === 3 ? n.parentElement : n)?.closest('.textLayer');
  if (!sp || !inText(r.startContainer)) { hideChip(); return; }
  // phones: the finger's selection stays in the column where it starts (a mouse drag does this on pointerdown)
  let lockSide = null; const spg = S.pages[+sp.dataset.i];
  if (!colDrag && coarse() && spg?.col && spg.divs) {
    const d0 = (r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer)?.closest('span'), k = d0 ? spg.map.get(d0) : null;
    const side = k != null ? spg.col.cls[k] : '';
    if (side === 'L' || side === 'R') { lockSide = side; colLock(spg, side); }
  }
  const text = (rangeText(r) || s.toString()).replace(/\s+/g, ' ').trim(); if (!text) { hideChip(); return; }
  let rects = [...r.getClientRects()].filter(q => q.width > 1 && q.height > 1);
  if (lockSide) { const pr = spg.el.getBoundingClientRect(), gx = pr.left + spg.col.g * pr.width; rects = rects.filter(q => q.top > pr.bottom || q.bottom < pr.top || (lockSide === 'L' ? (q.left + q.right) / 2 < gx : (q.left + q.right) / 2 > gx)); }
  if (!rects.length) return;
  S.sel = { text, range: r.cloneRange(), rects: rects.map(q => ({ l: q.left, t: q.top, r: q.right, b: q.bottom })), page: +sp.dataset.i, endPage: +(ep || sp).dataset.i, scroll: sc.scrollTop };
  S.sel.pages = [S.sel.page, S.sel.endPage];
  showChip();
}
function showChip() {
  const ch = $('#cH'); if (ch) { const on = !S.sel.box && S.pages.length && hlHits(selRects(S.sel)).length; ch.firstChild.textContent = on ? '線を消す' : '線を引く'; ch.hidden = !!S.sel.box; }
  const words = S.sel.box ? 0 : S.sel.text.split(/\s+/).length;
  cN.hidden = !(words >= 1 && words <= 3 && S.sel.text.length <= 48);
  cT.firstChild.textContent = S.sel.box ? '画像で訳' : '訳';
  chip.classList.add('on'); chip.classList.remove('dim');
  const dock = coarse(); chip.classList.toggle('dock', dock);
  if (dock && chip.parentElement !== document.body) document.body.append(chip);
  placeChip();
  clearTimeout(showChip.t); showChip.t = setTimeout(() => chip.classList.add('dim'), 5000);
}
function placeChip() {
  if (!S.sel || !chip.classList.contains('on') || chip.classList.contains('dock')) return;
  const dy = sc.scrollTop - S.sel.scroll, last = S.sel.rects[S.sel.rects.length - 1];
  const pr = pagesEl.getBoundingClientRect();
  let x = last.r - pr.left - 40, y = last.b - dy - pr.top + 8;
  x = Math.max(8, Math.min(x, pagesEl.scrollWidth - 140));
  chip.style.left = x + 'px'; chip.style.top = y + 'px';
  if (chip.parentElement !== pagesEl) pagesEl.append(chip);
}
function hideChip() { chip.classList.remove('on'); }
cT.onclick = () => translateSel();
cN.onclick = () => addSelToMemo();
$('#cH').onclick = () => toggleHL();
chip.addEventListener('pointerdown', e => { chipPress = performance.now(); e.preventDefault(); }); // keep the selection
$('#cX').onclick = () => clearSel();
function clearSel() { hideChip(); getSelection().removeAllRanges(); $$('.page .box').forEach(b => b.remove()); S.sel = null; }

/* ---------- ⌥-drag box select (figures, formulas, pages without text) ---------- */
let boxSt = null, boxMode = false;
function setBoxMode(on) {
  boxMode = on; sc.classList.toggle('boxing', on);
  if (on) { clearSel(); toast('図や式を指でなぞって囲んでください', 'やめる', () => setBoxMode(false), 15000); }
  else if ($('#tmsg').textContent.startsWith('図や式を')) $('#toast').classList.remove('on');
}
$('#mbox').onclick = () => { $('#menu').classList.remove('on'); if (coarse()) setBoxMode(true); else toast('⌥（Option）を押しながらドラッグで囲めます'); };
pagesEl.addEventListener('pointerdown', e => {
  if ((!e.altKey && !boxMode) || e.button !== 0) return; const pgEl = e.target.closest('.page'); if (!pgEl) return;
  e.preventDefault(); getSelection().removeAllRanges();
  const r = pgEl.getBoundingClientRect(); const b = el('div', 'box'); pgEl.append(b);
  boxSt = { pgEl, x0: e.clientX - r.left, y0: e.clientY - r.top, b, r };
  try { pgEl.setPointerCapture(e.pointerId); } catch {}
});
pagesEl.addEventListener('pointermove', e => {
  if (!boxSt) return; const { r, x0, y0, b } = boxSt; const x = e.clientX - r.left, y = e.clientY - r.top;
  Object.assign(b.style, { left: Math.min(x, x0) + 'px', top: Math.min(y, y0) + 'px', width: Math.abs(x - x0) + 'px', height: Math.abs(y - y0) + 'px' });
});
pagesEl.addEventListener('pointerup', e => {
  if (!boxSt) return; const { pgEl, b } = boxSt; boxSt = null; setBoxMode(false);
  const bx = b.getBoundingClientRect(); if (bx.width < 12 || bx.height < 8) { b.remove(); return; }
  $$('.page .box').forEach(o => o !== b && o.remove());
  S.sel = { box: b, text: '', rects: [{ l: bx.left, t: bx.top, r: bx.right, b: bx.bottom }], page: +pgEl.dataset.i, endPage: +pgEl.dataset.i, scroll: sc.scrollTop };
  S.sel.pages = [S.sel.page]; showChip();
});

/* ---------- text assembly (requirements F2) ---------- */
/*F2*/
const LIG = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', '“': '"', '”': '"', '‘': "'", '’': "'", '­': '' };
const norm = s => s.replace(/[ﬀﬁﬂﬃﬄ“”‘’­]/g, c => LIG[c]).replace(/\s+/g, ' ');
const EQNUM = /\(\s*\d{1,2}\s*[-–]\s*\d{1,3}\s*[a-z]?\s*\)\s*$/;
// two-column pages: find an empty vertical strip in the middle (the gutter). Returns null for one-column pages.
function colInfo(i, tc) {
  if (!S.col) S.col = new Map();
  if (S.col.has(i)) return S.col.get(i);
  const W = S.pw, N = 200, cov = new Array(N).fill(0); let n = 0;
  const its = tc.items.map(it => it.str && it.str.trim() ? { x: it.transform[4], y: it.transform[5], w: it.width } : null);
  // full-width lines (titles, author lists, affiliations on a paper's first page) are left out of the gutter search
  for (const it of its) { if (!it || it.w <= 0) continue; n++; if (it.w > W * 0.47) continue; const a = Math.max(0, Math.floor(it.x / W * N)), b = Math.min(N - 1, Math.floor((it.x + it.w) / W * N)); for (let k = a; k <= b; k++) cov[k]++; }
  let res = null;
  if (n >= 30) {
    const mid = cov.slice(N * 0.15, N * 0.85).slice().sort((a, b) => a - b), med = mid[mid.length >> 1] || 0;
    let best = -1; for (let k = Math.round(N * 0.3); k <= Math.round(N * 0.7); k++) if (best < 0 || cov[k] < cov[best]) best = k;
    let a = best, b = best; while (a > 0 && cov[a - 1] <= cov[best]) a--; while (b < N - 1 && cov[b + 1] <= cov[best]) b++;
    const g = (a + b + 1) / 2 / N * W;
    const L = its.filter(it => it && it.x + it.w <= g), R = its.filter(it => it && it.x >= g);
    // lines across the gutter count against two columns only where both columns have text beside them (a block above or below both is a header)
    const span = a => [Math.min(...a.map(it => it.y)), Math.max(...a.map(it => it.y))];   // from column-wide lines, so author names and addresses do not stretch it
    const Lw = L.filter(it => it.w > W * 0.3), Rw = R.filter(it => it.w > W * 0.3);
    let inner = 0;
    if (Lw.length && Rw.length) { const [l0, l1] = span(Lw), [r0, r1] = span(Rw), lo = Math.max(l0, r0), hi = Math.min(l1, r1); inner = its.filter(it => it && it.x < g && it.x + it.w > g && it.y >= lo && it.y <= hi).length; }
    if (med >= 6 && cov[best] <= Math.max(2, med * 0.12) && inner <= Math.max(2, med * 0.12) && L.length >= Math.max(8, n * 0.06) && R.length >= Math.max(8, n * 0.06))   // a last page with a short column of references still counts
      res = { g: g / W, cls: its.map(it => !it ? '' : it.x + it.w <= g ? 'L' : it.x >= g ? 'R' : 'F') };
  }
  S.col.set(i, res); return res;
}
function pageLines(i, tc, refs = false) {
  const col = colInfo(i, tc);
  const H = S.ph, W = S.pw, items = [];
  tc.items.forEach((it, k) => {
    if (!it.str || !it.str.trim()) return;
    const x = it.transform[4], y = it.transform[5], h = Math.max(4, Math.hypot(it.transform[2], it.transform[3]) || it.height);
    if (y > H * 0.94) return;                                   // running head (top edge)
    if (y < H * 0.065 && /^\s*[\divxlc]{1,4}\s*$/i.test(it.str)) return; // folio at the foot
    if (x + it.width < W * 0.1 || x > W * 0.935) return;         // margin junk
    items.push({ k, x, y, h, w: it.width, s: it.str, c: col ? col.cls[k] : '', top: y > H * 0.875 });
  });
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  let lines = [];
  for (const it of items) { const L = lines.find(l => l.c === it.c && Math.abs(l.y - it.y) < Math.min(l.h, it.h) * 0.55); if (L) L.items.push(it); else lines.push({ y: it.y, h: it.h, c: it.c, items: [it] }); }
  // superscripts (citation numbers, footnote marks) are raised: put them back on the line they belong to
  const hm = items.map(it => it.h).sort((a, b) => a - b)[items.length >> 1] || 0;
  lines = lines.filter(L => {
    if (L.h >= hm * 0.85 || !L.items.every(it => it.h < hm * 0.85)) return true;
    const host = lines.find(M => M !== L && M.c === L.c && M.h >= hm * 0.85 && L.y > M.y && L.y - M.y < M.h * 0.7);
    if (!host) return true; host.items.push(...L.items); return false;
  });
  lines.sort((a, b) => b.y - a.y);
  // a short line near the top with a page number is a running head (Goodman); a long one is body text (papers with small margins)
  // in a reference list the entry carried over from the page before can start with such a short line: kept when the next line of its column follows closely
  const goesOn = L => refs && lines.some(M => M !== L && M.c === L.c && M.y < L.y && L.y - M.y < L.h * 1.8);
  lines = lines.filter(L => goesOn(L) || !(L.items.every(it => it.top) && (L.items.some(it => /^\s*\d{1,4}\s*$/.test(it.s)) || L.items.map(it => it.s).join(' ').split(/\s+/).filter(Boolean).length <= 6)));
  if (col) { // read the left column, then the right one, between full-width lines (titles, wide figures)
    const out = []; let seg = [];
    const flush = () => { out.push(...seg.filter(l => l.c === 'L'), ...seg.filter(l => l.c === 'R')); seg = []; };
    for (const L of lines) { if (L.c === 'F') { flush(); out.push(L); } else seg.push(L); }
    flush(); lines = out;
  }
  for (const L of lines) { L.items.sort((a, b) => a.x - b.x); L.page = i; }
  return lines;
}
async function assemble(center, r = 1) {
  const ids = []; for (let i = center - r; i <= center + r; i++) if (i >= 0 && i < S.doc.numPages) ids.push(i);
  let lines = [];
  for (const i of ids) lines = lines.concat(pageLines(i, await getTC(i)));
  // mark display math (lines with an equation number, or symbol-heavy lines with few real words, and their garbled neighbours)
  for (const L of lines) {
    const t = L.items.map(x => x.s).join(' '), toks = t.split(/\s+/).filter(Boolean);
    const real = toks.filter(w => /^[("']?([a-z]{2,}|[A-Z][a-z]{2,})('s)?[)"',.;:]*$/.test(w)).length;
    L.garb = toks.length <= 14 && real / toks.length < 0.45;
    L.math = EQNUM.test(t) || (/[=∫∑Σ√≈≤≥∂∞]/.test(t) && L.garb);
    L.eq = (EQNUM.exec(t)?.[0] || '').replace(/\s+/g, '').replace('–', '-');
  }
  for (let pass = 0; pass < 3; pass++) lines.forEach((L, k) => { if (!L.math && L.garb && (lines[k - 1]?.math || lines[k + 1]?.math) && lines[k - 1]?.page === L.page) L.math = true; });
  let out = '', map = new Map(), prevLast = null, inMath = false;
  for (const L of lines) {
    if (L.math) {
      if (!inMath) out += (out && !out.endsWith(' ') ? ' ' : '') + '[式' + (L.eq ? ' ' + L.eq : '') + '] ';
      else if (L.eq && out.endsWith('[式] ')) out = out.slice(0, -4) + `[式 ${L.eq}] `;
      inMath = true; prevLast = null; continue;
    }
    inMath = false;
    L.items.forEach((it, n) => {
      let s = norm(it.s).trim(), cut = 0, glue = false;
      if (n === 0 && prevLast) {
        const fw = (/^[A-Za-z]+/.exec(s) || [''])[0], pw = prevLast.word;
        if (fw.length >= 2 && pw.length > fw.length + 1 && pw.toLowerCase().endsWith(fw.toLowerCase())) { s = s.slice(fw.length).trimStart(); cut = it.s.length - s.length; } // word-tail duplicate
        else if (prevLast.hyph && /^[a-z]/.test(s)) { out = out.replace(/-$/, ''); glue = true; }         // hyphenated word
      }
      if (!s) return;
      if (out && !glue && !out.endsWith(' ')) out += ' ';
      map.set(L.page + ':' + it.k, { start: out.length, cut, len: s.length });
      out += s;
    });
    const lastS = norm(L.items[L.items.length - 1].s).trimEnd();
    prevLast = { word: (/[A-Za-z]+-?$/.exec(lastS) || [''])[0].replace(/-$/, ''), hyph: /[A-Za-z]-$/.test(lastS) };
  }
  return { text: out.replace(/ {2,}/g, ' '), map };
}
const ABBR = /(?:\b(?:e\.g|i\.e|cf|vs|etc|al|Fig|Figs|Eq|Eqs|Ref|Refs|Sec|Secs|Ch|Chap|Dr|Prof|No|Vol|pp|approx|resp|Mr|Mrs|St)\.|\b[A-Z]\.)$/;
function sentences(text) {
  const out = []; let st = 0; const re = /[.?!]["')\]]?\s+(?=["'(\[]?[A-Z0-9\[])/g; let m;
  while ((m = re.exec(text))) { const end = m.index + 1; if (ABBR.test(text.slice(Math.max(0, end - 8), end))) continue; out.push([st, m.index + m[0].length]); st = m.index + m[0].length; }
  out.push([st, text.length]); return out;
}
/*/F2*/
async function context(sel, n = 2, cap = 400) {
  try {
    const { text, map } = await assemble(sel.page);
    const pos = (node, off) => {
      const span = (node.nodeType === 3 ? node.parentElement : node)?.closest('span'); const pgEl = span?.closest('.page');
      if (!span || !pgEl) return null; const pg = S.pages[+pgEl.dataset.i]; const k = pg.map?.get(span); if (k == null) return null;
      const m = map.get(pg.i + ':' + k); if (!m) return null;
      return m.start + Math.max(0, Math.min(m.len, (node.nodeType === 3 ? off : 0) - m.cut));
    };
    let a = pos(sel.range.startContainer, sel.range.startOffset), b = pos(sel.range.endContainer, sel.range.endOffset);
    if (a == null || b == null || b <= a) { const k = text.indexOf(sel.text.slice(0, 40)); if (k < 0) return { sel: sel.text, before: '', after: '' }; a = k; b = Math.min(text.length, k + sel.text.length); }
    const ss = sentences(text); const si = ss.findIndex(([s, e]) => a < e), ei = ss.findIndex(([s, e]) => b <= e);
    const sa = Math.max(0, si), ea = ei < 0 ? ss.length - 1 : ei;
    const bS = ss[Math.max(0, sa - n)][0], aE = ss[Math.min(ss.length - 1, ea + n)][1];
    let before = text.slice(bS, a), after = text.slice(b, aE);
    if (before.length > cap) before = '…' + before.slice(-cap).replace(/^\S*\s/, '');
    if (after.length > cap) after = after.slice(0, cap).replace(/\s\S*$/, '') + '…';
    return { sel: text.slice(a, b).trim() || sel.text, before: before.trimStart(), after: after.trimEnd() };
  } catch (e) { console.warn(e); return { sel: sel.text, before: '', after: '' }; }
}
// left/right edge (page px) of the column the rects sit in, or null on one-column pages / selections across both columns
function colBounds(pg, rs, pr) {
  if (!pg.col || !pg.divs) return null;
  const g = pg.col.g * pr.width, side = rs.every(q => (q.l + q.r) / 2 < g) ? 'L' : rs.every(q => (q.l + q.r) / 2 > g) ? 'R' : null;
  if (!side) return null;
  let l = Infinity, r = -Infinity;
  pg.divs.forEach((d, k) => { if (pg.col.cls[k] !== side) return; const q = d.getBoundingClientRect(); l = Math.min(l, q.left - pr.left); r = Math.max(r, q.right - pr.left); });
  return isFinite(l) ? [Math.max(0, l - 6), Math.min(pr.width, r + 6)] : null;
}
async function cropImage(sel) {
  const pg = S.pages[sel.page]; if (!pg?.cv) return null;
  const pr = pg.el.getBoundingClientRect(), dy = sc.scrollTop - sel.scroll;
  const rs = sel.rects.map(q => ({ l: q.l - pr.left, t: q.t - dy - pr.top, r: q.r - pr.left, b: q.b - dy - pr.top })).filter(q => q.b > 0 && q.t < pr.height);
  if (!rs.length) return null;
  let t = Math.min(...rs.map(q => q.t)), b = Math.max(...rs.map(q => q.b)), l, r;
  if (sel.box) { l = Math.min(...rs.map(q => q.l)); r = Math.max(...rs.map(q => q.r)); }
  else {
    l = pr.width * 0.15; r = pr.width * 0.92;   // whole lines, a bit of air
    const cb = colBounds(pg, rs, pr); if (cb) { l = cb[0]; r = cb[1]; }   // two columns: only the selected column, so the other one is not in the picture
    t -= (b - t) < 40 ? 16 : 8; b += (b - t) < 40 ? 16 : 8;
  }
  const k = pg.cv.width / pr.width; l = Math.max(0, l * k); r = Math.min(pg.cv.width, r * k); t = Math.max(0, t * k); b = Math.min(pg.cv.height, b * k);
  const w = Math.round(r - l), h = Math.round(b - t); if (w < 8 || h < 8) return null;
  const f = Math.min(1, 1600 / w); const c = document.createElement('canvas'); c.width = Math.round(w * f); c.height = Math.round(h * f);
  c.getContext('2d').drawImage(pg.cv, l, t, w, h, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.88));
}

/* ---------- prompt ---------- */
/* ---------- abbreviations: the paper's own definitions, so Claude never has to guess what "PIS" stands for ---------- */
// "polarization image sensors (PISs)" and "PIS (polarization image sensor)": the long form must spell the letters (Schwartz–Hearst)
function abbrMatch(ab, words) {
  const a = ab.replace(/s$/, '').toLowerCase().replace(/[^a-z0-9]/g, ''); if (a.length < 2) return '';
  const long = words.join(' '), lw = long.toLowerCase();
  let i = a.length - 1, j = lw.length - 1;
  for (; i >= 0; i--) {
    const c = a[i];
    while (j >= 0 && (lw[j] !== c || (i === 0 && j > 0 && /[a-z0-9]/.test(lw[j - 1])))) j--;
    if (j < 0) return '';
    j--;
  }
  const start = lw.lastIndexOf(' ', j) + 1, out = long.slice(start).trim();
  const nw = out.split(/\s+/).length;
  return nw >= 2 && nw <= a.length + 3 && !/[()]/.test(out) ? out : '';
}
const ABBR_KEY = /^[A-Z][A-Za-z0-9-]*[A-Z][A-Za-z0-9]*$/;   // at least two capitals: PIS, SLMs, CP-R, QPI
async function buildAbbr(doc) {
  S.abbr = new Map(); const n = Math.min(doc.numPages, 400);
  for (let i = 0; i < n; i++) {
    if (S.doc !== doc) return;
    let t; try { t = (await assemble(i, 0)).text; } catch { continue; }
    for (const m of t.matchAll(/([A-Za-z][A-Za-z0-9\- ]{3,120}?)\s*\(\s*([A-Z][A-Za-z0-9\-]{1,11})\s*\)/g)) {   // long form (ABBR)
      let ab = m[2]; if (!ABBR_KEY.test(ab)) continue;
      const key = ab.replace(/(?<=[A-Z0-9])s$/, ''); if (S.abbr.has(key)) continue;
      const words = m[1].trim().split(/\s+/).slice(-(key.length + 4));
      const long = abbrMatch(key, words); if (long) S.abbr.set(key, long);
    }
    for (const m of t.matchAll(/\b([A-Z][A-Za-z0-9\-]{1,11})\s*\(\s*([a-z][A-Za-z\- ]{3,100}?)\s*\)/g)) {   // ABBR (long form)
      const key = m[1].replace(/(?<=[A-Z0-9])s$/, ''); if (!ABBR_KEY.test(key) || S.abbr.has(key)) continue;
      const words = m[2].trim().split(/\s+/); const long = abbrMatch(key, words);
      if (long && long.split(/\s+/).length === words.length) S.abbr.set(key, long);
    }
    if (i % 8 === 7) await new Promise(r => setTimeout(r, 0));
  }
}
const abbrRe = k => new RegExp('(^|[^A-Za-z0-9])' + k.replace(/[-]/g, '\\-') + 's?(?![A-Za-z0-9])');
// the definitions of the abbreviations that appear in what is sent, and the rule that goes with them
function abbrLines(texts, cap = 24) {
  const t = texts.filter(Boolean).join('\n'), out = [];
  for (const [k, v] of S.abbr || []) { if (abbrRe(k).test(t)) out.push(`${k} = ${v}`); if (out.length >= cap) break; }
  const L = [];
  if (out.length) L.push('[この文献での略語の意味（本文中の定義から取り出したもの。これを正とする）]\n' + out.join('\n'));
  L.push('略語は、本文中の定義か上の一覧にある意味だけで扱うこと。どこにも定義がない略語は、推測で展開せず略語のまま書くこと。本文や一覧にないことを、事実のように付け足さないこと。');
  return L;
}
// a check on the answer: "PIS (pixelated image sensor)" is set right from the paper's own definition; an expansion the paper never gives is marked as a guess
function fixAbbr(text) {
  if (!text || !S.abbr) return text;
  return text.replace(/\b([A-Z][A-Za-z0-9\-]{1,11})(\s*)([(（])\s*([A-Za-z][A-Za-z\- ]{3,90}?)\s*([)）])/g, (m, ab, sp, o, long, c) => {
    const key = ab.replace(/(?<=[A-Z0-9])s$/, ''); if (!ABBR_KEY.test(key)) return m;
    const norm = x => x.toLowerCase().replace(/-/g, ' ').replace(/s\b/g, '').replace(/\s+/g, ' ').trim();
    const def = S.abbr.get(key);
    if (def) return norm(def) === norm(long) ? m : `${ab}${sp}${o}${def}${c}`;
    if (!abbrMatch(key, long.trim().split(/\s+/))) return m;   // not an expansion of these letters at all (e.g. a note in brackets)
    return `${ab}${sp}${o}${long}・本文に定義なし${c}`;
  });
}

function buildPrompt(ctx, mode, depth, where, hasImg) {
  const L = [];
  L.push('あなたは、英語の専門書を読む日本の学生を助ける翻訳者兼チューターです。分野は本文から判断してください。');
  L.push(`出典: ${S.title || S.name || '不明'}, ${where}`);
  L.push('本文は紙の写真から文字認識した文字なので、誤字・欠け・語の重複があり得ます（明らかな誤字は直して読んでよいが、語を別の語に置き換えたり、略語を推測で展開したりはしないこと）。' + (hasImg ? '添付画像は読者が選んだ部分とその行の写真です。文字は画像を正として読み直してください。画像の端に選んだ部分以外の文字が写っていても、それには触れないこと。' : ''));
  L.push('');
  if (mode === 'image') {
    L.push('読者は添付画像の範囲（図・数式・表など）を囲みました。');
  } else {
    if (ctx.before) L.push('[前の文脈]\n' + ctx.before);
    L.push('[選んだ部分]\n<<<' + ctx.sel + '>>>');
    if (ctx.after) L.push('[後の文脈]\n' + ctx.after);
  }
  L.push(...abbrLines(mode === 'image' ? [ctx.near || ''] : [ctx.before, ctx.sel, ctx.after]));
  L.push('');
  L.push('次の見出し行で区切って、日本語で書いてください。前置き・締めの言葉・Markdownの記号（** や #）は書かないこと。数式は $...$（独立した式は $$...$$）のLaTeXで書くこと。');
  if (mode === 'image') {
    L.push('@@原文\n画像の中の英文をそのまま書き起こす（数式はLaTeX）。図だけなら図の中の文字を書く。');
    L.push('@@訳\n書き起こした部分の自然な日本語訳。図だけなら「何を表す図か」を1〜2文で。');
  } else if (mode === 'word') {
    L.push('@@訳\n1行目に、この文脈での訳語だけ（読みが難しければ括弧で読みがな）。2行目に、この文での意味を1文で。');
  } else {
    L.push('@@訳\n選んだ部分だけの自然な日本語訳（文脈は訳さない）。専門用語は日本の光学で一般的な訳語を使う。');
    L.push('@@用語\n選んだ部分の重要な専門用語を最大3つ、1行に1つ「英語 => 日本語」の形で。なければこの見出しごと省く。');
  }
  const D = ['', '1〜2文（80字ほど）。この部分を理解するのに要る背景だけ。', '3〜5文（200字ほど）。背景と、前後の流れの中での意味。', '400字ほど。背景、直観的な説明、必要なら簡単な具体例。'];
  if (depth > 0) L.push('@@解説\n' + D[depth]);
  else L.push('（解説は書かない）');
  L.push('@@式\n選んだ部分に数式が含まれる場合だけ。$$...$$ で式を1つ、次の行に読み方と記号の意味を1〜2文。なければこの見出しごと省く。');
  return L.join('\n');
}
function parse(text) {
  const out = { '原文': '', '訳': '', '用語': '', '解説': '', '式': '' }; let cur = '訳';
  for (const line of text.split('\n')) {
    const m = /^\s*@@\s*(原文|訳|用語|解説|式)\s*$/.exec(line);
    if (m) { cur = m[1]; continue; }
    if (/^\s*@@/.test(line)) continue;
    out[cur] += (out[cur] ? '\n' : '') + line;
  }
  for (const k in out) out[k] = out[k].replace(/\*\*/g, '').trim();
  return out;
}
function rich(node, str, display) {
  node.textContent = '';
  const parts = str.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/);
  for (const p of parts) {
    if (!p) continue;
    const dm = /^\$\$([\s\S]+)\$\$$/.exec(p), im = !dm && /^\$([^$\n]+)\$$/.exec(p);
    if ((dm || im) && window.katex) { const sp = el('span'); try { katex.render((dm || im)[1], sp, { throwOnError: false, displayMode: !!dm || !!display, trust: false }); node.append(sp); continue; } catch {} }
    node.append(document.createTextNode(p));
  }
}

/* ---------- popover ---------- */
const narrow = () => innerWidth < 900;
async function translateSel(opt = {}) {
  const sel = opt.sel || S.sel; if (!sel) return;
  hideChip();
  await Promise.race([capReady, new Promise(r => setTimeout(r, 3000))]);
  // a new unpinned answer replaces the old unpinned one
  S.pops.filter(p => !p.pinned).forEach(p => closePop(p, true));
  const mode = sel.box ? 'image' : (sel.text.split(/\s+/).length <= 3 && !/[.?!]$/.test(sel.text) && sel.text.length <= 48 ? 'word' : 'text');
  const pop = { sel, mode, model: opt.model || P.model, depth: opt.depth ?? P.depth, where: where(sel.page), pinned: false };
  makePop(pop); S.pops.push(pop); placePop(pop);
  if (coarse() && !sel.box) getSelection().removeAllRanges(); // the phone's own copy menu would sit on top otherwise
  sheetPlace(pop); followStart(pop);
  if (!samp) { showError(pop, 'none'); return; }
  if (sel.text.length > 3000) { showError(pop, 'long'); return; }
  const [ctx, img] = await Promise.all([mode === 'image' ? { sel: '', before: '', after: '' } : context(sel), imgOK && !opt.noImage ? cropImage(sel) : null]);
  pop.ctx = ctx;
  if (mode === 'image' && !img) { showError(pop, 'noimg'); return; }
  pop.src = mode === 'word' ? ctx.sel : '';
  const prompt = buildPrompt(ctx, mode, pop.depth, pop.where, !!img);
  const M = MODELS[pop.model];
  pop.ctl = new AbortController(); setStatus(pop, 'wait');
  if (S.firstCall && IN_CLAUDE) { pop.q.note.textContent = '初回だけ、Claude を使ってよいか確認する画面が出ます。送るのは選んだ文と前後2文、選んだ部分の画像だけです。'; pop.q.note.hidden = false; }
  const t0 = performance.now();
  try {
    const res = await samp(prompt, { model: M.model, modelTier: M.modelTier, effort: M.effort, signal: pop.ctl.signal, images: img ? [img] : undefined, cache: opt.fresh ? false : undefined,
      onText: ({ text }) => { if (!pop.t1) { pop.t1 = performance.now() - t0; pop.q.note.hidden = true; setStatus(pop, 'stream'); } fill(pop, text); } });
    S.firstCall = false; store.set('asked', true);
    fill(pop, res.text, true); pop.done = true;
    const used = res.modelApplied ? M.name : (res.modelTierApplied === 'quick' ? '高速モデル' : res.modelTierApplied === 'complex' ? '上位モデル' : '標準モデル');
    pop.usedName = used; setStatus(pop, 'done'); pop.img = img;
    if (!pop.deep) pop.q.dz.hidden = false;
    pop.q.qa.hidden = false; if (!pop.pinned && !narrow()) placePop(pop, true); follow(pop); // re-anchor: an answer above the words must grow upward, not over them
    if (res.truncated) { pop.q.note.textContent = '長すぎて途中で切れました。範囲を短くすると全部出ます。'; pop.q.note.hidden = false; }
  } catch (e) {
    if (e?.code === 'cancelled') { if (e.text) fill(pop, e.text, true); setStatus(pop, 'stopped'); return; }
    if (e?.text && e.code !== 'refused') fill(pop, e.text, true);
    showError(pop, e?.code || 'upstream_error', e);
  }
}
/* ---------- deep dive: what the passage means and why it is said here ---------- */
// wider view for the deep dive: the outline, the opening (abstract) and about two pages either side of the passage
async function outlineText() {
  if (S.outlineTxt != null) return S.outlineTxt;
  const L = [];
  try { const walk = (items, d) => { for (const o of items || []) { if (L.length >= 60) return; L.push('  '.repeat(d) + String(o.title || '').replace(/\s+/g, ' ').trim()); if (d < 1) walk(o.items, d + 1); } }; walk(await S.doc.getOutline(), 0); } catch {}
  return (S.outlineTxt = L.filter(x => x.trim()).join('\n'));
}
// paper or book: a paper is read against its question and results, a textbook against how its chapter builds up
async function docKind() {
  if (S.kind) return S.kind;
  const n = S.doc?.numPages || 0, nm = S.name || '';
  let k = '';
  if (S.key?.startsWith('doi:') || /arxiv|\b10\.\d{4,9}\//i.test(nm)) k = 'paper';
  else if (n > 120 || /goodman/i.test(nm + ' ' + (S.title || '')) || bookOf(nm) !== nm.replace(/\.pdf$/i, '') || S.chapters.filter(c => /^第\d+章$/.test(c.name)).length >= 3) k = 'book';
  else { try { const t = (await assemble(0, 0)).text.slice(0, 6000); k = /\babstract\b|\bdoi\b|\barxiv\b|\bkeywords\b/i.test(t) ? 'paper' : /\bchapter\b|\bcontents\b|\bpreface\b/i.test(t) ? 'book' : ''; } catch {} }
  return (S.kind = k || (n <= 60 ? 'paper' : 'book'));
}
async function wideContext(sel) {
  const W = { outline: '', head: '', near: '', kind: await docKind(), headLabel: '' };
  try {
    W.outline = (await outlineText()).slice(0, 2000);
    const p = sel.page, CAP = 14000;
    let t = (await assemble(p, 2)).text;
    if (t.length > CAP) { const k = Math.max(0, t.indexOf((sel.text || '').slice(0, 40))); const a = Math.max(0, Math.min(t.length - CAP, k - CAP / 2)); t = (a > 0 ? '…' : '') + t.slice(a, a + CAP) + (a + CAP < t.length ? '…' : ''); }
    W.near = t.trim();
    if (W.kind === 'book') {   // a book's page 1 is front matter: the start of this chapter says more
      let c0 = 0; for (const c of S.chapters) if (c.idx <= p) c0 = c.idx;
      if (p - 2 > c0) { W.head = (await assemble(c0, 0)).text.slice(0, 2500).trim(); W.headLabel = 'この章の冒頭'; }
    } else if (p - 2 > 0) { W.head = (await assemble(0, 0)).text.slice(0, 2500).trim(); W.headLabel = '論文の冒頭（題名・要旨）'; }
  } catch (e) { console.warn(e); }
  return W;
}
const DZ = ['言いたいこと', 'なぜここで', 'イメージ', 'つまずきやすい点'];
function deepPrompt(pop, ctx, W = {}) {
  const L = [];
  L.push('あなたは、英語の専門書を読む日本の学生を助けるチューターです。分野は本文から判断してください。');
  const book = W.kind === 'book';
  L.push(`出典: ${S.title || S.name || '不明'}（${book ? '書籍・教科書' : '論文'}）, ${pop.where}`);
  L.push('本文は紙の写真から文字認識した文字なので、誤字・欠け・語の重複があり得ます（明らかな誤字は直して読んでよいが、語を別の語に置き換えたり、略語を推測で展開したりはしないこと）。' + (pop.img ? '添付画像は読者が選んだ部分の写真です。' : ''));
  L.push('読者は下の部分の訳は読めましたが、「結局何が言いたいのか」「なぜ著者はここでこう言うのか」が腑に落ちていません。訳し直さず、意味と意図を説明してください。');
  L.push('');
  if (W.outline) L.push('[文献全体の目次]\n' + W.outline);
  if (W.head) L.push(`[${W.headLabel || '文献の冒頭'}]\n` + W.head);
  if (W.near) L.push('[選んだ部分の前後数ページ（流れをつかむ参考。選んだ部分もこの中にあります）]\n' + W.near);
  if (W.outline || W.head || W.near) L.push('');
  if (pop.mode === 'image') L.push('[選んだ部分]\n添付画像の範囲（図・数式・表など）');
  else { if (ctx.before) L.push('[前の文脈]\n' + ctx.before); L.push('[選んだ部分]\n<<<' + ctx.sel + '>>>'); if (ctx.after) L.push('[後の文脈]\n' + ctx.after); }
  const o = pop.out || {}; if (o['訳']) L.push('[読者が読んだ訳]\n' + o['訳']);
  L.push(...abbrLines([ctx.before, ctx.sel, ctx.after, W.near, W.head]));
  L.push('');
  L.push('次の見出し行で区切って、日本語で書いてください。前置き・締めの言葉・Markdownの記号（** や #）は書かないこと。数式は $...$（独立した式は $$...$$）のLaTeXで書くこと。');
  L.push('@@言いたいこと\n主張の核を、専門用語をなるべく使わずに1〜2文で。');
  if (book) {
    L.push('@@なぜここで\nこの章の組み立ての中での位置を2〜4文で。前の節までに何を準備していて、この部分がこの後のどの結果・式・応用につながるのか。前提として要る既習事項があれば名前を挙げる。');
    L.push('@@イメージ\n物理的・直観的にどういうことか。教科書の読者向けに、簡単な例や式の各項の読み方で。2〜4文。');
    L.push('@@つまずきやすい点\n初学者が誤解しやすい点、式変形で黙って使われている近似や仮定を1〜2個、各1文。特になければこの見出しごと省く。');
  } else {
    L.push('@@なぜここで\nこの論文の問い・提案・結果の中で、この部分が担う役割を2〜4文で（主張の根拠、手法の前提や設計の理由、先行研究との違い、結果の解釈など、当てはまるもの）。');
    L.push('@@イメージ\n物理的・直観的にどういうことか。必要なら簡単な例や式の読み方。2〜4文。');
    L.push('@@つまずきやすい点\n誤解しやすい点や、分野では既知として書かれていない前提を1〜2個、各1文。特になければこの見出しごと省く。');
  }
  return L.join('\n');
}
function fillDeep(pop, text) {
  const out = {}; let cur = DZ[0];
  for (const line of fixAbbr(text).split('\n')) {
    const m = /^\s*@@\s*(.+?)\s*$/.exec(line);
    if (m) { cur = DZ.find(k => m[1].includes(k)) || m[1]; continue; }
    out[cur] = (out[cur] ? out[cur] + '\n' : '') + line;
  }
  const box = pop.q.dzt; box.textContent = ''; const plain = [];
  for (const k of Object.keys(out)) {
    const v = out[k].replace(/\*\*/g, '').trim(); if (!v) continue;
    box.append(el('div', 'dzh', k)); const p = el('p', 'dzp'); rich(p, v); box.append(p); plain.push(`【${k}】\n${v}`);
  }
  pop.deepText = plain.join('\n\n');
  if (!pop.pinned && !narrow()) placePop(pop, true); follow(pop);
}
async function deepDive(pop) {
  if (!samp || pop.deepBusy) return;
  pop.deep = pop.deepBusy = true; pop.q.dz.hidden = true; pop.q.dzw.hidden = false;
  pop.q.dzt.innerHTML = '<div class="sk" style="width:90%"></div><div class="sk" style="width:76%"></div>';
  if (narrow()) { pop.el.classList.add('tall'); pop.el.style.maxHeight = ''; } followStart(pop);
  const ctx = pop.mode === 'image' ? {} : await context(pop.sel, 6, 1400);
  const W = await wideContext(pop.sel);
  const M = MODELS[pop.model];
  pop.ctl = new AbortController(); pop.dzOn = false; setStatus(pop, 'wait');
  try {
    const res = await samp(deepPrompt(pop, ctx, W), { model: M.model, modelTier: M.modelTier, effort: M.effort, signal: pop.ctl.signal, images: pop.img ? [pop.img] : undefined,
      onText: ({ text }) => { if (!pop.dzOn) { pop.dzOn = true; setStatus(pop, 'stream'); } fillDeep(pop, text); } });
    fillDeep(pop, res.text); setStatus(pop, 'done');
  } catch (e) {
    if (e?.text) fillDeep(pop, e.text);
    setStatus(pop, e?.code === 'cancelled' ? 'stopped' : 'done');
    if (e?.code !== 'cancelled') { const n = pop.q.note; n.textContent = '深掘りを受け取れませんでした。もう一度押すと作り直します。'; n.hidden = false; pop.deep = false; pop.q.dz.hidden = false; if (!e?.text) pop.q.dzw.hidden = true; }
  } finally { pop.deepBusy = false; }
}
/* ---------- free questions about the passage, answered in the popup ---------- */
function askPrompt(pop, ctx, q) {
  const L = [];
  L.push('あなたは、英語の専門書を読む日本の学生を助けるチューターです。分野は本文から判断してください。');
  L.push(`出典: ${S.title || S.name || '不明'}, ${pop.where}`);
  L.push('本文は紙の写真から文字認識した文字なので、誤字・欠け・語の重複があり得ます（明らかな誤字は直して読んでよいが、語を別の語に置き換えたり、略語を推測で展開したりはしないこと）。' + (pop.img ? '添付画像は読者が選んだ部分の写真です。' : ''));
  L.push('');
  if (pop.mode === 'image') L.push('[選んだ部分]\n添付画像の範囲（図・数式・表など）');
  else { if (ctx.before) L.push('[前の文脈]\n' + ctx.before); L.push('[選んだ部分]\n<<<' + ctx.sel + '>>>'); if (ctx.after) L.push('[後の文脈]\n' + ctx.after); }
  const o = pop.out || {}; if (o['訳']) L.push('[読者が読んだ訳]\n' + o['訳']);
  if (pop.deepText) L.push('[読者が読んだ深掘り]\n' + pop.deepText);
  const prev = pop.qa.filter(x => x.a && x.q !== q).slice(-4);
  if (prev.length) L.push('[これまでの質問と答え]\n' + prev.map(x => `Q. ${x.q}\nA. ${x.a}`).join('\n\n'));
  L.push(...abbrLines([ctx.before, ctx.sel, ctx.after, q]));
  L.push('');
  L.push('[読者の質問]\n' + q);
  L.push('');
  L.push('この質問に日本語で答えてください。結論を最初に1〜2文で言い、そのあと理由や計算を必要なだけ順に。式変形や数値の計算は途中を省かず、1行に1ステップで。前置き・締めの言葉・Markdownの記号（** や # や表）は書かないこと。箇条書きは「・」か「1.」で。数式はすべて $...$（独立した式は行を分けて $$...$$）のLaTeXで書くこと。本文の内容から言えないことは推測だと断ること。');
  return L.join('\n');
}
async function askQ(pop, q) {
  if (!samp || pop.qBusy) return;
  pop.qBusy = true; const item = { q, a: '' }; pop.qa.push(item); const keep = memoAsk(pop, q);
  const box = el('div', 'qai'); box.append(el('hr'), el('div', 'qq', q)); const ans = el('div', 'qan'); ans.innerHTML = '<div class="sk" style="width:90%"></div><div class="sk" style="width:70%"></div>'; box.append(ans);
  pop.q.qaw.append(box); pop.q.qi.disabled = true;
  if (narrow()) { pop.el.classList.add('tall'); pop.el.style.maxHeight = ''; } followStart(pop);
  // scroll once so the question sits at the top of the popup; while the answer streams, never move the reader's scroll position
  const grow = () => { if (!pop.pinned && !narrow()) placePop(pop, true); follow(pop); };
  grow();
  const bd = pop.q.bd; bd.scrollTop += box.getBoundingClientRect().top - bd.getBoundingClientRect().top - 4;
  const ctx = pop.mode === 'image' ? {} : await context(pop.sel, 6, 1400);
  const M = MODELS[pop.model];
  pop.ctl = new AbortController(); let on = false; setStatus(pop, 'wait');
  const show = t => { item.a = fixAbbr(t).replace(/\*\*/g, '').trim(); ans.textContent = ''; for (const para of item.a.split(/\n{2,}/)) { const p = el('p', 'qap'); rich(p, para); ans.append(p); } grow(); };
  try {
    const res = await samp(askPrompt(pop, ctx, q), { model: M.model, modelTier: M.modelTier, effort: M.effort, signal: pop.ctl.signal, images: pop.img ? [pop.img] : undefined,
      onText: ({ text }) => { if (!on) { on = true; setStatus(pop, 'stream'); } show(text); } });
    show(res.text); setStatus(pop, 'done');
  } catch (e) {
    if (e?.text) show(e.text);
    setStatus(pop, e?.code === 'cancelled' ? 'stopped' : 'done');
    if (e?.code !== 'cancelled' && !e?.text) { ans.textContent = '答えを受け取れませんでした。もう一度送ってください。'; ans.classList.add('qerr'); pop.q.qi.value = q; item.a = ''; }
  } finally { memoAnswer(pop, keep, item.a); pop.qBusy = false; pop.q.qi.disabled = false; if (!narrow()) pop.q.qi.focus({ preventScroll: true }); }
}
/* ---------- citations: [12] markers -> the reference entry, then the reader's own library, the DOI or a web search ---------- */
const CITE_G = /\[\s*\d{1,3}(?:\s*[,–—-]\s*\d{1,3})*\s*\]/g;
const normT = t => (t || '').toLowerCase().normalize('NFKC').replace(/[^a-z0-9]+/g, ' ').trim();
const doiIn = t => { const m = /\b(10\.\d{4,9}\/[^\s"<>]+)/i.exec(t || ''); return m ? m[1].replace(/[.,;)\]]+$/, '') : ''; };
// accents that PDFs set as separate glyphs: "T. ˇ Cižmár" -> "Čižmár", "Çapo ˇ glu" -> "Çapoǧlu", "12.̇ I." -> "12. İ."
const SPACING_ACC = { 'ˇ': '\u030C', '´': '\u0301', '`': '\u0300', '¨': '\u0308', '˜': '\u0303', 'ˆ': '\u0302', '˘': '\u0306', '˙': '\u0307', '¸': '\u0327', '˚': '\u030A', '˝': '\u030B' };
const fixAcc = t => (t || '')
  .replace(/([^\p{L}\s])(\p{M}+)\s*(\p{L})/gu, '$1 $3$2')                                   // a combining mark stuck on a digit or dot belongs to the next letter
  .replace(/(\p{Ll}?)(\s?)([ˇ´`¨˜ˆ˘˙¸˚˝])\s?(\p{L})/gu, (m, p, sp, a, c) => p + (p ? '' : sp) + c + SPACING_ACC[a])   // inside a word the gaps go too
  .normalize('NFC');
async function buildRefs(doc) {
  S.refs = new Map(); const n = doc.numPages; if (n > 150 || /goodman/i.test(S.name)) return;
  const lines = [];
  const lp = [];
  for (let i = Math.max(0, n - 15); i < n; i++) { const tc = await getTC(i); if (S.doc !== doc) return; for (const L of pageLines(i, tc, true)) { lines.push(fixAcc(L.items.map(x => x.s).join(' ')).replace(/\s+/g, ' ').trim()); lp.push(i); } }
  let h = -1; lines.forEach((t, k) => { if (/^(\d+\.?\s*)?(references|bibliography|literature cited|works cited|参考文献)\s*:?$/i.test(t)) h = k; });
  S.refFrom = h >= 0 ? lp[h] : n;
  const refs = new Map(); let cur = null, next = 1;
  for (const t of lines.slice(h + 1)) {
    const m = /^\[(\d{1,3})\]\s*(.*)$/.exec(t) || (h >= 0 ? /^(\d{1,3})\.\s+(.*)$/.exec(t) : null);
    if (m && (+m[1] === next || (refs.size === 0 && +m[1] <= 3) || (refs.size >= 3 && +m[1] > next && +m[1] <= next + 2))) { // (a skip of one or two lost entries does not stop the rest)
      cur = { n: +m[1], text: m[2] }; refs.set(cur.n, cur); next = cur.n + 1; continue; }
    if (cur && t) cur.text = /[A-Za-z]-$/.test(cur.text) && /^[a-z]/.test(t) ? cur.text.slice(0, -1) + t : cur.text + ' ' + t;
  }
  // no numbered list: an author-year list (Smith, J., and Doe, K. (2020) ...), one entry per surname-led line once the previous entry has its year
  S.ay = new Map();
  if (refs.size < 3 && h >= 0) {
    refs.clear(); let k = 0; cur = null;
    const YEAR = /\b((?:19|20)\d{2})([a-z]?)\b/;
    for (const t of lines.slice(h + 1)) {
      const m = /^([A-Z][\p{L}'’-]+(?: [A-Z][\p{L}'’-]+)?),\s+(?:[A-Z]\.|[A-Z][\p{Ll}]+)/u.exec(t);
      if (m && (!cur || (YEAR.test(cur.text) && /[.)\d]$/.test(cur.text)))) { cur = { n: ++k, text: t, who: m[1] }; refs.set(k, cur); continue; }
      if (cur && t) cur.text = /[A-Za-z]-$/.test(cur.text) && /^[a-z]/.test(t) ? cur.text.slice(0, -1) + t : cur.text + ' ' + t;
    }
    const seen = new Map();
    for (const r of refs.values()) {
      const y = YEAR.exec(r.text); if (!y) continue;
      const base = normT(r.who.split(' ').pop()) + '|' + y[1];
      let suf = y[2]; if (!suf) { const c = seen.get(base) || 0; seen.set(base, c + 1); suf = c ? 'abcdefgh'[c] : ''; }   // Smith 2020, Smith 2020 -> 2020, 2020b (and 2020a below)
      S.ay.set(base + suf, r.n); if (suf === 'b' && S.ay.has(base) && !S.ay.has(base + 'a')) S.ay.set(base + 'a', S.ay.get(base));
    }
    if (S.ay.size < 3) { refs.clear(); S.ay = new Map(); }
  }
  for (const r of refs.values()) { r.text = r.text.slice(0, 600); r.doi = doiIn(r.text); r.arxiv = (/arxiv[:\s]*(\d{4}\.\d{4,5})/i.exec(r.text) || [])[1] || ''; }
  if (S.doc !== doc) return;
  S.refs = refs.size >= 3 ? refs : new Map();
  // numbered list but no [n] in the text: the citations are superscript numbers
  S.supCite = false;
  if (S.refs.size && !S.ay.size) {
    let br = 0; for (let i = 0; i < Math.min(n, S.refFrom); i++) { const tc = await getTC(i); if (S.doc !== doc) return; br += (tc.items.map(x => x.str).join(' ').match(CITE_G) || []).length; if (br >= 3) break; }
    S.supCite = br < 3;
  }
  S.pages.forEach(markCites);
  if (S.refs.size) sigFill().catch(e => console.warn(e));
}
// a small hit box over each citation only (the text spans are whole phrases); redrawn with the text layer
const SUP = /^\s*\d{1,3}(?:\s*[,–—-]\s*\d{1,3})*\s*$/;
const AYC = /([A-Z][\p{L}'’-]+)(?:\s+et\s+al\.?|\s+(?:and|&)\s+[A-Z][\p{L}'’-]+)?,?\s+\(?((?:19|20)\d{2}[a-z]?)\b/gu;
function markCites(pg) {
  if (!pg?.divs || !S.refs?.size) return;
  pg.el.querySelectorAll('.cm').forEach(x => x.remove());
  const pr = pg.el.getBoundingClientRect(), sx = pg.el.offsetWidth / pr.width, sy = pg.el.offsetHeight / pr.height;
  const box = (tn, i, j, c, k) => {
    const r = document.createRange(); r.setStart(tn, i); r.setEnd(tn, j);
    const q = r.getBoundingClientRect(); if (q.width < 1) return;
    const b = el('div', 'cm'); b.dataset.c = c; b.dataset.p = pg.i; b.dataset.k = k;
    Object.assign(b.style, { left: (q.left - pr.left) * sx - 1 + 'px', top: (q.top - pr.top) * sy - 1 + 'px', width: q.width * sx + 2 + 'px', height: q.height * sy + 2 + 'px' });
    pg.el.append(b);
  };
  const inRefs = pg.i >= (S.refFrom ?? 1e9);
  let hs = null;
  if (S.supCite) { hs = pg.divs.map(d => d.getBoundingClientRect().height).filter(x => x > 0).sort((a, b) => a - b); hs = hs[hs.length >> 1] || 0; }
  pg.divs.forEach((d, k) => {
    const tn = d.firstChild; if (!tn || tn.nodeType !== 3) return;
    const t = tn.textContent;
    if (inRefs && /^\s*\[?\d{1,3}[\].]/.test(t)) return;   // the entries of the reference list themselves
    if (S.ay?.size) {   // (Smith et al., 2020), Smith and Doe (2019)
      if (inRefs) return;
      const re = new RegExp(AYC.source, 'gu'); let m;
      while ((m = re.exec(t))) { const key = normT(m[1]) + '|' + m[2]; if (S.ay.has(key)) box(tn, m.index, m.index + m[0].length, '[' + S.ay.get(key) + ']', k); }
      return;
    }
    if (S.supCite) {   // a small raised number right after a word
      const q = d.getBoundingClientRect(), prev = pg.divs[k - 1]?.getBoundingClientRect();
      if (SUP.test(t) && hs && q.height < hs * 0.85 && prev && prev.height >= hs * 0.85 && q.bottom < prev.bottom - prev.height * 0.15 && Math.abs(q.left - prev.right) < prev.height && citeNums('[' + t + ']').some(n => S.refs.has(n)))
        box(tn, 0, t.length, '[' + t.trim() + ']', k);
      return;
    }
    const re = new RegExp(CITE_G.source, 'g'); let m;   // own regex: citeNums() below resets CITE_G
    while ((m = re.exec(t))) if (citeNums(m[0]).some(n => S.refs.has(n))) box(tn, m.index, m.index + m[0].length, m[0], k);
  });  if (cite.el) placeCite();   // an open card finds its redrawn marker
}
function citeNums(t) {
  const out = []; for (const m of t.match(CITE_G) || []) for (const part of m.slice(1, -1).split(',')) {
    const [a, b] = part.split(/[–—-]/).map(x => +x.trim()); if (!a) continue;
    if (b && b > a && b - a < 10) for (let k = a; k <= b; k++) out.push(k); else out.push(a);
  }
  return [...new Set(out)].slice(0, 6);
}
// the reader's shelf: the list (title, DOI, page reached) is shared across devices through db like the memo, with no fixed limit;
// the PDF itself stays on each device as long as the browser has room, and a paper whose PDF is not here asks for the file once.
// One paper = one entry, recognised by its DOI, else by the PDF's own fingerprint (same file = same value, whatever its name), else by file name.
let shelf = store.get('shelf', null), shelfMode = 'local', shelfDirty = false, shelfSaving = null, pendPick = null, pickFor = null;
const keyOf = x => x.key || 'name:' + x.name;   // entries from before keys were used
const namesOf = x => x.names || (x.name ? [x.name] : []);
const live = () => (shelf || []).filter(x => !x.del);
function mergeShelf(a, b) { const m = new Map(); for (const x of [...a, ...b]) { if (!x || !(x.key || x.name)) continue; const k = keyOf(x); if (!m.has(k) || (x.ts || 0) > (m.get(k).ts || 0)) m.set(k, x); } return [...m.values()].sort((p, q) => (q.ts || 0) - (p.ts || 0)).slice(0, 3000); }
// the entry this PDF belongs to: same DOI, or same fingerprint, or same name when neither side says otherwise
function shelfMatch({ doi, fp, name }) {
  const L = live();
  return (doi && L.find(x => x.doi && x.doi === doi)) || (fp && L.find(x => x.fp && x.fp === fp)) ||
    L.find(x => namesOf(x).includes(name) && !(doi && x.doi && x.doi !== doi) && !(fp && x.fp && x.fp !== fp)) || null;
}
async function shelfLoad() {
  if (!shelf) { const old = (await idb.get('lib')) || []; shelf = old; store.set('shelf', shelf); idb.put('libhave', old.map(x => x.name)); }  // the 12/21 device-only shelf moves over
  if (dbx && uid) {
    try {
      const snap = await Promise.race([dbx.doc(`data/users/${uid}/shelf`).get(), new Promise((_, r) => setTimeout(() => r({ code: 'timeout' }), 10000))]);
      shelfMode = 'db';
      const items = snap.exists ? snap.data().items : null;
      if (Array.isArray(items)) shelf = mergeShelf(items, shelf);
      store.set('shelf', shelf); if (!Array.isArray(items) || JSON.stringify(items) !== JSON.stringify(shelf)) { shelfDirty = true; flushShelf(); }
    } catch { shelfMode = 'local'; }
  }
  setTimeout(() => memoLink()); renderShelf();
}
// several tabs can be open at once: take in what the others wrote before changing the list, so that no tab undoes another's change
function shelfSync() { const L = store.get('shelf', null); if (L) shelf = mergeShelf(shelf || [], L); }
addEventListener('storage', e => { if (e.key === 'fl.shelf') { shelfSync(); renderShelf(); } });
function shelfSave() { store.set('shelf', shelf); shelfDirty = true; clearTimeout(shelfSave.t); shelfSave.t = setTimeout(flushShelf, 1500); renderShelf(); }
async function flushShelf() {
  if (shelfMode !== 'db' || shelfSaving || !shelfDirty) return;
  shelfDirty = false;
  shelfSaving = dbx.doc(`data/users/${uid}/shelf`).set({ items: shelf.map(x => ({ ...x })) }).catch(e => { shelfDirty = true; console.warn(e); });
  await shelfSaving; shelfSaving = null;
  if (shelfDirty) shelfSave();
}
const tomb = k => ({ key: k, del: true, ts: Date.now() });
// put an entry in front; when its key changes (a DOI or fingerprint found later), the old key is buried so other devices drop it too
function shelfPut(old, patch) {
  shelfSync(); if (!shelf) shelf = [];
  const x = { ...(old || {}), ...patch, ts: Date.now() }; delete x.del;
  x.key = x.doi ? 'doi:' + x.doi : x.fp ? 'fp:' + x.fp : 'name:' + x.name;
  shelf = shelf.filter(y => keyOf(y) !== x.key && (!old || keyOf(y) !== keyOf(old)));
  if (old && keyOf(old) !== x.key) shelf.push(tomb(keyOf(old)));
  shelf.unshift(x); shelfSave(); return x;
}
// PDFs kept on this device; when the browser is nearly full, the least recently read ones go first (their entries stay on the shelf)
async function keepBody(file, key) {
  await idb.put('libb:' + key, file);
  const have = new Set((await idb.get('libhave')) || []); have.add(key);
  try {
    navigator.storage?.persist?.().catch(() => {});
    const est = await navigator.storage?.estimate?.();
    if (est?.quota && est.usage > est.quota * 0.8) {
      const order = live().map(keyOf).filter(k => have.has(k) && k !== key).reverse();   // oldest first
      for (const k of order.slice(0, Math.max(1, Math.ceil(order.length / 5)))) { await idb.put('libb:' + k, null); have.delete(k); }
    }
  } catch {}
  await idb.put('libhave', [...have]);
}
async function bodyOf(x) {
  const have = new Set((await idb.get('libhave')) || []);
  const wrap = (f, n) => f instanceof File ? f : new File([f], n);
  if (have.has(keyOf(x))) { const f = await idb.get('libb:' + keyOf(x)); if (f) return wrap(f, f.name || x.name); }
  for (const n of namesOf(x)) { if (!have.has(n)) continue; const f = await idb.get('libf:' + n); if (f) return wrap(f, n); }   // stored by name before 12/21 afternoon
  const it = x.fold || foldFor(x); return it ? foldFile(it) : null;   // or in the reader's own folder
}
const hereOf = (x, have) => have.has(keyOf(x)) ? (x.name || '') : namesOf(x).find(n => have.has(n)) || (x.fold ? (x.fold.h || foldOpen.has(x.fold.p) ? x.name : '') : foldFor(x)?.name || '');
async function libAdd(file, doc) {
  let info = {}; try { info = (await doc.getMetadata())?.info || {}; } catch {}
  let doi = doiIn([info.doi, info.Subject, info.Keywords, info.Title].join(' '));
  if (!doi) { try { const tc = await getTC(0); doi = doiIn(tc.items.map(x => x.str).join(' ')); } catch {} }
  doi = (doi || '').toLowerCase();
  const fp = (doc.fingerprints?.[0] || '').toLowerCase();
  let title = (info.Title || '').trim();
  if (title.length < 6 || /^(untitled|microsoft word|arxiv:|document\d*$)|\.(docx?|tex|dvi|pdf)$/i.test(title)) title = await bigTitle().catch(() => '') || '';
  let old = shelfMatch({ doi, fp, name: file.name });
  if (pickFor) { const want = live().find(x => keyOf(x) === pickFor); pickFor = null; if (want && (!old || keyOf(old) === keyOf(want) || !(old.doi || old.fp))) old = want; }  // the file chosen for a shelf entry joins it
  const pos = !old || S.openPage > 0 ? { page: S.cur, label: label(S.cur) } : {};
  const x = shelfPut(old, { name: file.name, names: [...new Set([file.name, ...(old ? namesOf(old) : [])])].slice(0, 8), title: title || old?.title || '', doi: doi || old?.doi || '', fp: fp || old?.fp || '', size: file.size, pages: doc.numPages, ...pos });
  if (S.doc === doc) { S.key = x.key; memoLink(); if (tab === 'card') renderMemo(); else memoDraw(); if (old?.page > 0 && !S.moved && S.openPage === 0) toast(`前回は p.${old.label || old.page + 1} まで読みました`, '続きへ', () => S.pages[old.page]?.el.scrollIntoView({ block: 'start' }), 12000); }
  keepBody(file, x.key);
  sigOf(doc).then(g => sigPut(x.key, g)).catch(e => console.warn(e));
}
// the largest-type line on page 1 is usually the paper's title
async function bigTitle() {
  const tc = await getTC(0); const it = tc.items.filter(x => x.str.trim() && Math.abs(x.transform[1]) < Math.abs(x.transform[0]));   // not the sideways arXiv stamp
  const h = x => Math.hypot(x.transform[2], x.transform[3]); const mx = Math.max(...it.map(h));
  const t = it.filter(x => h(x) > mx - 0.5).map(x => x.str).join(' ').replace(/\s+/g, ' ').trim();
  return t.length >= 8 && t.length <= 220 ? t : '';
}
// remember where each paper was left, so the shelf reopens it there (on every device)
// a paper just opened at the top does not overwrite the page reached elsewhere until the reader actually moves on
function libPos(page) { if (!S.moved) { if (page === S.openPage) return; S.moved = true; } const x = S.key && live().find(y => keyOf(y) === S.key); if (!x || x.page === page) return; shelfPut(x, { page, label: label(page) }); }
/* ---------- shelf panel ---------- */
// how far into the PDF the reader last was (a position, not a claim that everything before it was read); null when the page count is unknown
function placeOf(x) { const n = x.pages || 0; if (n < 2) return null; const p = pageOf(x) + 1; return { f: p / n, t: `${p} / ${n}ページ` + (p < n ? ` ・ あと${n - p}ページ` : ' ・ 最後のページ') }; }
async function renderShelf() {
  const L = live();
  $('#shelfN').textContent = L.length ? L.length + '本' : '';
  $('#shelf2w').hidden = !L.length;
  const box = $('#shelf .sl'); if (!$('#shelf').classList.contains('on')) return;
  const have = new Set((await idb.get('libhave')) || []);
  box.textContent = '';
  foldNote();
  const fresh = foldNew().sort((p, q) => q.fold.mt - p.fold.mt);
  if (!L.length) box.append(el('div', 'none', 'まだありません。PDFを開くと、ここに並びます。'));
  const fmt = ts => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()}`; };
  for (const x of L) {
    const names = namesOf(x), here = hereOf(x, have), at = placeOf(x);
    const n = memo.filter(m => paperOf(m) === x || (!paperOf(m) && names.includes(m.file))).length;
    const row = el('div', 'si' + (keyOf(x) === S.key ? ' cur' : '') + (here ? '' : ' away'));
    const o = el('a', 'so'); o.append(el('b', '', x.title || x.name.replace(/\.pdf$/i, '')));
    o.append(el('span', '', [at ? at.t : x.label ? `p.${x.label} まで` : '', n ? `メモ ${n}件` : '', x.ts ? fmt(x.ts) : '', here ? (x.title ? here : '') : 'この端末にはPDFなし'].filter(Boolean).join(' ・ ')));
    if (at) { const g = el('i', 'sp'), f = el('i'); f.style.width = at.f * 100 + '%'; g.append(f); g.setAttribute('aria-hidden', 'true'); o.append(g); o.title = '前回いた所。押すとここから続けて読めます'; }
    tabLink(o, x);
    const d = el('button', 'ib sx', '✕'); d.title = '棚から外す（どの端末の棚からも外れます。メモは残ります）'; d.setAttribute('aria-label', `${x.title || x.name} を棚から外す`);
    d.onclick = async () => {
      shelfSync(); shelf = shelf.filter(y => keyOf(y) !== keyOf(x)); shelf.push(tomb(keyOf(x)));
      const h = new Set((await idb.get('libhave')) || []); await idb.put('libb:' + keyOf(x), null); h.delete(keyOf(x)); for (const nm of names) if (h.has(nm)) { await idb.put('libf:' + nm, null); h.delete(nm); } await idb.put('libhave', [...h]);
      if (keyOf(x) === S.key) S.key = null;
      shelfSave();
    };
    const c = cardOf(x);
    row.append(o); box.append(row);
    if (c) {   // the paper's card opens under its row, also where the PDF itself is not on this device
      const k = el('button', 'btn sk4', '要点'), v = el('div', 'kc'); k.setAttribute('aria-expanded', 'false'); v.hidden = true;
      k.onclick = () => { v.hidden = !v.hidden; k.setAttribute('aria-expanded', !v.hidden); if (!v.hidden && !v.firstChild) fillCard(v, c.s); };
      row.append(k); box.append(v);
    }
    row.append(d);
  }
  if (fresh.length) box.append(el('div', 'sh', `まだ開いていない論文 ${fresh.length}本`));
  for (const x of fresh) {
    const row = el('div', 'si'), o = el('a', 'so'); o.append(el('b', '', x.title), el('span', '', `${fmt(x.fold.mt)} 保存 ・ ${x.name}`)); tabLink(o, x); row.append(o); box.append(row);
  }
}
async function shelfOpen(x) {
  showShelf(false);
  if (keyOf(x) === S.key) { S.pages[x.page]?.el.scrollIntoView({ block: 'start' }); return; }
  const f = await bodyOf(x);
  if (f) return openFile(f, Math.min(x.page || 0, (x.pages || 1) - 1));
  askFile(x);
}
// the PDF is on another device: offer to fetch it from the reader's own Google Drive (claude.ai copy; approved 12/27), else ask for the file once,
// then read on from the shared page. Fetched PDFs are kept on this device like any opened one; nothing is written to Drive.
async function askFile(x) {
  if (x.fold) { pendPick = x; fileIn.click(); toast(`フォルダの「${x.name}」を選んでください`, '', null, 15000); return; }
  const pick = () => { pendPick = x; fileIn.click(); };
  if (!(await driveReady())) { toast(`「${x.title || x.name}」のPDFはこの端末にありません`, 'ファイルを選ぶ', pick, 15000); return; }
  toast(`「${x.title || x.name}」のPDFはこの端末にありません。Google Drive から取ってきますか？`, 'Drive から取る', async () => {
    toast('Google Drive で探しています…', '', null, 60000);
    const f = await driveFetch(x).catch(e => { console.warn(e); return null; });
    if (!f) { toast('Google Drive に見つかりませんでした', 'ファイルを選ぶ', pick, 15000); return; }
    toast(`${f.name} を取ってきました`, '', null, 3000);
    pickFor = keyOf(x); openFile(f, Math.min(x.page || 0, (x.pages || 1) - 1));
  }, 20000);
}
async function driveReady() { if (!IN_CLAUDE || !window.claude?.use) return false; try { mcp = mcp || await claude.use('mcp'); } catch {} return !!mcp; }
const mcpData = r => { if (r?.payload && typeof r.payload === 'object') return r.payload; for (const b of r?.content || []) if (b.type === 'text') { try { return JSON.parse(b.text); } catch {} } return {}; };
const qv = t => String(t).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
// candidates by file name, then by DOI in the text, then by title; each is checked against the shelf entry (fingerprint or DOI) before it is used
async function driveFetch(x) {
  const pdf = " and mimeType = 'application/pdf' and trashed = false";
  const qs = [...namesOf(x).map(n => `title = '${qv(n)}'`)];
  if (x.doi) qs.push(`fullText contains '${qv(x.doi)}'`);
  if (x.title && x.title.length > 12) qs.push(`title contains '${qv(x.title.split(/\s+/).slice(0, 6).join(' '))}'`);
  const seen = new Set();
  for (const q of qs) {
    let files = [];
    try { files = mcpData(await mcp.callTool('Google Drive', 'search_files', { query: q + pdf, pageSize: 5, excludeContentSnippets: true })).files || []; } catch (e) { if (/denied|consent|permission/i.test(e?.code || e?.message || '')) throw e; continue; }
    for (const g of files.slice(0, 3)) {
      if (!g?.id || seen.has(g.id)) continue; seen.add(g.id);
      const f = await driveFile(g); if (f && await sameDoc(f, x)) return f;
    }
  }
  return null;
}
async function driveFile(g) {
  const r = await mcp.callTool('Google Drive', 'download_file_content', { fileId: g.id });
  let b64 = null;
  for (const b of r?.content || []) { if (b.type === 'resource' && b.resource?.blob) b64 = b.resource.blob; else if (b.blob) b64 = b.blob; else if (b.type === 'blob' && b.data) b64 = b.data; if (b64) break; }
  const d = mcpData(r); if (!b64 && typeof d.content === 'string' && d.content.length > 200) b64 = d.content;
  if (!b64) return null;
  const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  if (String.fromCharCode(...u.slice(0, 5)) !== '%PDF-') return null;
  return new File([u], g.title || d.title || 'paper.pdf', { type: 'application/pdf' });
}
async function sameDoc(f, x) {
  if (!x.fp && !x.doi) return true;   // nothing to check against: the name matched
  try {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise;
    const fp = (doc.fingerprints?.[0] || '').toLowerCase(); let ok = !!(x.fp && fp === x.fp);
    if (!ok && x.doi) { const tc = await (await doc.getPage(1)).getTextContent(); ok = doiIn(tc.items.map(i => i.str).join(' ')).toLowerCase() === x.doi || doiIn(f.name).toLowerCase() === x.doi; }
    doc.destroy(); return ok;
  } catch { return false; }
}
function showShelf(on) { $('#shelf').classList.toggle('on', on); $('#menu').classList.remove('on'); if (on) renderShelf(); }
$('#mshelf').onclick = () => showShelf(true); $('#shelf2').onclick = () => showShelf(true); $('#shclose').onclick = () => showShelf(false);
document.addEventListener('pointerdown', e => { if ($('#shelf').classList.contains('on') && !e.target.closest('#shelf,#menu,#shelf2')) showShelf(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#shelf').classList.contains('on')) { showShelf(false); e.stopPropagation(); } }, true);
shelfLoad();
$('#foldb').onclick = foldPick; setTimeout(() => { foldLoad().catch(e => console.warn(e)); tabStart().catch(e => console.warn(e)); });
/* Is a cited work already on the shelf? Many journals print references without a title or DOI ("R. Horisaki, et al., Opt. Lett. 47, 613 (2022)"),
   so page 1 of each paper kept on this device is read once for what such an entry can be checked against. Kept on this device only (kv 'sig'):
   n = the numbers in the running head and foot (volume, page, year), a = the letters of the title and authors, ax/ay = arXiv id and year of a preprint. */
let sigs = {}, sigBusy = false;
const sigReady = idb.get('sig').then(v => { sigs = { ...(v || {}), ...sigs }; });
const letters = t => (t || '').normalize('NFKD').toLowerCase().replace(/[^\p{Ll}]+/gu, '');
const numsIn = t => (t || '').toLowerCase().match(/[a-z]?\d+/g)?.map(x => x.replace(/^([a-z]?)0+(?=\d)/, '$1')) || [];
async function sigPut(key, g) { await sigReady; sigs[key] = g; await idb.put('sig', sigs); }
async function sigOf(doc) {
  const pg = await doc.getPage(1), [, y0, , y1] = pg.view, tc = await pg.getTextContent();
  const info = (await doc.getMetadata().catch(() => null))?.info || {};
  const all = tc.items.map(x => x.str).join(' ').replace(/\s+/g, ' ');
  const edge = tc.items.filter(x => { const y = (x.transform[5] - y0) / (y1 - y0); return y > 0.9 || y < 0.08; }).map(x => x.str).join(' ').replace(/\s+/g, ' ')
    .replace(/\bno\.?\s*\d+|\b\d{4}-\d{3}[\dx]\S*|\b\d{1,2}\s+(?=(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?=,)/gi, ' ');   // not the issue, the ISSN or the day
  const ax = /arxiv:\s*(\d{4}\.\d{4,5})/i.exec(all.slice(0, 400) + ' ' + (info.Title || ''))?.[1] || '';
  return { doi: doiIn(all).toLowerCase(), fp: (doc.fingerprints?.[0] || '').toLowerCase(), t: (info.Title || '').trim(), n: [...new Set(numsIn(edge))].slice(0, 40).join(' '), a: letters((info.Author || '') + ' ' + all.slice(0, 600)).slice(0, 600), ax, ay: ax ? 2000 + +ax.slice(0, 2) : 0 };
}
// papers put on the shelf before this existed: read them once, one at a time, in the background
async function sigFill() {
  if (sigBusy) return; sigBusy = true;
  try {
    await sigReady;
    for (const x of live()) {
      if (sigs[keyOf(x)]) continue;
      const f = await bodyOf(x); if (!f) continue;
      let g = { n: '', a: '', ax: '', ay: 0 }, task = null;
      try { task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }); g = await sigOf(await task.promise); } catch (e) { console.warn(e); }
      await task?.destroy().catch(() => {});
      await sigPut(keyOf(x), g);
    }
  } finally { sigBusy = false; }
}
// surnames at the head of an entry: "R. Horisaki, T. Aoki, et al." or "Smith, J., and Doe, K."
function refNames(t) {
  const N = "[\\p{L}'’-]{2,}", I = '\\p{Lu}\\.(?:[\\s-]*\\p{Lu}\\.)*';
  const head = t.split(/[“"]|\bet al\b|\(?(?:19|20)\d{2}\b/)[0];
  const re = new RegExp(new RegExp(`^${N}(?: ${N})?,\\s*${I}`, 'u').test(t) ? `(${N}),\\s*${I}` : `${I}\\s*((?:(?:van|von|der|den|de|di|la|le) )*${N})`, 'gu');
  const out = [...head.matchAll(re)].map(m => letters(m[1]));
  return out.length ? out : [letters(head.split(/,|\band\b/)[0].trim().split(' ').pop())].filter(Boolean);
}
// "47, 613 (2022)", "22 (16), 1268 (1997)", "vol. 5, no. 2, pp. 33-40, 2019"
function refPlaces(t) {
  const out = [...t.matchAll(/\b(\d{1,4})\s*(?:\(\s*[\d\s–-]+\))?\s*[,:]\s*(?:pp?\.\s*)?([A-Za-z]?\d+)/g)].map(m => [m[1], m[2]]);
  const v = /\bvol\.?\s*(\d+).*?\bpp?\.\s*([A-Za-z]?\d+)/i.exec(t); if (v) out.push([v[1], v[2]]);
  return out.map(p => p.map(q => numsIn(q)[0]));
}
const fileParts = n => { const m = /^(10\.\d{4,9})[:_/](\S+)\s*(.*)$/.exec(n.replace(/\.pdf$/i, '')); return m ? { doi: (m[1] + '/' + m[2]).toLowerCase(), title: m[3] } : { doi: '', title: n.replace(/\.pdf$/i, '') }; };
/* The reader's paper folder: PDFs that were saved but never opened can be found too. A paper is a PDF with a DOI in its name ("10.1364:OL.516005 Title.pdf"),
   or with a DOI or arXiv id on page 1; other PDFs are only counted. The PDFs stay where they are: only this index is kept, on this device (kv 'fold').
   Chrome can keep a folder open to a page of its own (the GitHub Pages copy): it is then looked through again at each start.
   Inside claude.ai the page is in a frame, where that is not allowed: the folder is dropped on the page, its files can be opened until the page closes (foldOpen),
   and after that the index still tells which file to choose.
   item: p (path), r (root folder), name, size, mt, doi, title, g (what sigOf read), h (file handle, if any), skip (not a paper) */
let fold = { items: [], dir: null }, foldBusy = '', foldAsk = false;
const foldOpen = new Map();   // path -> () => File, for a folder dropped since the page was opened
const canKeep = () => { try { return !!window.showDirectoryPicker && window.top === window.self; } catch { return false; } };
const foldDoi = it => it.doi ? [it.doi, it.g?.doi].filter(Boolean) : [];
const isSame = (x, it) => namesOf(x).includes(it.name) || (x.doi && foldDoi(it).includes(x.doi)) || (x.fp && x.fp === it.g?.fp);
const foldFor = x => fold.items.find(it => !it.skip && (it.h || foldOpen.has(it.p)) && isSame(x, it));   // only where the file can be read now
const foldNew = () => { const L = live(); return fold.items.filter(it => !it.skip && !L.some(x => isSame(x, it))).map(it => ({ key: 'fold:' + it.p, name: it.name, names: [it.name], title: it.title, doi: it.doi, fold: it })); };
async function foldFile(it) {
  try {
    if (!it.h) return await foldOpen.get(it.p)?.() || null;
    if (await it.h.queryPermission({ mode: 'read' }) !== 'granted' && await it.h.requestPermission({ mode: 'read' }) !== 'granted') return null;
    return await it.h.getFile();
  } catch (e) { console.warn(e); return null; }
}
async function foldLoad() {
  fold = { items: [], dir: null, ...((await idb.get('fold')) || {}) };
  if (!fold.v) { for (const it of fold.items) if (!it.h) await idb.put('foldb:' + it.p, null); fold.v = 2; await idb.put('fold', fold); }   // the first version (12/24) copied the PDFs
  if (fold.dir) { try { if (await fold.dir.queryPermission({ mode: 'read' }) === 'granted') await foldScan(); else foldAsk = true; } catch (e) { console.warn(e); foldAsk = true; } }
  renderShelf();
}
// list: [{ p, r, name, file() , h }] = every PDF under the roots r; what is unchanged since the last time is not read again
async function foldTake(list, roots) {
  if (foldBusy) return; foldBusy = '調べています…'; renderShelf();
  const old = new Map(fold.items.map(it => [it.p, it])), next = [];
  try {
    for (const [k, e] of list.entries()) {
      foldBusy = `調べています… ${k + 1}/${list.length}`; foldNote();
      let f = null; try { f = await e.file(); } catch (err) { console.warn(err); } if (!f) continue;
      if (!e.h) foldOpen.set(e.p, e.file);
      const was = old.get(e.p);
      if (was && was.size === f.size && was.mt === f.lastModified && !!was.h === !!e.h) { next.push({ ...was, h: e.h }); continue; }
      const part = fileParts(e.name); let g = null, task = null;
      try { task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }); g = await sigOf(await task.promise); } catch (err) { console.warn(e.name, err); }
      await task?.destroy().catch(() => {});
      const it = { p: e.p, r: e.r, name: e.name, size: f.size, mt: f.lastModified, doi: part.doi || g?.doi || '', g, h: e.h };
      it.skip = !it.doi && !g?.ax;
      it.title = g?.t && g.t.length >= 6 && !/^(untitled|microsoft word|arxiv:|document\d*$)|\.(docx?|tex|dvi|pdf)$/i.test(g.t) ? g.t : part.title || e.name.replace(/\.pdf$/i, '');
      next.push(it);
    }
    fold.items = [...fold.items.filter(it => !roots.includes(it.r)), ...next];
    await idb.put('fold', fold);
  } finally { foldBusy = ''; renderShelf(); }
}
async function foldScan() {
  const out = [];
  const walk = async (d, path) => { for await (const h of d.values()) { if (h.name.startsWith('.')) continue; if (h.kind === 'directory') await walk(h, path + h.name + '/'); else if (/\.pdf$/i.test(h.name)) out.push({ p: path + h.name, r: fold.dir.name, name: h.name, h, file: () => h.getFile() }); } };
  await walk(fold.dir, fold.dir.name + '/'); foldAsk = false;
  return foldTake(out, [fold.dir.name]);
}
function foldSay() {
  const n = foldNew().length, k = fold.items.filter(it => !it.skip).length;
  toast(k ? `論文 ${k}本が見つかりました（まだ開いていないもの ${n}本）` : 'DOIの分かる論文は見つかりませんでした', '', null, 8000);
}
async function foldDrop(dirs) {
  showShelf(true); const out = [];
  const walk = async (d, path) => {
    const rd = d.createReader(); for (;;) {   // readEntries gives 100 at a time
      const L = await new Promise((res, rej) => rd.readEntries(res, rej)); if (!L.length) break;
      for (const c of L) { if (c.name.startsWith('.')) continue; if (c.isDirectory) await walk(c, path + c.name + '/'); else if (/\.pdf$/i.test(c.name)) out.push({ p: path + c.name, r: path.split('/')[0], name: c.name, file: () => new Promise((res, rej) => c.file(res, rej)) }); }
    }
  };
  for (const d of dirs) await walk(d, d.name + '/');
  await foldTake(out, dirs.map(d => d.name)); foldSay();
}
async function foldPick() {
  if (foldBusy) return;
  try {
    if (!(foldAsk && fold.dir && await fold.dir.requestPermission({ mode: 'read' }) === 'granted')) {
      const d = await window.showDirectoryPicker({ id: 'papers', mode: 'read' }), was = fold.dir?.name; if (was && was !== d.name) fold.items = fold.items.filter(it => it.r !== was); fold.dir = d;
    }
    await foldScan(); foldSay();
  } catch (e) { if (e?.name !== 'AbortError') { console.warn(e); toast('フォルダを開けませんでした'); } }
}
function foldNote() {
  const b = $('#foldb'), n = $('#foldn'); if (!b) return;
  const keep = canKeep(), k = fold.items.filter(it => !it.skip).length, sk = fold.items.length - k;
  const phone = matchMedia('(pointer:coarse)').matches;   // no folder to choose there
  b.hidden = phone || (!keep && !foldBusy); b.disabled = !!foldBusy; n.hidden = phone;
  b.textContent = foldBusy || (!fold.dir ? '論文フォルダを登録' : foldAsk ? 'フォルダの確認を許可' : '別のフォルダにする');
  const how = keep ? '' : 'フォルダをこの画面にドロップすると、';
  n.textContent = !fold.items.length ? how + 'PCに保存しただけの論文も参考文献から見つかります。PDFは元の場所に置いたまま、DOIと題名だけを覚えます。'
    : `フォルダの論文 ${k}本${sk ? `（ほかの${sk}本はDOIが分からず対象外）` : ''}。PDFは元の場所のままです。` + (keep ? '新しく保存した論文は、次に開いたときに加わります。' : '新しく保存したら、もう一度ドロップしてください。');
}
// -> { x, sure } or null. sure: same DOI, arXiv id, title, or volume + page + year. Not sure: a preprint by the same authors, whose published volume and page the PDF cannot tell
function libFind(r) {
  const doi = (r.doi || '').toLowerCase(), text = normT(r.text), nt = ' ' + text + ' ', quoted = normT(/[“"]([^”"]+)[”"]/.exec(r.text)?.[1]);
  const names = refNames(r.text), places = refPlaces(r.text), years = (r.text.match(/\b(?:19|20)\d{2}\b/g) || []);
  let maybe = null;
  for (const x of [...live(), ...foldNew()]) {   // the shelf first, then papers saved in the folder but never opened
    if (keyOf(x) === S.key) continue;
    const files = namesOf(x).map(fileParts), g = x.fold ? x.fold.g : sigs[keyOf(x)];
    if (doi && (x.doi === doi || files.some(f => f.doi === doi))) return { x, sure: true };
    if (r.arxiv && g?.ax === r.arxiv) return { x, sure: true };
    if (doi && x.doi) continue;   // both sides name their DOI, and they differ
    const first = !g?.a || !names.length || g.a.includes(names[0]);
    const titles = [x.title, ...files.map(f => f.title)].map(normT).filter(t => t.split(' ').length >= 4);
    // a title inside a longer one is another paper ("Parallel phase-shifting digital holography"), so a quoted title must start the same way
    if (first && titles.some(t => quoted ? (quoted + ' ').startsWith(t + ' ') || (quoted.split(' ').length >= 4 && (t + ' ').startsWith(quoted + ' ')) : nt.includes(' ' + t + ' '))) return { x, sure: true };
    if (!g?.a || !names.length || !first) continue;
    const n = new Set(g.n.split(' '));
    if (years.some(y => n.has(y)) && places.some(([v, p]) => v !== p && n.has(v) && n.has(p))) return { x, sure: true };
    if (!maybe && g.ax && !quoted && names.length >= 2 && names.join('').length >= 10 && years.some(y => y - g.ay >= 0 && y - g.ay <= 2)) {
      let at = 0; if (names.every(w => { const k = g.a.indexOf(w, at); at = k + w.length; return k >= 0; })) maybe = { x, sure: false };
    }
  }
  return maybe;
}
/* Another paper opens in a new browser tab, so the one being read stays where it is. The new tab is this app at #p-<id of the paper>; this tab reads the PDF
   and leaves it in kv 'hand:<id>' for the new one to pick up (a file in a dropped folder can only be read here). Without it (a reload, a copied link) the new tab looks the id up itself. */
const tabId = x => { let h = 0xcbf29ce484222325n; for (const c of keyOf(x)) h = BigInt.asUintN(64, (h ^ BigInt(c.codePointAt(0))) * 0x100000001b3n); return 'p-' + h.toString(36); };
const pageOf = x => Math.min(x.page || 0, (x.pages || 1) - 1);
function tabLink(a, x) {
  a.href = (IN_CLAUDE ? LINKS.sub : location.pathname) + '#' + tabId(x); a.target = '_blank'; a.rel = 'noopener noreferrer';
  a.addEventListener('click', e => {
    if (!S.doc || keyOf(x) === S.key) { e.preventDefault(); shelfOpen(x); return; }   // nothing to keep on screen, or already open here
    const id = tabId(x); store.set('hand', { id, key: keyOf(x), ts: Date.now() });
    bodyOf(x).catch(() => null).then(f => idb.put('hand:' + id, f || 'none'));
    showShelf(false); hideCite(true);
  });
}
/* "Duplicate tab" copies the address (#p-...) and sessionStorage, so the copy would open the same paper again. The copy starts from the shelf instead.
   Each tab keeps an id in sessionStorage and holds a lock of that name while it is open: a reload finds its own id free, a copy finds it held by the original. */
const tabMem = { get(k) { try { return sessionStorage.getItem('fl.' + k) || ''; } catch { return ''; } }, set(k, v) { try { sessionStorage.setItem('fl.' + k, v); } catch {} } };
async function tabCopied() {
  if (!navigator.locks) return false;
  let id = tabMem.get('tab'), copied = false;
  try {
    for (let k = 0; id && k < 5; k++) {   // on a reload the page before this one can take a moment to let go
      copied = (await navigator.locks.query()).held.some(l => l.name === 'fl.tab:' + id);
      if (!copied) break;
      await new Promise(r => setTimeout(r, 100));
    }
    if (!id || copied) { id = Date.now().toString(36) + Math.random().toString(36).slice(2, 10); tabMem.set('tab', id); }
    navigator.locks.request('fl.tab:' + id, () => new Promise(() => {})).catch(() => {});   // held until the tab closes or reloads
  } catch (e) { console.warn(e); }
  return copied;
}
// this tab has moved on from the paper in its address. On claude.ai the address bar is out of reach, so a reload has to be told
function leaveLink() {
  const id = /^#(p-[a-z0-9]+)$/.exec(location.hash)?.[1]; if (!id) return;
  tabMem.set('left', id); try { history.replaceState(null, '', '#'); } catch {}
}
async function tabStart() {
  if (await tabCopied()) { leaveLink(); if (!S.doc) showShelf(true); return; }
  const H = store.get('hand', null), fresh = H && Date.now() - H.ts < 30000, id = /^#(p-[a-z0-9]+)$/.exec(location.hash)?.[1] || (fresh ? H.id : '');
  if (!id || S.doc) return;
  if (tabMem.get('left') === id && H?.id !== id) { leaveLink(); return; }
  $('#loading').textContent = '論文を開いています…';
  const find = () => [...live(), ...foldNew()].find(x => tabId(x) === id);
  let f = null;
  if (fresh) {
    if (H.id === id) store.set('hand', null);
    for (let k = 0; k < (H.id === id ? 150 : 25) && !f; k++) { f = await idb.get('hand:' + id); if (!f) await new Promise(r => setTimeout(r, 200)); }
    await idb.put('hand:' + id, null);
  }
  let x = find(); for (let k = 0; k < 40 && !x; k++) { await new Promise(r => setTimeout(r, 200)); x = find(); }   // the shared shelf can take a moment
  if (S.doc) return;
  if (!(f instanceof Blob)) f = x ? await bodyOf(x) : null;
  if (f) { await openFile(f instanceof File ? f : new File([f], x?.name || 'paper.pdf'), x ? pageOf(x) : 0, true); return; }
  $('#loading').textContent = x ? `「${x.name}」を開くには、このファイルを選んでください。` : 'この論文は、この端末では見つかりませんでした。';
  if (x && !x.fold) { askFile(x); return; }
  if (x) toast('PDFはフォルダに置いたままです', 'PDFを開く', async () => { const f = await bodyOf(x); if (f) openFile(f, pageOf(x)); else { pendPick = x; fileIn.click(); } }, 120000);
}
// a card opened by a click (or with an answer in it) stays until ✕, Esc or a click elsewhere; on scroll it moves with its marker
const cite = { el: null, t: null, span: null, sticky: false };
function hideCite(now) {
  clearTimeout(cite.t);
  if (!now && cite.sticky) return;
  const go = () => { cite.el?.remove(); cite.el = null; cite.span = null; cite.sticky = false; };
  if (now) go(); else cite.t = setTimeout(go, 350);
}
function citeAnchor() {   // the marker can be redrawn when its page re-renders: find the new one
  const sp = cite.span; if (!sp || sp.isConnected) return sp;
  const pg = S.pages[+sp.dataset.p]; const nw = pg?.el.querySelector(`.cm[data-k="${sp.dataset.k}"][data-c="${CSS.escape(sp.dataset.c)}"]`);
  if (nw) cite.span = nw; return nw || null;
}
function placeCite() {
  const c = cite.el, sp = citeAnchor(); if (!c) return;
  if (!sp) { c.style.visibility = 'hidden'; return; }
  const q = sp.getBoundingClientRect(), W = c.offsetWidth;
  const off = q.bottom < 0 || q.top > innerHeight; c.style.visibility = off ? 'hidden' : '';
  if (off) return;
  const x = Math.max(8, Math.min(q.left + q.width / 2 - W / 2, innerWidth - W - 8));
  const below = q.bottom + 8 + c.offsetHeight < innerHeight - 8 || q.top - 8 - c.offsetHeight < 8;
  c.style.left = x + 'px'; c.style.top = (below ? q.bottom + 8 : q.top - 8 - c.offsetHeight) + 'px';
}
async function showCite(span, sticky) {
  if (cite.span === span && cite.el) { clearTimeout(cite.t); if (sticky) setSticky(); return; }
  hideCite(true); cite.span = span;
  const nums = citeNums(span.dataset.c || span.textContent).filter(k => S.refs.has(k)); if (!nums.length) return;
  const c = el('div', 'citecard glass'); c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', '引用文献');
  for (const k of nums) {
    const r = S.refs.get(k), row = el('div', 'cr');
    const tx = el('div', 'ct'); tx.append(el('b', '', `[${k}] `), document.createTextNode(r.text.length > 320 ? r.text.slice(0, 320) + '…' : r.text)); row.append(tx);
    const acts = el('div', 'ca'); row.append(acts); c.append(row);
    const link = (label, url) => { const a = el('a', 'btn', label); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; acts.append(a); };
    const hit = libFind(r);   // the reader's own copy comes before the web
    if (hit) {
      const own = el('div', 'co', (hit.sure ? (hit.x.fold ? '手元にあります（まだ開いていません）：' : '手元にあります：') : '手元のこの論文かもしれません：') + (hit.x.title || hit.x.name)); row.insertBefore(own, acts);
      const b = el('a', 'btn' + (hit.sure ? ' pri' : ''), '手元の論文を開く'); b.title = '新しいタブで開きます'; tabLink(b, hit.x); acts.append(b);
      idb.get('libhave').then(h => { if (!hereOf(hit.x, new Set(h || []))) b.textContent = 'PDFを選んで開く'; });   // on the shelf, but its PDF is on another device
    }
    if (r.doi) link('DOI', 'https://doi.org/' + encodeURI(r.doi));
    else if (r.arxiv) link('arXiv', 'https://arxiv.org/abs/' + r.arxiv);
    link(hit ? 'ネットで検索' : '検索', 'https://scholar.google.com/scholar?q=' + encodeURIComponent(r.doi || r.text.slice(0, 220)));
    if (samp) { const b = el('button', 'btn', 'どんな文献？'); b.onclick = () => { b.disabled = true; b.hidden = true; citeAbout(row, r, span); }; acts.append(b); }
  }
  const x = el('button', 'ib cx'); x.innerHTML = ICON.x; x.setAttribute('aria-label', '閉じる（Esc）'); x.title = '閉じる（Esc）'; x.hidden = true; x.onclick = () => hideCite(true); c.prepend(x);
  c.addEventListener('pointerenter', () => clearTimeout(cite.t)); c.addEventListener('pointerleave', () => hideCite());
  document.body.append(c); cite.el = c; c.style.width = Math.min(440, innerWidth - 16) + 'px';
  if (sticky) setSticky();
  placeCite();
}
function setSticky() { cite.sticky = true; clearTimeout(cite.t); const x = cite.el?.querySelector('.cx'); if (x) x.hidden = false; }
// what the cited work is and why it is cited here: from the entry and the citing sentence only (Claude does not see the cited paper)
async function citeAbout(row, r, span) {
  const out = el('div', 'cab', '…'); row.append(out); setSticky(); placeCite();
  let ctx = { before: '', sel: '', after: '' };
  const pg = S.pages[+span.dataset.p], d = pg?.divs?.[+span.dataset.k];
  if (d?.firstChild) { const rg = document.createRange(); rg.selectNodeContents(d); ctx = await context({ page: pg.i, range: rg, text: d.textContent }, 1, 500); }
  const L = ['あなたは、英語の論文を読む日本の学生を助けるチューターです。', `出典: ${S.title || S.name || '不明'}`, '',
    '[引用文献の書誌]\n' + r.text, '[この文献を引用している箇所]\n' + [ctx.before, ctx.sel, ctx.after].join(' ').trim(), '',
    '引用文献そのものの本文は手元にありません。書誌（著者・題名・掲載誌・年）と、あなたが知っている範囲から、日本語で次の2点を合わせて3〜4文で書いてください。',
    '1. どんな文献か（何を扱った研究・本か）。よく知られた文献でなければ、書誌から読み取れることだけを書き、「推測」と分かるように書く。',
    '2. この箇所で何のために引用されているか。', '前置き・見出し・Markdownの記号は書かないこと。数式は $...$ で書くこと。'];
  const M = MODELS[P.model];
  try {
    const res = await samp(L.join('\n'), { model: M.model, modelTier: M.modelTier, effort: M.effort, onText: ({ text }) => { rich(out, fixAbbr(text)); placeCite(); } });
    rich(out, fixAbbr(res.text.trim())); placeCite();
  } catch (e) { out.textContent = e?.code === 'cancelled' ? '止めました。' : '答えを作れませんでした。もう一度押してください。'; }
}
document.addEventListener('pointerover', e => {
  const sp = e.target.closest?.('.cm'); if (!sp || e.pointerType !== 'mouse' || e.buttons) return;
  clearTimeout(cite.t); cite.t = setTimeout(() => showCite(sp), 250);
});
document.addEventListener('pointerout', e => { if (e.target.closest?.('.cm')) hideCite(); });
document.addEventListener('click', e => {
  const sp = e.target.closest?.('.cm');
  if (sp) { showCite(sp, true); return; }
  if (cite.el && !e.target.closest('.citecard')) hideCite(true);
});
sc.addEventListener('scroll', () => { if (!cite.el) return; if (cite.sticky) placeCite(); else hideCite(true); }, { passive: true });
addEventListener('resize', () => { if (cite.el) placeCite(); });
function makePop(pop) {
  const d = el('div', 'pop glass'); d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', '訳と解説');
  if (narrow()) d.classList.add('sheet');
  d.innerHTML = (narrow() ? '<div class="grab" aria-hidden="true"></div>' : ICON.arrow) +
    '<div class="hd"><span class="wh"></span><span class="st"></span><button class="ib flip" data-a="flip"></button></div><div class="bd"><div class="head" hidden><span class="en"></span><span class="ja"></span></div><div class="src" hidden></div><p class="tr" aria-live="polite"></p><div class="terms" hidden></div><div class="exw" hidden><hr><p class="ex"></p></div><div class="eq" hidden></div><div class="dz" hidden><button class="dzb" data-a="deep">' + ICON.deep + 'この文の意味を深掘り</button></div><div class="dzw" hidden><hr><div class="dzt"></div></div><div class="qaw"></div><form class="qa" hidden><input type="text" enterkeyhint="send" placeholder="この部分について質問する…" aria-label="この部分について質問する"><button type="submit" class="qas" aria-label="質問を送る">' + ICON.send + '</button></form><div class="er" hidden></div><p class="note" hidden></p><div class="skel"></div></div>' +
    `<div class="rz rz-l" title="ドラッグで幅を変える（ダブルクリックで元の幅）" aria-hidden="true"></div><div class="rz rz-r" title="ドラッグで幅を変える（ダブルクリックで元の幅）" aria-hidden="true"></div><div class="ft"><div><button class="ib" data-a="copy" aria-label="訳と解説をコピー" title="コピー">${ICON.copy}</button><button class="ib" data-a="pin" aria-label="固定する" title="固定（スクロールしても残す）">${ICON.pin}</button><button class="ib aa" data-a="aa" aria-label="文字の大きさ" title="文字の大きさ（= / -）">Aa</button><button class="ib" data-a="redo" aria-label="もう一度答えを作る" title="別の答え">${ICON.redo}</button></div><button class="ib" data-a="close" aria-label="閉じる（Esc）" title="閉じる（Esc）">${ICON.x}</button></div>`;
  const q = s => d.querySelector(s);
  pop.el = d; pop.q = { wh: q('.wh'), st: q('.st'), head: q('.head'), en: q('.en'), ja: q('.ja'), src: q('.src'), tr: q('.tr'), terms: q('.terms'), exw: q('.exw'), ex: q('.ex'), eq: q('.eq'), er: q('.er'), note: q('.note'), skel: q('.skel'), bd: q('.bd'), dz: q('.dz'), dzw: q('.dzw'), dzt: q('.dzt'), qaw: q('.qaw'), qa: q('.qa'), qi: q('.qa input') };
  pop.qa = [];
  pop.q.qa.addEventListener('submit', e => { e.preventDefault(); const t = pop.q.qi.value.trim(); if (t) { pop.q.qi.value = ''; askQ(pop, t); } });
  pop.q.wh.textContent = `${pop.where} · ${MODELS[pop.model].name}`;
  pop.q.st.textContent = '解説：' + DEPTH[pop.depth];
  pop.q.skel.innerHTML = '<div class="sk" style="width:94%"></div><div class="sk" style="width:86%"></div><div class="sk" style="width:58%"></div>';
  d.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; act(pop, b.dataset.a, b); });
  d.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; S.pops.forEach(p => p.el.style.zIndex = ''); d.style.zIndex = 13; });
  dragSetup(pop); resizeSetup(pop);
  (narrow() || pop.pinned ? document.body : pagesEl).append(d); flipMark(pop);
}
function setStatus(pop, s) {
  const st = pop.q.st; st.textContent = '';
  if (s === 'wait' || s === 'stream') {
    st.append(el('span', 'dot'), document.createTextNode(s === 'wait' ? ' 考えています…' : ' 書いています…'));
    const b = el('button', 'stop', '止める'); b.onclick = () => pop.ctl?.abort(); st.append(b);
    pop.el.querySelectorAll('.ft [data-a=copy],.ft [data-a=redo]').forEach(b => b.disabled = true);
  } else {
    if (pop.usedName) pop.q.wh.textContent = `${pop.where} · ${pop.usedName}`;
    st.textContent = s === 'stopped' ? '止めました' : '解説：' + DEPTH[pop.depth];
    pop.el.querySelectorAll('.ft [data-a]').forEach(b => b.disabled = false);
  }
  if (s !== 'wait') pop.q.skel.textContent = '';
}
function fill(pop, text, final) {
  const raw = parse(text), o = parse(fixAbbr(text)); pop.out = o; const q = pop.q;
  if (pop.mode === 'image' && o['原文']) { q.src.hidden = false; rich(q.src, o['原文']); }
  if (pop.mode === 'word') {
    const [first, ...rest] = o['訳'].split('\n'); q.head.hidden = false; q.en.textContent = pop.src || pop.sel.text; q.ja.textContent = first || ''; rich(q.tr, rest.join('\n').trim());
  } else rich(q.tr, o['訳']);
  const tl = t => t.split('\n').map(l => l.split(/\s*(?:=>|⟶|→|—|:)\s*/)).filter(x => x.length >= 2 && x[0].trim() && x[1].trim()).slice(0, 4);
  const terms = tl(o['用語']), rawT = tl(raw['用語']);
  terms.forEach((x, k) => { if (rawT[k] && rawT[k][0] !== x[0]) x[1] = x[1].trim() + '（略語を本文の定義に直しました。訳語は要確認）'; });   // the Japanese came from the wrong expansion
  if (final || terms.length) {
    q.terms.hidden = !terms.length; q.terms.textContent = '';
    for (const [en, ja] of terms) { const t = el('span', 'term'); t.append(document.createTextNode(`${en.trim()} ⟶ ${ja.trim()}`)); const b = el('button', '', '＋'); b.setAttribute('aria-label', `${en.trim()} をメモに足す`); b.onclick = () => { memoAdd({ kind: 'term', en: en.trim(), ja: ja.replace(/（略語を本文の定義に直しました。訳語は要確認）$/, '').trim(), page: pop.sel.page, where: pop.where }); t.classList.add('added'); b.textContent = '✓'; b.disabled = true; }; t.append(b); q.terms.append(t); }
  }
  q.exw.hidden = !o['解説']; rich(q.ex, o['解説']);
  if (o['式']) { q.eq.hidden = false; rich(q.eq, o['式']); } else q.eq.hidden = true;
  if (!pop.pinned && !narrow()) placePop(pop, true);
  follow(pop);
}
// phone: the answer sits at the bottom or the top edge, whichever leaves the chosen words in view, no taller than the room there. The page is never moved.
function sheetPlace(pop, to) {
  const d = pop.el; if (!d.classList.contains('sheet') || !d.isConnected) return;
  const dy = sc.scrollTop - pop.sel.scroll, H = innerHeight, up = Math.min(...pop.sel.rects.map(q => q.t)) - dy - 12, down = H - Math.max(...pop.sel.rects.map(q => q.b)) + dy - 12;
  pop.flip = to || (down < H * 0.45 && up > down ? 'above' : 'below');
  d.classList.toggle('top', pop.flip === 'above'); d.classList.remove('tall');
  const room = pop.flip === 'above' ? up : down; d.style.maxHeight = `min(${Math.round(Math.max(to ? 132 : H * 0.45, room))}px,62vh)`;
  flipMark(pop);
}
const ERR = {
  none: ['この画面では Claude を呼べません', 'claude.ai か Claude アプリの中でこのページを開くと使えます。', []],
  long: ['選んだ範囲が長すぎます', '3,000字までにしてください。段落ごとに分けると読みやすくなります。', []],
  noimg: ['画像を読み取れませんでした', '囲んだ部分がまだ表示されていないようです。もう一度囲んでください。', []],
  not_granted: ['Claude を使う許可がありません', '許可しなかった場合は、ページを開き直すともう一度確認されます。', []],
  sampling_disabled: ['このアカウントでは Claude を呼べません', '', []],
  rate_limited: ['使える量の上限に当たりました', 'チャットと同じ枠を使っています。少し待つか、軽いモデルで試してください。', ['haiku']],
  session_expired: ['サインインが切れました', 'claude.ai にサインインし直してから、もう一度押してください。', ['retry']],
  image_rejected: ['画像を送れませんでした', '画像なしで、文字だけで訳すこともできます。', ['noimg', 'retry']],
  refused: ['この部分には答えられませんでした', '範囲を変えて試してください。', []],
  empty_completion: ['答えが空でした', '範囲を少し変えて試してください。', ['retry']],
  upstream_error: ['返事を受け取れませんでした', '通信が途中で切れたようです。選んだ文はそのまま残っています。', ['retry']],
  notext: ['本文の文字を読み取れませんでした', '写真だけのPDFのようです。文字の入ったPDFで試してください。', []],
  no_key: ['API キーが入っていません', '右上の ⋯ から API キーを入れると使えます。', ['key']],
  bad_key: ['API キーが使えません', 'キーが間違っているか、無効になっています。⋯ から入れ直してください。', ['key']],
  no_credit: ['API の残高が足りません', 'Anthropic Console でクレジットを追加すると使えます。', []],
  api_rate: ['API の上限に当たりました', '少し待ってから、もう一度押してください。', ['retry']],
  offline: ['Anthropic につながりません', 'ネットの接続を確かめて、もう一度押してください。', ['retry']]
};
function showError(pop, code, e) {
  setStatus(pop, 'done'); pop.q.skel.textContent = '';
  let [t, s, acts] = ERR[code] || ERR.upstream_error;
  if (code === 'rate_limited' && pop.model === 'haiku') acts = [];
  if (['not_declared', 'capability_disabled', 'capability_removed'].includes(code)) [t, s, acts] = ERR.sampling_disabled;
  const er = pop.q.er; er.hidden = false; er.textContent = '';
  const row = el('div', 'err'); row.innerHTML = code === 'rate_limited' ? ICON.clock : ICON.warn;
  const tx = el('div'); tx.append(el('b', '', t)); if (s) tx.append(el('span', '', s)); row.append(tx); er.append(row);
  if (code === 'rate_limited' && LINKS.api) acts = [...acts, 'apiver'];
  if (acts.length) {
    const a = el('div', 'acts');
    for (const k of acts) {
      if (k === 'apiver') { const l = el('a', 'btn', 'API キー版で開く ↗'); l.href = LINKS.api; l.target = '_blank'; l.rel = 'noopener'; a.append(l); continue; }
      const b = el('button', 'btn' + (k === acts[acts.length - 1] ? ' pri' : ''), k === 'haiku' ? 'Haiku で試す' : k === 'noimg' ? '文字だけで訳す' : k === 'key' ? 'キーを入れる' : 'もう一度');
      b.onclick = k === 'key' ? () => openMenu(true, true) : () => translateSel({ sel: pop.sel, model: k === 'haiku' ? 'haiku' : pop.model, depth: pop.depth, noImage: k === 'noimg' });
      a.append(b);
    } er.append(a);
  }
  if (!pop.pinned && !narrow()) placePop(pop, true);
}
function act(pop, a, b) {
  if (a === 'close') return closePop(pop);
  if (a === 'deep') return deepDive(pop);
  if (a === 'flip') return flipPop(pop);
  if (a === 'aa') return setPref('fs', (P.fs + 1) % FS.length);
  if (a === 'redo') return translateSel({ sel: pop.sel, model: P.model, depth: P.depth, fresh: true });
  if (a === 'copy') {
    const o = pop.out || {}; const txt = [pop.mode === 'word' ? `${pop.src || pop.sel.text} — ${o['訳']}` : o['訳'], o['解説'], o['式'], pop.deepText, ...(pop.qa || []).filter(x => x.a).map(x => `Q. ${x.q}\nA. ${x.a}`)].filter(Boolean).join('\n\n');
    navigator.clipboard?.writeText(txt).then(() => toast('コピーしました'), () => toast('コピーできませんでした'));
  }
  if (a === 'pin') {
    if (narrow()) return;
    pop.pinned = !pop.pinned; const r = pop.el.getBoundingClientRect();
    b.setAttribute('aria-label', pop.pinned ? '固定を外す' : '固定する'); b.style.color = pop.pinned ? 'var(--accent)' : '';
    if (pop.pinned) { pop.el.classList.add('pinned'); document.body.append(pop.el); pop.el.style.left = r.left + 'px'; pop.el.style.top = r.top + 'px'; pop.el.querySelector('.arrow')?.setAttribute('hidden', ''); }
    else { pop.el.classList.remove('pinned'); pagesEl.append(pop.el); placePop(pop); }
  }
}
function dragSetup(pop) {
  const hd = pop.el.querySelector('.hd'), grab = pop.el.querySelector('.grab');
  let st = null;
  const down = e => { if (e.target.closest('button')) return; if (!pop.pinned && !grab) return; st = { x: e.clientX, y: e.clientY, l: pop.el.offsetLeft, t: pop.el.offsetTop, h: pop.el.offsetHeight }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = e => { if (!st) return; if (grab) { const v = e.clientY - st.y, dy = pop.flip === 'above' ? Math.min(0, v) : Math.max(0, v); pop.el.style.transform = `translateY(${dy}px)`; return; } pop.el.style.left = Math.max(0, Math.min(innerWidth - 120, st.l + e.clientX - st.x)) + 'px'; pop.el.style.top = Math.max(0, Math.min(innerHeight - 60, st.t + e.clientY - st.y)) + 'px'; };
  const up = e => { if (!st) return; if (grab) { const dy = (e.clientY - st.y) * (pop.flip === 'above' ? -1 : 1); pop.el.style.transform = ''; if (dy > 80) closePop(pop); else if (dy < -40) { pop.el.classList.add('tall'); pop.el.style.maxHeight = ''; } } st = null; };
  for (const h of [hd, grab].filter(Boolean)) { h.addEventListener('pointerdown', down); h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); }
}
const popWidth = () => Math.max(320, Math.min(P.popW || 480, innerWidth - 24));
// drag either side edge of an answer to make it wider or narrower (PC); the width is remembered for the next answers
function resizeSetup(pop) {
  for (const h of pop.el.querySelectorAll('.rz')) {
    let st = null;
    h.addEventListener('pointerdown', e => { if (narrow()) return; e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId); st = { x: e.clientX, w: pop.el.offsetWidth, l: pop.el.offsetLeft, left: h.classList.contains('rz-l') }; pop.el.classList.add('resizing'); });
    h.addEventListener('pointermove', e => {
      if (!st) return; const dx = e.clientX - st.x, max = Math.min(1100, innerWidth - 24);
      const w = Math.max(320, Math.min(max, st.left ? st.w - dx : st.w + dx));
      pop.el.style.width = w + 'px'; if (st.left) pop.el.style.left = (st.l + st.w - w) + 'px';
      pop.el.style.setProperty('--ax', Math.min(w - 28, parseFloat(pop.el.style.getPropertyValue('--ax')) || 40) + 'px');
    });
    const end = () => { if (!st) return; st = null; pop.el.classList.remove('resizing'); setPref('popW', pop.el.offsetWidth); };
    h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
    h.addEventListener('dblclick', () => { setPref('popW', 480); pop.el.style.width = popWidth() + 'px'; if (!pop.pinned) placePop(pop, true); });
  }
}
function placePop(pop, keepSide) {
  if (pop.pinned || narrow() || !pop.el.isConnected) return;
  const d = pop.el, sel = pop.sel, pr = pagesEl.getBoundingClientRect();
  const dy = sc.scrollTop - sel.scroll;
  const rs = sel.rects.map(q => ({ l: q.l - pr.left, t: q.t - dy - pr.top, r: q.r - pr.left, b: q.b - dy - pr.top }));
  const top = Math.min(...rs.map(q => q.t)), bot = Math.max(...rs.map(q => q.b)), left = Math.min(...rs.map(q => q.l)), right = Math.max(...rs.map(q => q.r));
  const W = popWidth(); d.style.width = W + 'px';
  const viewTop = sc.scrollTop, viewBot = sc.scrollTop + innerHeight;
  const H = Math.min(d.scrollHeight || 260, innerHeight * 0.6);
  const pageEl = S.pages[sel.page].el, pl = pageEl.offsetLeft, prr = pl + pageEl.offsetWidth;
  let side = (keepSide && pop.side) || pop.flip;
  if (!side) {
    if (bot + 10 + Math.max(H, 320) < viewBot - 12) side = 'below';
    else if (top - 10 - Math.max(H, 320) > viewTop + 52) side = 'above';
    else if (pagesEl.clientWidth - prr >= W + 32) side = 'right';
    else if (pl >= W + 32) side = 'left';
    else side = 'below';   // the beginning of a long answer is in view
    // opened just now with next to no room below (the words fill the screen): and none to gain by following the answer: lie over their last lines
    pop.shift = side === 'below' && !pop.side ? Math.max(0, 260 - popRoom(pop, side) - Math.max(0, top + pr.top - 60)) : 0; pop.maxH = Infinity;
  }
  pop.side = side; flipMark(pop);
  let x, y; const arrow = d.querySelector('.arrow');
  if (side === 'below' || side === 'above') {
    const cx = (rs[rs.length - 1].l + rs[rs.length - 1].r) / 2;
    x = Math.max(pl + 8, Math.min(left + 24, cx - W / 2)); x = Math.min(x, pagesEl.clientWidth - W - 12); x = Math.max(12, x);
    d.style.maxHeight = Math.min(innerHeight * 0.6, pop.maxH ?? Infinity) + 'px';
    y = side === 'below' ? bot + 10 - (pop.shift || 0) : top - 10 + (pop.shift || 0) - d.offsetHeight;
    if (arrow) { arrow.removeAttribute('hidden'); arrow.classList.toggle('up', side === 'below'); arrow.classList.toggle('down', side === 'above'); d.style.setProperty('--ax', Math.max(12, Math.min(W - 28, cx - x - 8)) + 'px'); }
  } else {
    x = side === 'right' ? prr + 16 : pl - W - 16; y = Math.max(viewTop + 56, Math.min(top, viewBot - 300));
    d.style.maxHeight = innerHeight * 0.6 + 'px'; arrow?.setAttribute('hidden', '');
  }
  d.style.left = x + 'px'; d.style.top = y + 'px';
}
/* the reader moves an answer to the other side of the chosen words, to look at the text it was covering */
// The side holds until this answer is closed or flipped again. The page stays exactly where it is and the answer keeps its size: a long one runs past the edge of the screen.
const popRoom = (pop, side) => { const dy = sc.scrollTop - pop.sel.scroll; return side === 'above' ? Math.min(...pop.sel.rects.map(q => q.t)) - dy - ($('#bar').classList.contains('hide') ? 18 : 62) : innerHeight - 22 - Math.max(...pop.sel.rects.map(q => q.b)) + dy; };
function flipMark(pop) {
  const b = pop.el.querySelector('.flip'), up = pop.el.classList.contains('sheet') ? pop.flip !== 'above' : pop.side !== 'above', t = up ? '選んだ文の上に出す' : '選んだ文の下に出す';
  b.innerHTML = up ? ICON.up : ICON.down; b.setAttribute('aria-label', t); b.title = t + '（V）';
  const near = pop.el.querySelector(up ? '.hd' : '.ft'); if (b.parentNode !== near) near.insertBefore(b, up ? null : near.lastElementChild);   // on the edge next to the words, so it stays in reach when the far edge is off the screen
}
function flipPop(pop) {
  const sheet = pop.el.classList.contains('sheet'); if (pop.pinned || pop.el.classList.contains('closing')) return;
  const to = (sheet ? pop.flip : pop.side) === 'above' ? 'below' : 'above';
  if (sheet) return sheetPlace(pop, to);
  pop.y = null;
  const room = popRoom(pop, to);
  if (to === 'above' && room + sc.scrollTop < 120) { toast('ページの先頭なので、上には出せません'); return; }   // it could not be reached even by scrolling
  pop.flip = pop.side = to; pop.shift = 0; pop.maxH = to === 'above' ? room + sc.scrollTop : Infinity;   // shorter only where the top of the document would cut it off for good
  placePop(pop, true);
}
// While an answer is being written the reader's eyes are on it, so the page moves just enough to keep it in view. That ends with the answer, and at once
// when the reader scrolls or flips it: from then on the page is theirs. (Phones need none of this: the sheet is always on the screen.)
function followStart(pop) { pop.y = sc.scrollTop; }
function follow(pop) {
  if (pop.y == null || pop.pinned || narrow() || !pop.el.isConnected || (pop.side !== 'below' && pop.side !== 'above')) return;
  if (Math.abs(sc.scrollTop - pop.y) > 2) { pop.y = null; return; }   // moved by the reader
  const p = pop.el.getBoundingClientRect(), dy = sc.scrollTop - pop.sel.scroll, top = Math.min(...pop.sel.rects.map(q => q.t)) - dy, bot = Math.max(...pop.sel.rects.map(q => q.b)) - dy;
  if (pop.side === 'below') { const d = Math.min(p.bottom - (innerHeight - 12), top - 60); if (d > 0) sc.scrollTop += d; }   // the chosen words stay in view too
  else { const d = Math.min(56 - p.top, innerHeight - 12 - bot); if (d > 0) sc.scrollTop -= d; }
  pop.y = sc.scrollTop;
}
function closePop(pop, instant) {
  pop.ctl?.abort(); S.pops = S.pops.filter(p => p !== pop);
  if (instant) { pop.el.remove(); return; }
  pop.el.classList.add('closing'); setTimeout(() => pop.el.remove(), 120);
}
// zooming moves the words an answer points at: keep open answers where they are on screen (pinned) instead of closing them
function floatPops() {
  for (const pop of S.pops) {
    if (pop.pinned || pop.el.classList.contains('sheet') || !pop.el.isConnected) continue;
    const r = pop.el.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) { closePop(pop, true); continue; }
    act(pop, 'pin', pop.el.querySelector('.ft [data-a=pin]'));
    pop.el.style.left = Math.max(0, Math.min(innerWidth - 120, r.left)) + 'px'; pop.el.style.top = Math.max(0, Math.min(innerHeight - 60, r.top)) + 'px';
  }
}
function closeAllPops(instant) { [...S.pops].forEach(p => closePop(p, instant)); }

/* ---------- memo ---------- */
// What the reader wrote is never dropped by a limit, by another device or by a change of format.
// - Shared copy: one document per item, data/users/<id>/memo/items/<item id>, so two devices writing at the same time cannot overwrite each other.
// - This browser: localStorage 'memo2' and the same list in IndexedDB. Both are merged when the page opens.
// - The older single list (document data/users/<id>/memo and localStorage 'memo') is only read, never written: it stays as it was.
// Item: id, ts (first written), u (last changed), r (term looked up again), del (deleted at), kind note|term|hl|qa, file/doi/fp/title (the paper), page/label/where.
const MEMO_KEEP = 30 * 864e5;
let mem = new Map(), memo = [], memoMode = 'local', memoBusy = false, memoWait = 0, memoSince = 0;
const memoPend = new Set(), memoThere = new Map(), qaOpen = new Set(), memoFull = new Set();
let edit = null, wide = false;   // edit = the memo being rewritten {id, keep: the draft it interrupted}; wide = the field takes the whole panel
const mAt = m => m.u || m.ts || 0;
const mSig = m => mAt(m) + '|' + (m.doi || '') + '|' + (m.fp || '') + '|' + (m.title || '') + (m.gone ? '|x' : '');
// two copies of one item: the later change wins, the first date stays, and a link to the paper known by either side is kept
function mergeItem(a, b) {
  if (!a || !b || a === b) return a || b;
  const [w, l] = mAt(b) > mAt(a) ? [b, a] : [a, b], o = { ...w };
  if (l.ts && (!o.ts || l.ts < o.ts)) { if (!o.u) o.u = o.ts; o.ts = l.ts; }
  if (o.gone) return o;
  if (o.file === l.file || !o.file) for (const k of ['file', 'doi', 'fp', 'title']) if (!o[k] && l[k]) o[k] = l[k];
  if (o.kind === 'note') {   // rewritten here or on another device: every earlier wording is kept
    const was = [...(l.prev || []), ...(o.prev || [])]; if (l.note && l.note !== o.note && !was.some(p => p.note === l.note)) was.push({ note: l.note, t: mAt(l) });
    const seen = new Map(was.map(p => [p.t + '|' + p.note, p])); if (seen.size) o.prev = [...seen.values()].sort((p, q) => p.t - q.t);
  }
  if (o.kind === 'term') {
    const seen = new Map([...(l.prev || []), ...(o.prev || [])].map(p => [p.ja + '|' + p.t, p]));
    if (l.ja && l.ja !== o.ja && ![...seen.values()].some(p => p.ja === l.ja)) seen.set(l.ja + '|' + mAt(l), { ja: l.ja, note: l.note || '', t: mAt(l) });
    if (seen.size) o.prev = [...seen.values()].sort((p, q) => p.t - q.t);
  }
  return o;
}
function memoTake(items) { for (const x of Array.isArray(items) ? items : []) if (x?.id && x.kind) { const { s, ...y } = x; mem.set(y.id, mergeItem(mem.get(y.id), y)); } }
const memoGone = () => [...mem.values()].filter(m => m.del && !m.gone).sort((p, q) => q.del - p.del);
function memoList() { memo = [...mem.values()].filter(m => !m.del).sort((p, q) => (q.r || q.ts) - (p.r || p.ts)); }
function memoStore() {
  memoTake(store.get('memo2', []));   // another tab of this browser may have added something
  memoList(); const all = [...mem.values()], ok = store.set('memo2', all);
  idb.put('memo2', all).then(ok2 => { if (!ok && !ok2 && memoMode !== 'db') toast('この端末に保存できませんでした。「書き出す」で控えを取ってください', '', null, 12000); });
}
function memoSet(...items) {
  for (const x of items) { mem.set(x.id, x); memoPend.add(x.id); }
  memoStore(); memoDraw(); clearTimeout(memoSet.t); memoSet.t = setTimeout(memoFlush, 800);
}
// redraw without disturbing what is being read, edited or picked in the panel
function memoDraw() {
  if (tab === 'card' || $('#mlist select:focus')) { renderBooks(); S.pages?.forEach(drawHL); renderStat(); return; }
  const L = $('#mlist'), y = L.scrollTop; renderMemo(); L.scrollTop = y;
}
const memoDel = items => { const now = Date.now(); memoSet(...items.map(m => ({ ...(mem.get(m.id) || m), del: now, u: now }))); };
const memoBack = items => { const now = Date.now(); memoSet(...items.map(m => ({ ...(mem.get(m.id) || m), del: 0, u: now }))); };
const inTime = (p, ms = 15000) => Promise.race([p, new Promise((_, r) => setTimeout(() => r({ code: 'timeout' }), ms))]);
const memoCol = () => dbx.doc(`data/users/${uid}/memo`).collection('items');
function memoGot(snap) { for (const d of snap.docs) { const x = d.data(); memoThere.set(x.id, mSig(x)); memoTake([x]); } }
async function memoPull() {
  const t0 = Date.now();
  if (memoSince) {   // back from another tab or device: only what was written since (10 minutes of slack for clocks that differ)
    const snap = await inTime(memoCol().where('s', '>', memoSince - 6e5).orderBy('s').limit(500).get());
    if (snap.docs.length < 500) { memoGot(snap); memoSince = t0; return; }
  }
  for (let last = ''; ;) {
    const snap = await inTime(memoCol().where('id', '>', last).orderBy('id').limit(500).get());
    memoGot(snap); if (snap.docs.length < 500) break;
    last = snap.docs[snap.docs.length - 1].data().id;
  }
  const old = await inTime(dbx.doc(`data/users/${uid}/memo`).get());   // the list from before 12/23, also if an older page somewhere still writes to it
  if (old.exists) memoTake(old.data().items);
  memoSince = t0;
}
async function memoLoad() {
  if (memoLoad.on) return; memoLoad.on = true;
  try {
    if (!memoLoad.idb) { memoTake(await idb.get('memo2')); memoLoad.idb = true; }
    if (dbx && uid) { try { await memoPull(); memoMode = 'db'; } catch (e) { console.warn(e); if (!memoSince) memoMode = 'local'; clearTimeout(memoLoad.t); memoLoad.t = setTimeout(memoLoad, 60000); } }
    const now = Date.now();
    for (const m of mem.values()) if (m.del && !m.gone && now - m.del > MEMO_KEEP) mem.set(m.id, { id: m.id, ts: m.ts, u: mAt(m), del: m.del, gone: true, kind: m.kind });   // after 30 days the words go; the mark stays so no device brings them back
    if (memoMode === 'db') for (const m of mem.values()) if (memoThere.get(m.id) !== mSig(m)) memoPend.add(m.id);
    memoLink(false); memoStore(); memoDraw(); memoFlush(); bkSoon();
  } finally { memoLoad.on = false; }
}
async function memoFlush() {
  if (memoMode !== 'db' || memoBusy || !memoPend.size) { renderStat(); return; }
  memoBusy = true; renderStat(); let err = null, changed = false;
  while (memoPend.size && !err) {
    const id = memoPend.values().next().value; memoPend.delete(id);
    try {
      const ref = memoCol().doc(id), snap = await inTime(ref.get());   // read first: the other device may have changed this one
      if (snap.exists) { const was = mSig(mem.get(id)); memoTake([snap.data()]); changed ||= was !== mSig(mem.get(id)); }
      const x = { ...mem.get(id), s: Date.now() }; await inTime(ref.set(x)); memoThere.set(id, mSig(x));
    } catch (e) {
      if (e?.code === 'invalid_argument') { console.warn(e); toast('このメモは大きすぎて共有できません。この端末には残っています', '', null, 8000); }
      else { memoPend.add(id); err = e; }
    }
  }
  memoBusy = false; if (changed) { memoStore(); memoDraw(); }
  clearTimeout(memoFlush.t);
  if (err) {
    console.warn(err); memoWait = Math.min((memoWait || 7500) * 2, 300000); memoFlush.t = setTimeout(memoFlush, memoWait);
    if (err.code === 'quota_exceeded') toast('共有の保存場所がいっぱいです。メモはこの端末に残っています', '', null, 8000);
  } else { memoWait = 0; bkSoon(); }
  renderStat();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && dbx && uid) memoLoad(); });
/* the paper an item belongs to: by DOI or the PDF's fingerprint, so a renamed file keeps its memos; by file name only when nothing better is known */
let ix = { src: undefined };
function paperOf(m) {
  if (ix.src !== shelf) { ix = { src: shelf, doi: new Map(), fp: new Map(), name: new Map() }; for (const x of live()) { if (x.doi) ix.doi.set(x.doi, x); if (x.fp) ix.fp.set(x.fp, x); for (const n of namesOf(x)) ix.name.set(n, ix.name.has(n) ? null : x); } }
  return (m.doi && ix.doi.get(m.doi)) || (m.fp && ix.fp.get(m.fp)) || (!m.doi && !m.fp && m.file && ix.name.get(m.file)) || null;
}
const bookName = m => bookOf(paperOf(m)?.name || m.file);
const isHere = m => !!S.doc && ((m.fp && m.fp === S.fp) || (m.file === S.name && !(m.doi && curPaper()?.doi && m.doi !== curPaper().doi)));
function memoLink(save = true) {   // fill in the DOI, fingerprint and title once the shelf knows them
  const out = [];
  for (const m of mem.values()) {
    if (m.gone || !m.file || (m.doi && m.fp && m.title)) continue;
    const x = paperOf(m); if (!x) continue;
    const add = {}; if (!m.doi && x.doi) add.doi = x.doi; if (!m.title && x.title) add.title = x.title;
    if (!m.fp && x.fp && namesOf(x).length === 1 && namesOf(x)[0] === m.file) add.fp = x.fp;   // with several files under one paper, which PDF it was is not known
    if (Object.keys(add).length) out.push({ ...m, ...add });
  }
  if (!out.length) return;
  if (save) memoSet(...out); else for (const m of out) { mem.set(m.id, m); memoPend.add(m.id); }
}
function memoItem(x) {
  const now = Date.now(), p = curPaper(), has = !!S.doc;
  const m = { id: now.toString(36) + Math.random().toString(36).slice(2, 8), ts: now, u: now, file: has ? S.name : '', doi: p?.doi || '', fp: has ? S.fp || '' : '', title: p?.title || '',
    label: x.page != null ? label(x.page) : '', where: x.where || (x.page != null ? where(x.page) : ''), page: x.page ?? null, kind: x.kind, en: x.en || '', ja: x.ja || '', note: x.note || '' };
  if (x.rects) m.rects = x.rects; if (x.src) m.src = x.src;
  return m;
}
function paperPick(m) {   // an item written with no paper open can be given one later
  const s = el('select', 'mp'); s.setAttribute('aria-label', 'このメモの論文'); s.append(el('option', '', '論文：不明'));
  const L = live(); for (const x of L) s.append(el('option', '', x.title || x.name));
  s.onchange = () => { const x = L[s.selectedIndex - 1]; s.blur(); if (x) memoSet({ ...(mem.get(m.id) || m), file: x.name || '', doi: x.doi || '', fp: x.fp || '', title: x.title || '', u: Date.now() }); };
  return s;
}
/* questions to Claude are kept as they are asked; the answer joins the same item when it has arrived */
function memoAsk(pop, q) {
  const old = pop.unsaid && mem.get(pop.unsaid); pop.unsaid = null;
  const page = pop.sel?.page ?? null, m = old && !old.del ? { ...old, note: q, u: Date.now() } : memoItem({ kind: 'qa', note: q, page, where: pop.where, src: (pop.sel?.text || '').slice(0, 4000) });
  memoSet(m);
  if (!store.get('qaTold', false)) { store.set('qaTold', true); toast('質問と答えは、これからメモに残ります', '', null, 6000); }
  return m.id;
}
function memoAnswer(pop, id, a) {
  const m = mem.get(id); if (!m) return;
  if (a) memoSet({ ...m, ans: a, u: Date.now() }); else pop.unsaid = id;   // sent again after a failure: the same item, not a second one
}
/* ---------- memo as text: for 書き出す and the copy in Google Drive ---------- */
const stamp = ts => { const d = new Date(ts), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
function memoText(list, head) {
  const by = new Map(), out = [`# ${head}`, '', `${stamp(Date.now())} 時点・${list.length}件`];
  for (const m of list) { const k = paperOf(m)?.key || m.doi || m.fp || m.file || ''; if (!by.has(k)) by.set(k, []); by.get(k).push(m); }
  const one = t => String(t || '').replace(/\s*\n\s*/g, ' ');
  for (const [k, L] of by) {
    const m0 = L[0], x = paperOf(m0);
    out.push('', `## ${k ? x?.title || m0.title || m0.file.replace(/\.pdf$/i, '') : '論文の指定なし'}`, '');
    const files = [...new Set(L.map(m => m.file).filter(Boolean))], doi = L.find(m => m.doi)?.doi; if (files.length) out.push(`ファイル: ${files.join(' / ')}${doi ? `　DOI: ${doi}` : ''}`, '');
    for (const m of [...L].sort((p, q) => p.ts - q.ts)) {
      const tail = `（${[m.where || '', stamp(m.ts)].filter(Boolean).join('、')}）`;
      if (m.kind === 'term') out.push(`- 用語: **${one(m.en)}** — ${one(m.ja)}${m.note ? '：' + one(m.note) : ''}${tail}`);
      else if (m.kind === 'hl') out.push(`- 線を引いた本文: ${one(m.note)}${tail}`);
      else if (m.kind === 'qa') { out.push(`- 質問: ${one(m.note)}${tail}`); if (m.src) out.push(`  - 選んだ本文: ${one(m.src)}`); if (m.ans) out.push(`  - Claude の答え: ${m.ans.replace(/\n/g, '\n    ')}`); }
      else out.push(`- 自分のメモ: ${m.note.replace(/\n/g, '\n  ')}${tail}`);
    }
  }
  const terms = list.filter(m => m.kind === 'term' && m.en).sort((a, b) => a.en.localeCompare(b.en)), c = t => one(t).replace(/\|/g, '\\|');
  if (terms.length) out.push('', '## 訳語表', '', '| 英語 | 日本語 |', '|---|---|', ...terms.map(m => `| ${c(m.en)} | ${c(m.ja)} |`));
  return out.join('\n');
}
/* ---------- a copy in the reader's own Google Drive (claude.ai copy only) ---------- */
// The first press asks for permission; after that, at most once a day and only when something changed. Each copy is a new pair of private files:
// .md to read without Bookup, .json to restore from. Nothing in Drive is changed or deleted.
let mcp = null, bk = null, bkBusy = false;
const bkDoc = () => dbx.doc(`data/users/${uid}/backup`);
const bkSig = () => mem.size + '|' + [...mem.values()].reduce((a, m) => Math.max(a, mAt(m)), 0);
async function bkLoad() {
  if (!dbx || !uid) return;
  try { mcp = await claude.use('mcp'); if (!mcp) return; const s = await inTime(bkDoc().get()); bk = s.exists ? s.data() : {}; } catch (e) { console.warn(e); mcp = null; }
  bkStat(); bkSoon();
}
function bkStat() {
  const b = $('#mbk'); if (!b) return; b.hidden = !mcp || !bk; if (b.hidden) return; b.disabled = bkBusy;
  const d = bk.last && new Date(bk.last); b.textContent = bkBusy ? '控えを保存中…' : bk.err ? '控えを取れませんでした' : bk.on && d ? `控え ${d.getMonth() + 1}/${d.getDate()}` : 'Driveに控え';
  b.title = bk.on ? 'Google Drive の「Bookup 控え」に、変更があった日に1回保存します。押すと今すぐ保存します' : 'Google Drive に、メモの控えを保存します（以後は自動）';
}
function bkSoon() { clearTimeout(bkSoon.t); if (mcp && bk?.on && memoMode === 'db' && Date.now() - (bk.last || 0) > 20 * 36e5) bkSoon.t = setTimeout(() => backup(false), 30000); }
async function backup(byHand) {
  if (!mcp || !bk || bkBusy) return;
  if (memoMode !== 'db' || memoPend.size || memoBusy) { if (byHand) toast('メモの共有が終わってから、もう一度押してください'); return; }
  bkBusy = true; bkStat();
  try {
    const s = await inTime(bkDoc().get()); if (s.exists) bk = s.data();   // the other device may have made today's copy
    if (!byHand && (!bk.on || Date.now() - (bk.last || 0) < 20 * 36e5 || bk.sig === bkSig())) return;
    const sig = bkSig(), day = stamp(Date.now()).replace(':', '');
    const put = async input => { const r = await mcp.callTool('Google Drive', 'create_file', input); const f = r.payload; if (!f?.id) throw { code: 'no_id' }; return f.id; };
    const folder = async () => put({ title: 'Bookup 控え', contentMimeType: 'application/vnd.google-apps.folder' });
    if (!bk.folder) bk = { ...bk, folder: await folder() };
    const files = [[`Bookupメモ ${day}.md`, 'text/markdown', memoText(memo, 'メモの控え（Bookup）')], [`Bookupメモ ${day}.json`, 'application/json', JSON.stringify({ app: 'Bookup', format: 1, at: Date.now(), items: [...mem.values()] })]];
    const send = async () => { for (const [title, type, text] of files) await put({ title, contentMimeType: type, textContent: text, parentId: bk.folder, disableConversionToGoogleType: true }); };
    try { await send(); } catch (e) { if (!(byHand && e?.code === 'tool_error')) throw e; bk = { ...bk, folder: await folder() }; await send(); }   // the folder was removed in Drive
    bk = { on: true, folder: bk.folder, last: Date.now(), sig }; await inTime(bkDoc().set(bk));
    if (byHand) toast('Google Drive の「Bookup 控え」に保存しました。これからは自動で保存します', '', null, 6000);
  } catch (e) {
    console.warn(e); bk = { ...bk, err: true };
    if (byHand) toast(['server_not_connected', 'needs_reauth', 'selection_required'].includes(e?.code) ? 'claude.ai の設定で Google Drive をつないでください' : ['approval_required', 'not_in_manifest', 'consent_required'].includes(e?.code) ? 'Google Drive への保存が許可されていません' : '控えを保存できませんでした。メモ自体は残っています', '', null, 8000);
  } finally { bkBusy = false; bkStat(); }
}
$('#mbk').onclick = () => backup(true);
memoTake(store.get('memo', [])); memoTake(store.get('memo2', [])); memoList();   // what this browser has is there from the first moment

// a book = the PDF file name without chapter/part suffixes, so Goodman_ch04.pdf and Goodman_ch07_1.pdf are one book
const bookOf = f => (f || '').replace(/\.pdf$/i, '').replace(/[_\s-]*(ch(apter)?\s*\d+|appendix\s*\w*|front|index|bibliography)(\(.*?\))?([_\s-]*\d+)?$/i, '').replace(/[_\s-]+$/, '') || (f || '');
let mBook = store.get('mbook', '');   // '' = the book that is open, '*' = all books
$('#mbook').addEventListener('change', e => { mBook = e.target.value; if (mBook !== '!del') store.set('mbook', mBook); renderMemo(); });
const curBook = () => S.name ? bookOf(S.name) : '';
const viewBook = () => mBook || curBook() || '*';   // also '?' = no paper known, '!del' = deleted in the last 30 days
const viewList = () => { const b = viewBook(); if (b === '!del') return memoGone(); return b === '*' ? memo : b === '?' ? memo.filter(m => !m.file) : memo.filter(m => bookName(m) === b); };
function memoAdd(x) {
  const item = memoItem(x);
  if (item.kind === 'term') {
    const old = memo.find(m => m.kind === 'term' && m.en.toLowerCase() === item.en.toLowerCase() && bookName(m) === bookName(item));
    if (old) {   // looked up again: the day it was first noted stays, and a replaced translation is kept in prev
      const now = Date.now(), y = { ...old, ja: item.ja || old.ja, note: item.note || old.note, r: now, u: now };
      if (old.ja && old.ja !== y.ja) y.prev = [...(old.prev || []), { ja: old.ja, note: old.note, t: old.u || old.ts }];
      memoSet(y); toast('訳語表のその語を更新しました'); pokeMemo(); return;
    }
  }
  memoSet(item);
  toast(item.kind === 'hl' ? '線を引きました（メモにも残ります）' : `メモに足しました（${memo.length}件）`, '取り消す', () => memoDel([item]));
  pokeMemo();
}
/* ---------- highlighter: a marker line over the selected words, kept with the memo (per book, saved like the memo) ---------- */
function selRects(sel) {   // the selected words as rects in page fractions, merged per line, other column left out
  const r = sel.range, out = [];
  for (const pg of S.pages) {
    if (!pg.divs) continue;
    const pr = pg.el.getBoundingClientRect(); let rs = [];
    for (const d of pg.divs) {
      if (!r.intersectsNode(d) || d.classList.contains('nosel')) continue;
      const tn = d.firstChild; if (!tn || tn.nodeType !== 3) continue;
      const sub = document.createRange(); sub.selectNodeContents(tn);
      if (d.contains(r.startContainer) && r.startContainer.nodeType === 3) sub.setStart(tn, r.startOffset);
      if (d.contains(r.endContainer) && r.endContainer.nodeType === 3) sub.setEnd(tn, r.endOffset);
      for (const q of sub.getClientRects()) { const l = Math.max(q.left, pr.left), rr = Math.min(q.right, pr.right); if (rr - l > 1 && q.height > 1) rs.push({ l, t: q.top, r: rr, b: q.bottom }); }   // never past the page edge
    }
    // words of one printed line can sit a fraction of a pixel higher or lower (curved photo pages), so group by line first, then merge left to right
    const hs = rs.map(q => q.b - q.t).sort((a, b) => a - b), hm = hs[hs.length >> 1] || 0;
    rs = rs.filter(q => q.b - q.t <= hm * 2.5);   // tall boxes are OCR junk over figures
    rs.sort((a, b) => (a.t + a.b) - (b.t + b.b));
    const lines = [];
    for (const q of rs) { const c = (q.t + q.b) / 2, h = q.b - q.t, L = lines[lines.length - 1]; if (L && Math.abs(c - L.c) < Math.min(h, L.h) * 0.5) L.q.push(q); else lines.push({ c, h, q: [q] }); }
    const m = [];
    for (const L of lines) { L.q.sort((a, b) => a.l - b.l); let p = null; for (const q of L.q) { const h = q.b - q.t; if (p && q.l - p.r < h * 1.2) { p.r = Math.max(p.r, q.r); p.t = Math.min(p.t, q.t); p.b = Math.max(p.b, q.b); } else m.push(p = { ...q }); } }
    for (const q of m) out.push([pg.i, +((q.l - pr.left) / pr.width).toFixed(4), +((q.t - pr.top) / pr.height).toFixed(4), +((q.r - q.l) / pr.width).toFixed(4), +((q.b - q.t) / pr.height).toFixed(4)]);
  }
  return out;
}
function hlHits(rects) {   // highlights of this PDF that overlap these rects
  return memo.filter(m => m.kind === 'hl' && isHere(m) && m.rects?.some(a => rects.some(b => a[0] === b[0] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3] && a[2] < b[2] + b[4] && b[2] < a[2] + a[4])));
}
function toggleHL() {
  const sel = S.sel; if (!sel || sel.box || !sel.text) return;
  const rects = selRects(sel); if (!rects.length) return;
  const hits = hlHits(rects);
  if (hits.length) { memoDel(hits); toast('線を消しました', '元に戻す', () => memoBack(hits)); }
  else memoAdd({ kind: 'hl', note: sel.text, page: rects[0][0], rects });
  clearSel();
}
function drawHL(pg) {
  if (!pg?.el) return;
  pg.el.querySelectorAll('.hlm').forEach(x => x.remove());
  if (!pg.state) return;
  for (const m of memo) if (m.kind === 'hl' && isHere(m) && m.rects) for (const [i, x, y, w, h] of m.rects) if (i === pg.i) {
    const b = el('div', 'hlm'); Object.assign(b.style, { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' }); pg.el.append(b);
  }
}
function addSelToMemo() {
  const sel = S.sel; if (!sel || sel.box || !sel.text) return;
  const pop = S.pops.find(p => p.sel === sel && p.mode === 'word' && p.out);
  memoAdd({ kind: 'term', en: sel.text, ja: pop ? (pop.out['訳'].split('\n')[0] || '') : '', note: pop ? (pop.out['訳'].split('\n').slice(1).join(' ').trim()) : '', page: sel.page });
  hideChip();
}
let tab = 'memo';
$$('#memo .tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; wide = false; $$('#memo .tabs button').forEach(x => x.setAttribute('aria-selected', x === b)); placeMemo(); renderMemo(); });
function renderBooks() {
  const sel = $('#mbook'); if (!sel) return;
  const books = [...new Set(memo.map(bookName).filter(Boolean))], cur = curBook();
  if (cur && !books.includes(cur)) books.unshift(cur);
  sel.textContent = '';
  const opt = (v, t) => { const o = el('option', '', t); o.value = v; sel.append(o); };
  if (cur) opt('', 'この本：' + cur);
  for (const b of books) if (b !== cur) opt(b, b);
  opt('*', 'すべての本');
  if (memo.some(m => !m.file)) opt('?', '論文の指定なし');
  const gone = memoGone().length; if (gone) opt('!del', `消したもの（30日以内・${gone}件）`);
  if (/^(\?|!del)$/.test(mBook) && ![...sel.options].some(o => o.value === mBook)) mBook = '';
  sel.value = mBook && [...sel.options].some(o => o.value === mBook) ? mBook : (cur ? '' : '*');
}
function renderMemo() {
  renderBooks(); S.pages?.forEach(drawHL);
  $('#memo').classList.toggle('card', tab === 'card');
  if (tab === 'card') { renderCard(); renderStat(); return; }
  const vb = viewBook(), bin = vb === '!del', all = vb === '*' || bin, list = viewList();
  const L = $('#mlist'); L.textContent = '';
  if (tab === 'gloss') {
    const terms = list.filter(m => m.kind === 'term' && m.en).sort((a, b) => a.en.localeCompare(b.en, 'en', { sensitivity: 'base' }));
    if (!terms.length) { L.append(el('p', 'meta', coarse() ? '訳の小窓の用語の ＋ や、1〜3語を選んで「メモ」を押すと、ここに訳語がたまります。' : '訳の小窓の用語の ＋ や、1〜3語を選んで N で、ここに訳語がたまります。')); }
    else { const t = el('table'); t.id = 'gl'; for (const m of terms) { const r = t.insertRow(); r.insertCell().textContent = m.en; r.insertCell().textContent = m.ja; } L.append(t); }
  } else {
    if (!list.length) L.append(el('p', 'meta', coarse() ? 'まだメモはありません。下の欄に書くか、語を選んで下の「メモ」を押してください。' : 'まだメモはありません。下の欄に書くか、語を選んで N を押してください。'));
    for (const m of list) {
      const d = el('div', 'mi' + (m.kind === 'hl' ? ' hl' : ''));
      const t = m.kind === 'term' ? `${m.en} — ${m.ja || '（訳語なし）'}` : m.kind === 'qa' ? '質問：' + m.note : m.note;
      const w = el('div', 't' + (/^(note|qa)$/.test(m.kind) ? ' own' : ''), t); d.append(w);
      if (edit?.id === m.id) d.classList.add('now');
      const s = el('div', 's'); if (m.kind === 'term' && m.note) s.append(document.createTextNode(m.note + ' · '));
      if (all && m.file) s.append(document.createTextNode(bookName(m) + ' · '));
      if (m.where) { if (isHere(m) && m.page != null && S.pages[m.page]) { const b = el('button', '', m.where); b.onclick = () => S.pages[m.page].el.scrollIntoView({ block: 'start', behavior: 'smooth' }); s.append(b); } else s.append(document.createTextNode(m.where)); }
      else if (m.file && m.kind !== 'term') s.append(document.createTextNode('自分のメモ'));
      if (!m.file && !bin) s.append(paperPick(m));
      d.append(s);
      if (m.kind === 'qa' && m.ans) {   // Claude's words stay folded and labelled, apart from the reader's own
        const b = el('button', '', ''), v = el('div', 'ans'); if (s.firstChild) s.append(document.createTextNode(' · ')); s.append(b);
        const show = on => { v.hidden = !on; b.textContent = on ? '答えを閉じる' : 'Claudeの答え'; b.setAttribute('aria-expanded', on); if (on && !v.firstChild) for (const para of m.ans.split(/\n{2,}/)) { const p = el('p', 'qap'); rich(p, para); v.append(p); } on ? qaOpen.add(m.id) : qaOpen.delete(m.id); };
        b.onclick = () => show(v.hidden); show(qaOpen.has(m.id)); d.append(v);
      }
      if (m.kind !== 'term') {   // long ones show four lines; the whole text is a press away
        const b = el('button', 'more', ''); b.hidden = true; b.dataset.sep = s.firstChild ? ' · ' : ''; const show = on => { w.classList.toggle('cl', !on); b.textContent = on ? 'たたむ' : '続きを読む'; b.setAttribute('aria-expanded', on); on ? memoFull.add(m.id) : memoFull.delete(m.id); };
        b.onclick = () => show(w.classList.contains('cl')); show(memoFull.has(m.id)); const g = el('span'); g.append(b); s.append(g);
      }
      if (m.kind === 'note' && m.prev?.length) {
        const b = el('button', '', '直す前の文'), v = el('div', 'was', m.prev.map(p => p.note).join('\n――\n')); v.hidden = true; b.setAttribute('aria-expanded', 'false');
        b.onclick = () => { v.hidden = !v.hidden; b.textContent = v.hidden ? '直す前の文' : '直す前の文を閉じる'; b.setAttribute('aria-expanded', !v.hidden); }; if (s.textContent) s.append(document.createTextNode(' · ')); s.append(b); d.append(v);
      }
      if (m.kind === 'note' && !bin) {
        w.classList.add('ed'); w.tabIndex = 0; w.setAttribute('role', 'button'); w.title = '押すと直せます';
        w.onclick = () => { const q = getSelection(); if (q.toString() && w.contains(q.anchorNode)) return; editMemo(m.id); };   // words being selected are not an edit
        w.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); editMemo(m.id); } };
      }
      if (bin) { const b = el('button', '', '元に戻す'); b.onclick = () => memoBack([m]); s.append(document.createTextNode(' · '), b); L.append(d); continue; }
      const del = el('button', 'ib del'); del.innerHTML = ICON.x; del.setAttribute('aria-label', '消す'); del.onclick = () => { memoDel([m]); toast('消しました（30日間は元に戻せます）', '元に戻す', () => memoBack([m])); };
      d.append(del); L.append(d);
    }
  }
  memoFold(); renderStat(); $('#mtabl').textContent = coarse() ? `メモ ${memo.length}件` : `メモ ${memo.length}件 · M で開く`;
}
function renderStat() {
  $('#mstat').textContent = `${viewList().length}件 · ` + (memoMode !== 'db' ? (IN_CLAUDE ? '共有待ち（この端末に保存済み）' : 'このブラウザに保存') : memoBusy ? '保存中…' : memoPend.size ? `共有待ち ${memoPend.size}件` : '自動保存');
  bkStat();
}
/* ---------- the writing field ---------- */
// It grows with the text; 広げる turns the panel into a writing surface. What is half written is kept in this browser per paper, so closing the page or opening another paper loses nothing.
function memoFold() {   // show 続きを読む only where something is hidden; measured in one pass, again when the width changes
  const all = $$('#mlist .mi .more').map(b => { const w = b.closest('.mi').querySelector('.t'); return [b, !w.classList.contains('cl') || w.scrollHeight > w.clientHeight + 2]; });
  for (const [b, on] of all) { b.hidden = !on; const g = b.parentNode; if (g.firstChild !== b) g.firstChild.remove(); if (on && b.dataset.sep) g.prepend(b.dataset.sep); }
}
const field = $('#min'), draftKey = () => (S.doc ? S.fp || S.name : '');
let draftAt = '';
function draftSave() {
  const all = store.get('draft', {}), t = field.value;
  if (t.trim() || edit) all[draftAt] = { t, id: edit?.id || '', keep: edit?.keep || '', ts: Date.now() }; else delete all[draftAt];
  store.set('draft', all);
}
function draftShow() {
  const d = store.get('draft', {})[draftAt]; edit = d?.id ? { id: d.id, keep: d.keep || '' } : null; field.value = d?.t || ''; memoFit();
}
function draftTurn() {   // another paper was opened: its own draft comes up; words typed before any paper was open go along with it
  const k = draftKey(); if (k === draftAt) return;
  const all = store.get('draft', {}), carry = !draftAt && field.value.trim() && !all[k];
  if (carry) { all[k] = all['']; delete all['']; store.set('draft', all); }
  draftAt = k; if (!carry) draftShow();
}
function memoWide(on) { wide = on; placeMemo(); }
function memoFit() {
  const m = $('#memo'), t = field.value, touch = coarse(), on = document.activeElement === field;
  const W = innerWidth, H = innerHeight, vh = visualViewport?.height || H, side = touch && on && W > H && H < 500;
  m.classList.toggle('wide', wide); m.classList.toggle('wr', side);
  $('#medit').hidden = !edit; $('#mwrite').hidden = !(t.trim() || edit || wide);
  $('#madd').textContent = edit ? '直す' : '追加'; $('#madd').disabled = !t.trim();
  $('#mwide').textContent = wide ? '小さく戻す' : '広げる';
  $('#mhint').textContent = touch ? '' : wide ? (/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl') + '＋Enterで' + (edit ? '直す' : '追加') : 'Shift＋Enterで改行';
  // the room above the keyboard: known when the browser reports it, otherwise a careful guess
  const room = touch && on ? (vh < H - 80 ? vh : side ? 196 : H * .55) : 0, top = side ? 8 : 64;
  m.style.height = wide && room ? Math.max(150, room - top - 8) + 'px' : '';
  if (wide) { field.style.height = field.style.overflow = ''; return; }
  const y = field.scrollTop, L = parseFloat(getComputedStyle(field).lineHeight) || 22, lines = side ? Math.max(2, Math.min(8, Math.floor((room - 90) / L))) : touch ? 6 : 8;
  field.style.height = '0'; const h = field.scrollHeight, max = Math.round(lines * L + 10);
  field.style.height = Math.max(32, Math.min(h, max)) + 'px'; field.style.overflow = h > max ? 'auto' : 'hidden'; field.scrollTop = y;
  $('#mwide').hidden = h < L * 2 + 8;
}
function memoWrite() {   // 追加 or 直す
  const t = field.value.trim(); if (!t) return;
  const was = edit; edit = null; field.value = was ? was.keep : ''; draftSave();
  if (!was) memoAdd({ kind: 'note', note: t, page: S.doc ? S.cur : null });
  else if (!rewrite(was.id, t)) memoAdd({ kind: 'note', note: t, page: S.doc ? S.cur : null });   // it was deleted meanwhile: the words are kept as a new one
  if (wide) memoWide(false); else memoFit();
}
function rewrite(id, t) {   // the date, the page and the paper stay; the earlier wording goes to prev
  const old = mem.get(id); if (!old || old.del) return false;
  if (old.note === t) { memoDraw(); return true; }
  const now = Date.now(); memoSet({ ...old, note: t, prev: [...(old.prev || []), { note: old.note, t: mAt(old) }], u: now });
  toast('メモを直しました', '元に戻す', () => rewrite(id, old.note)); return true;
}
function editMemo(id) {
  const m = mem.get(id); if (!m || m.del) return;
  if (edit?.id === id) { field.focus({ preventScroll: true }); return; }
  if (edit) { const t = field.value.trim(), p = edit; field.value = p.keep; edit = null; if (t) rewrite(p.id, t); }   // moving on to another one keeps what was changed
  edit = { id, keep: field.value }; field.value = m.note; draftSave(); memoDraw();
  field.focus({ preventScroll: true }); field.setSelectionRange(m.note.length, m.note.length);
  memoWide(wide || m.note.length > 120);
}
$('#mstop').onclick = () => { field.value = edit?.keep || ''; edit = null; draftSave(); memoWide(false); memoDraw(); };
$('#mwide').onclick = () => { memoWide(!wide); field.focus({ preventScroll: true }); };
$('#madd').onclick = memoWrite;
for (const b of ['#madd', '#mwide', '#mstop']) $(b).addEventListener('mousedown', e => e.preventDefault());   // the keyboard stays up, so the button does not move from under the finger
field.addEventListener('input', () => { draftSave(); memoFit(); });
field.addEventListener('focus', memoFit); field.addEventListener('blur', () => setTimeout(memoFit));
visualViewport?.addEventListener('resize', memoFit);
field.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
  if (e.metaKey || e.ctrlKey || (!e.shiftKey && !wide && !coarse())) { e.preventDefault(); memoWrite(); }   // on a touch keyboard, and on the wide surface, Enter is a new line
});
$('#mexp').onclick = async () => {
  const vb = ['*', '?', '!del'].includes(viewBook()) ? '*' : viewBook();
  const md = memoText(viewList(), 'メモ（Bookup' + (vb === '*' ? '' : '：' + vb) + '）');
  if (dl) { try { await dl.save({ filename: `bookup-memo${vb === '*' ? '' : '-' + vb.replace(/[\\/:*?"<>|]+/g, '_')}.md`, data: md }); return; } catch {} }
  navigator.clipboard?.writeText(md).then(() => toast('Markdownをコピーしました'), () => toast('書き出せませんでした'));
};
function placeMemo() {
  const m = $('#memo'), W = innerWidth, side = wide && tab !== 'card', w = tab === 'card' ? 380 : side ? 440 : 300;
  if (W >= 1540) { const margin = (W - Math.min(S.cssW || 880, 880)) / 2; m.style.right = Math.max(16, (margin - (side ? 300 : w)) / 2) + 'px'; }
  else m.style.right = '16px';
  if (W < 900) { m.style.width = 'auto'; m.style.left = side && W > innerHeight && W >= 600 ? '46%' : '12px'; m.style.right = '12px'; } else { m.style.width = w + 'px'; m.style.left = ''; }   // on its side, the paper stays in view on the left
  memoFit(); if (m.classList.contains('open')) memoFold();
}
function memoOpen(on) {
  const m = $('#memo'); on = on ?? !m.classList.contains('open');
  m.classList.toggle('open', on); $('#mtab').classList.toggle('on', !on && memo.length > 0 && innerWidth < 1540);
  if (on) { placeMemo(); renderMemo(); pokeMemo(); if (memo.some(x => x.kind === 'note') && !store.get('growTold', false)) { store.set('growTold', true); toast(coarse() ? 'メモは押すと直せます' : 'メモ欄がのびるようになりました。書いたメモは押すと直せます', '', null, 6000); } }
}
function pokeMemo() { clearTimeout(pokeMemo.t); if (matchMedia('(hover:none)').matches) return; if (tab !== 'card' && innerWidth < 1540 && $('#memo').classList.contains('open')) pokeMemo.t = setTimeout(() => { if (!$('#memo').matches(':hover,:focus-within') && !field.value.trim()) memoOpen(false); else pokeMemo(); }, 30000); }
$('#memo').addEventListener('pointerdown', pokeMemo); $('#memo').addEventListener('input', pokeMemo);
$('#memoBtn').onclick = () => memoOpen(); $('#mclose').onclick = () => memoOpen(false); $('#mtab').onclick = () => memoOpen(true);
draftShow(); renderMemo();

/* ---------- key-point card: one per paper, in the reader's own four parts ---------- */
// Claude drafts it from the paper's text, the reader can rewrite any part, and it follows the paper to every device (db, like the shelf).
const KP = [['bg', '背景'], ['idea', '概説'], ['shown', '示したこと'], ['pos', '位置付け']];
let cards = store.get('cards', []), cardMode = 'local', cardDirty = false, cardSaving = null, gen = null;   // gen = the draft being written now
const mergeCards = (a, b) => { const m = new Map(); for (const c of [...a, ...b]) if (c?.key && c.s && !(m.get(c.key)?.ts >= c.ts)) m.set(c.key, c); return [...m.values()].sort((p, q) => q.ts - p.ts); };
// a paper's key can change when its DOI is found later, so the card is matched the same way as the shelf
const cardOf = x => cards.filter(c => c.key === keyOf(x) || (c.doi && c.doi === x.doi) || (c.fp && c.fp === x.fp) ||
  (namesOf(x).some(n => c.names?.includes(n)) && !(c.doi && x.doi) && !(c.fp && x.fp))).sort((p, q) => q.ts - p.ts)[0] || null;
const curPaper = () => (S.key && live().find(x => keyOf(x) === S.key)) || null;
async function cardsPull() {
  const snap = await Promise.race([dbx.doc(`data/users/${uid}/cards`).get(), new Promise((_, r) => setTimeout(() => r({ code: 'timeout' }), 10000))]);
  const items = snap.exists ? snap.data().items : null;
  if (Array.isArray(items)) cards = mergeCards(items, cards);
  store.set('cards', cards); return Array.isArray(items) ? items : [];
}
async function cardsLoad() {
  if (dbx && uid) {
    try { const there = await cardsPull(); cardMode = 'db'; if (cards.some(c => !there.some(t => t.key === c.key && t.ts >= c.ts))) { cardDirty = true; flushCards(); } }
    catch { cardMode = 'local'; }
  }
  if (tab === 'card' && !$('#mlist textarea')) renderMemo();
  renderShelf();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && dbx && uid) cardsLoad(); });   // a card written on the other device shows up when this one is looked at again
function cardSave(x, s) {
  const c = { key: keyOf(x), doi: x.doi || '', fp: x.fp || '', names: namesOf(x), s, ts: Date.now() };
  cards = mergeCards([c], cards); store.set('cards', cards); cardDirty = true; flushCards();
}
async function flushCards() {
  if (cardMode !== 'db' || cardSaving || !cardDirty) return;
  cardDirty = false;
  cardSaving = (async () => { await cardsPull(); await dbx.doc(`data/users/${uid}/cards`).set({ items: cards.map(c => ({ ...c })) }); })()   // read first: the other device may have written a card since
    .catch(e => { cardDirty = true; console.warn(e); toast(e?.code === 'quota_exceeded' ? '保存できる量がいっぱいです。要点はこの端末にだけ残ります' : '要点を共有できませんでした。この端末には残っています', 'もう一度', flushCards, 8000); });
  const p = cardSaving; await p; cardSaving = null;
  if (cardDirty && !flushCards.again) { flushCards.again = true; setTimeout(() => { flushCards.again = false; flushCards(); }, 15000); }
}
// the paper's text up to the reference list; a very long one keeps its opening and its end, where the claims are
async function paperText() {
  const n = S.doc.numPages, t = (await assemble(0, n)).text, CAP = 70000;
  let cut = -1; for (const m of t.matchAll(/\s(REFERENCES|References|Bibliography|参考文献)\s/g)) if (m.index > t.length * 0.4) { cut = m.index; break; }
  const b = (cut > 0 ? t.slice(0, cut) : t).trim();
  return b.length > CAP ? b.slice(0, 50000) + '\n…（中略）…\n' + b.slice(-20000) : b;
}
function cardPrompt(x, text) {
  return ['あなたは、英語の論文を読む日本の学生を助けるチューターです。下の論文を、研究室で人に説明できるように4つに分けてまとめてください。',
    `題名: ${x.title || S.title || x.name}`,
    '本文はPDFから取り出した文字なので、欠けや乱れがあり得ます。[式] は数式があった場所です。',
    '', '[論文の本文]\n<<<' + text + '>>>', ...abbrLines([text], 40), '',
    '次の見出し行で区切って、日本語で書いてください。各項目は2〜3文、平易な言葉で。前置き・締めの言葉・Markdownの記号（** や #）は書かないこと。数式が要るときだけ $...$ のLaTeXで。本文から読み取れないことは書かないこと。',
    '@@背景\nそれまで何ができなくて、何が困っていたのか。',
    '@@概説\nこの論文の考え方。要旨の訳ではなく、どういう発想でその困りごとを解くのかを、仕組みがわかるように。',
    '@@示したこと\n実験や計算で実際に確かめられたこと。数値は一番大事なものを1つか2つだけ。',
    '@@位置付け\n前の研究と比べて何が新しいのか、何に役立つのか、まだ残っている限界。'].join('\n');
}
function parseCard(text) {
  const s = {}; let cur = null;
  for (const line of fixAbbr(text).split('\n')) {
    const m = /^\s*@@\s*(.+?)\s*$/.exec(line);
    if (m) { cur = KP.find(k => m[1].includes(k[1]))?.[0] || null; continue; }
    if (cur) s[cur] = (s[cur] ? s[cur] + '\n' : '') + line;
  }
  for (const k in s) s[k] = s[k].replace(/\*\*/g, '').trim();
  return s;
}
// edit(key, text) makes each part rewritable: press the words, change them, press elsewhere
function fillCard(box, s, edit) {
  box.textContent = '';
  for (const [k, name] of KP) {
    if (!s[k] && !edit) continue;
    box.append(el('div', 'kh', name));
    const show = v => {
      const p = el('div', 'kp'); if (v) rich(p, v); else { p.textContent = '（まだありません）'; p.classList.add('no'); }
      if (!edit) return p;
      p.classList.add('ed'); p.tabIndex = 0; p.setAttribute('role', 'button'); p.setAttribute('aria-label', `${name}を直す`); p.title = '押すと直せます';
      const open = () => {
        if (getSelection().toString() && p.contains(getSelection().anchorNode)) return;   // the words are being selected, not edited
        const t = el('textarea', 'ke'); t.value = v; t.setAttribute('aria-label', name); t.style.height = p.offsetHeight + 12 + 'px';
        const fit = () => { if (t.scrollHeight > t.offsetHeight) t.style.height = t.scrollHeight + 2 + 'px'; };
        t.oninput = fit; t.onblur = () => { v = t.value.trim(); edit(k, v); t.replaceWith(show(v)); };
        p.replaceWith(t); t.focus({ preventScroll: true }); fit();
      };
      p.onclick = open; p.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); open(); } };
      return p;
    };
    box.append(show(s[k] || ''));
  }
}
function renderCard() {
  const L = $('#mlist'), x = curPaper(); L.textContent = '';
  if (!S.doc) { L.append(el('p', 'meta', '論文を開くと、ここに要点をまとめられます。')); return; }
  if (!x) { L.append(el('p', 'meta', '論文を読み込んでいます…')); return; }
  const c = cardOf(x), box = el('div', 'kc');
  if (gen && gen.key === keyOf(x)) {
    gen.box = box; L.append(box); drawGen();
    const f = el('div', 'kf'), b = el('button', '', '止める'); b.onclick = () => gen?.ctl.abort(); f.append(el('span', '', '論文を読んでいます…'), b); L.append(f); return;
  }
  if (!c) {
    if (cardErr.key === keyOf(x)) L.append(errBox());
    L.append(el('p', 'meta', '背景・概説・示したこと・位置付けの4つにまとめます。あとから自分の言葉に直せます。'));
    const b = el('button', 'btn pri', '要点をまとめる'); b.disabled = !samp || !!gen; b.onclick = () => makeCard(x); L.append(b);
    L.append(el('p', 'meta', samp ? '論文の本文を Claude に送ります。' : 'この画面では Claude を呼べません。')); return;
  }
  if (cardErr.key === keyOf(x)) L.append(errBox());
  fillCard(box, c.s, (k, v) => { const now = cardOf(x) || c; if ((now.s[k] || '') !== v) cardSave(x, { ...now.s, [k]: v }); });
  L.append(box);
  const f = el('div', 'kf'), cp = el('button', '', 'コピー'), re = el('button', '', '作り直す');
  cp.onclick = () => navigator.clipboard?.writeText(`${x.title || x.name}\n\n` + KP.map(([k, n]) => `【${n}】\n${(cardOf(x) || c).s[k] || ''}`).join('\n\n')).then(() => toast('コピーしました'), () => toast('コピーできませんでした'));
  re.disabled = !samp || !!gen; re.onclick = () => makeCard(x);
  f.append(cp, re); L.append(f);
}
const cardErr = { key: null, code: '' };
function errBox() {
  const [t, s, acts] = ERR[cardErr.code] || ERR.upstream_error, d = el('div', 'kerr'); d.append(el('b', '', t));
  const more = cardErr.code === 'upstream_error' || !ERR[cardErr.code] ? '通信が途中で切れたようです。もう一度押してください。' : cardErr.code === 'refused' || cardErr.code === 'empty_completion' ? 'もう一度押すと作り直します。' : s;
  if (more) d.append(el('span', '', more));
  if (acts.includes('key')) { const b = el('button', 'btn', 'キーを入れる'); b.onclick = () => openMenu(true, true); d.append(b); }
  return d;
}
function drawGen() {
  if (!gen?.box?.isConnected) return;
  const s = parseCard(gen.text);
  if (Object.keys(s).length) fillCard(gen.box, s); else gen.box.innerHTML = '<div class="sk" style="width:90%"></div><div class="sk" style="width:76%"></div><div class="sk" style="width:84%"></div>';
}
async function makeCard(x) {
  if (!samp || gen) return;
  const doc = S.doc, old = cardOf(x), M = MODELS[P.model];
  cardErr.key = null; gen = { key: keyOf(x), text: '', ctl: new AbortController(), box: null }; const g = gen; renderCard();
  let s = null, code = '';
  try {
    const text = await paperText();
    if (S.doc !== doc || g.ctl.signal.aborted) throw { code: 'cancelled' };
    if (text.replace(/\s/g, '').length < 400) throw { code: 'notext' };
    const res = await samp(cardPrompt(x, text), { model: M.model, modelTier: M.modelTier, effort: 'medium', signal: g.ctl.signal, cache: false, onText: ({ text }) => { g.text = text; drawGen(); } });
    s = parseCard(res.text);
    if (res.truncated || KP.some(([k]) => !s[k])) { s = null; throw { code: 'empty_completion' }; }
  } catch (e) { code = e?.code || 'upstream_error'; if (!e?.code) console.warn(e); }
  gen = null;
  const now = live().find(y => y.key === g.key) || x;
  if (s) { cardSave(now, s); if (old) toast('要点を作り直しました', '元に戻す', () => { cardSave(now, old.s); if (tab === 'card') renderMemo(); }, 12000); }
  else if (code !== 'cancelled') { cardErr.key = g.key; cardErr.code = code; }
  if (tab === 'card') renderMemo();
  renderShelf();
}

/* ---------- what is new, and how to ---------- */
// Add one entry at the top of NEWS with every release the reader can notice: it is announced once per browser, in few words (s), at a quiet moment.
// own: true = only in the claude.ai copy. A pair [mouse, touch] = the words for each kind of device.
const NEWS = [
  { id: '2027-01-03b', d: '2027/1/3', s: '棚に読んだ位置の帯', items: [
    ['棚で、どこまで読んだかが見える', '論文ごとに、前回いた所を細い帯で、残りをページ数で示します。入力は要りません。参考文献まで飛んだときは、その位置になります。'] ] },
  { id: '2027-01-03', d: '2027/1/3', s: '「更新と使い方」を追加', items: [
    ['更新と使い方', '変わったことと、機能の使い方をここで読めます。いつでも ⋯ から開けます。新しい版になったときは、一度だけ短く知らせます。'] ] },
  { id: '2026-12-28', d: '2026/12/28', items: [
    ['訳の吹き出しを上下に移す', ['吹き出しの上下のボタンか V キーで、選んだ文の反対側に移ります。', '訳の上下のボタンで、画面の反対側に移ります。']],
    ['長いメモが書きやすく', '書くほど欄がのび、「広げる」で大きな面になります。書きかけは残り、書いたメモは押すと直せます。'],
    ['複製したタブは棚から', 'ブラウザの「タブを複製」で開くと、論文の棚から選べます。'] ] },
  { id: '2026-12-27', d: '2026/12/27', items: [
    ['深掘りが論文と書籍を見分ける', '論文では問いや結果の中での役割、書籍では章の組み立ての中での役割を説明します。'],
    ['端末に無いPDFを Google Drive から', '棚から開いた論文のPDFが端末に無いとき、確かめてから Drive の中を探して開きます。', true] ] },
  { id: '2026-12-24', d: '2026/12/24', items: [
    ['参考文献から手元の論文へ', '引用のカードに「手元の論文を開く」が出ます。読んでいる論文はそのままで、新しいタブに開きます。'],
    ['まだ開いていない論文の一覧', '論文フォルダを登録すると、開いていない論文が棚の下に並びます。'] ] },
  { id: '2026-12-23', d: '2026/12/23', items: [
    ['要点カード', '論文ごとに、背景・概説・示したこと・位置付けを Claude が下書きします。'],
    ['メモが消えないように', '件数の上限をなくし、消したメモも30日間は戻せます。質問と答えもメモに残ります。'],
    ['略語の読み違いを防ぐ', '本文の定義に合わせて説明し、定義が無い略語にはそう書きます。'] ] },
  { id: '2026-12-21', d: '2026/12/21', items: [
    ['論文の棚', '開いた論文が並び、前回のページから続けて読めます。'] ] },
  { id: '2026-12-18', d: '2026/12/18', items: [
    ['2段組は選び始めた段だけ', '隣の段の文が混ざりません。'],
    ['引用のカード', '引用番号や著者名から、参考文献を読んでいる場所で確かめられます。'],
    ['昼と夜の画面', '夜はページも暗くなります。'] ] }
];
const HOW = [
  ['読む', [
    ['文を訳す', ['文を選んで「訳」を押すか、T キー。', '文を長押しして選び、下の「訳」を押します。']],
    ['図や式を訳す', ['⌥（Option）を押しながらドラッグで囲みます。', '⋯ の「図や式を囲んで訳す」を押し、指で囲みます。']],
    ['著者の意図まで知る', '訳の下の「この文の意味を深掘り」。その下の欄では自由に質問でき、答えはメモに残ります。'],
    ['2段組で選ぶ', ['選び始めた段だけが選ばれます。両方の段を選ぶときは、隣の段までドラッグします。', '選び始めた段だけが選ばれます。']],
    ['引用されている文献を見る', '本文の引用番号や著者名を押すとカードが開きます。「どんな文献？」で説明も読めます。'],
    ['解説の量とモデルを変える', ['上のバーで選びます。', '⋯ で選びます。']] ] ],
  ['書き留める', [
    ['メモを書く', ['上の「メモ」か M キー。語や文を選んで N キーでも足せます。', '上の「メモ」から。語や文を選んで、下の「メモ」でも足せます。']],
    ['線を引く', ['選んで「線を引く」か L キー。同じところでもう一度押すと消えます。', '選んで「線を引く」。同じところでもう一度押すと消えます。']],
    ['論文の要点をまとめる', '「メモ」の中の「要点」。下書きは押すと直せます。'],
    ['消したメモを戻す', '「メモ」の上の選択欄で「消したもの」を選びます。30日以内なら戻せます。'],
    ['メモの控えを取る', '「メモ」の下の「Driveに控え」を一度押すと、以後は変更のあった日に自動で保存します。', true] ] ],
  ['論文を探す', [
    ['前に読んだ論文を開く', '⋯ の「論文の棚」。PC とスマホで共通です。', true],
    ['前に読んだ論文を開く', '⋯ の「論文の棚」。この版では端末ごとに分かれます。', false],
    ['まだ読んでいない論文を見つける', '棚の下の「論文フォルダを登録」。PDFはフォルダに置いたままです。'] ] ]
];
let newsTab = 'new', newsNew = '';   // newsNew: the last release read before this opening
const newsSeen = () => store.get('newsSeen', '');
function newsDot() { const on = newsSeen() < NEWS[0].id; $('#newsDot').hidden = !on; $('#news2').textContent = on ? `新しくなりました：${NEWS[0].s}` : '更新と使い方'; }
function renderNews() {
  const box = $('#news .nl'), touch = coarse(); box.textContent = ''; box.scrollTop = 0;
  $$('#news [data-n]').forEach(b => b.setAttribute('aria-selected', b.dataset.n === newsTab));
  const add = (h, items, fresh) => {
    const L = items.filter(([, , own]) => own === undefined || own === IN_CLAUDE); if (!L.length) return;
    if (h) { const t = el('h3', '', h); if (fresh) t.append(el('span', 'badge', '新')); box.append(t); }   // no heading: a second release on the same day
    for (const [name, text] of L) { const d = el('div', 'ni'); d.append(el('b', '', name), el('span', '', Array.isArray(text) ? text[touch ? 1 : 0] : text)); box.append(d); }
  };
  if (newsTab === 'new') NEWS.forEach((n, i) => add(NEWS[i - 1]?.d === n.d ? '' : n.d, n.items, newsNew ? n.id > newsNew : !i)); else HOW.forEach(([h, items]) => add(h, items));
}
function showNews(on, tab) {
  const p = $('#news'); if (on) { newsNew = newsSeen(); newsTab = tab || (newsNew < NEWS[0].id ? 'new' : 'how'); openMenu(false); showShelf(false); }
  p.classList.toggle('on', on); if (!on) return;
  renderNews(); store.set('newsSeen', NEWS[0].id); store.set('newsTold', NEWS[0].id); newsDot();
}
// told once, and only while nothing else is going on: no selection, answer, panel, typing or other message
function newsTell() {
  const left = () => store.get('newsTold', '') < NEWS[0].id && newsSeen() < NEWS[0].id; let calm = 0;
  if (!left()) return;
  const t = setInterval(() => {
    if (!left()) { clearInterval(t); return; }
    const busy = document.hidden || !S.doc || S.pops.length || S.sel || boxMode || cite.el || $('#toast').classList.contains('on') || $('#memo').classList.contains('open') || document.activeElement?.matches('input,textarea') || ['menu', 'shelf', 'keys'].some(k => $('#' + k).classList.contains('on'));
    calm = busy ? 0 : calm + 1; if (calm < 5) return;
    clearInterval(t); store.set('newsTold', NEWS[0].id); toast(`新しくなりました：${NEWS[0].s}`, '見る', () => showNews(true, 'new'), 8000);
  }, 1000);
}
$('#mnews').onclick = $('#news2').onclick = () => showNews(true); $('#nclose').onclick = () => showNews(false);
$$('#news [data-n]').forEach(b => b.onclick = () => { newsTab = b.dataset.n; renderNews(); });
document.addEventListener('pointerdown', e => { if ($('#news').classList.contains('on') && !e.target.closest('#news')) showNews(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#news').classList.contains('on')) { showNews(false); e.stopPropagation(); } }, true);
newsDot(); setTimeout(newsTell);

/* ---------- menu, keys, toast ---------- */
function openMenu(on, focusKey) {
  const m = $('#menu'), btn = $('#more'); m.classList.toggle('on', on); btn.setAttribute('aria-expanded', on);
  const r = btn.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth)) + 'px';
  if (on && focusKey && !IN_CLAUDE) $('#akey').focus();
}
$('#more').onclick = () => openMenu(!$('#menu').classList.contains('on'));
/* who pays for Claude: the subscription (claude.ai) or the reader's API key (this copy) */
{
  const box = $('#via'); const k = $('#akey'), st = $('#akst');
  const show = () => { const v = apiKey.get(); st.textContent = v ? `保存済み（…${v.slice(-4)}）` : 'まだ入っていません'; $('#akdel').hidden = !v; };
  if (IN_CLAUDE) { $('#viaName').textContent = 'サブスク（claude.ai）'; $('#apiBox').hidden = true; if (LINKS.api) { const a = $('#viaOther'); a.href = LINKS.api; a.textContent = 'API キー版で開く ↗'; a.hidden = false; } }
  else { $('#viaName').textContent = 'API キー（従量課金）'; const a = $('#viaOther'); a.href = LINKS.sub; a.textContent = 'サブスク版で開く ↗'; a.hidden = false; show(); }
  $('#akform').addEventListener('submit', e => { e.preventDefault(); const v = k.value.trim(); if (!v) return; apiKey.set(v); k.value = ''; show(); openMenu(false); toast('API キーをこの端末に保存しました'); });
  $('#akdel').onclick = () => { apiKey.set(''); show(); toast('API キーをこの端末から消しました'); };
  box.hidden = IN_CLAUDE && !LINKS.api;
}
document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu,#more')) $('#menu').classList.remove('on'); });
$('#mkeys').onclick = () => { $('#menu').classList.remove('on'); $('#keys').classList.add('on'); };
$('#kclose').onclick = () => $('#keys').classList.remove('on');
function toast(msg, btn = '', fn, ms = 4000) {
  const t = $('#toast'); $('#tmsg').textContent = msg; const b = $('#tbtn'); b.textContent = btn; b.onclick = () => { fn?.(); t.classList.remove('on'); };
  t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms);
}
addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return;
  const typing = e.target.closest?.('input,textarea,[contenteditable=""],[contenteditable=true]');
  if (e.key === 'Escape') {
    if (cite.el) return hideCite(true);
    if ($('#keys').classList.contains('on')) return $('#keys').classList.remove('on');
    if ($('#menu').classList.contains('on')) return $('#menu').classList.remove('on');
    if (typing) return e.target.blur();
    const p = S.pops.filter(p => !p.pinned).pop() || S.pops[S.pops.length - 1];
    if (p) { closePop(p); return; }
    if (boxMode) return setBoxMode(false);
    if (chip.classList.contains('on')) clearSel();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && !e.altKey && S.doc) {
    const zk = { Equal: 1, NumpadAdd: 1, Semicolon: 1, Minus: -1, NumpadSubtract: -1 }[e.code];
    if (zk) { e.preventDefault(); return zoomBy(zk); }
    if (e.code === 'Digit0' || e.code === 'Numpad0') { e.preventDefault(); setPref('zoom', 1); floatPops(); hideChip(); layoutPages(); return; }
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  const c = e.code, has = !!S.doc;
  const keys = {
    KeyT: () => has && S.sel && translateSel(), KeyN: () => has && addSelToMemo(), KeyL: () => has && S.sel && toggleHL(), KeyM: () => memoOpen(),
    KeyV: () => { const p = S.pops.filter(p => !p.pinned).pop(); if (p) flipPop(p); },
    KeyS: () => setPref('model', 'sonnet'), KeyH: () => setPref('model', 'haiku'),
    Equal: () => setPref('fs', Math.min(FS.length - 1, P.fs + 1)), NumpadAdd: () => setPref('fs', Math.min(FS.length - 1, P.fs + 1)),
    Minus: () => setPref('fs', Math.max(0, P.fs - 1)), NumpadSubtract: () => setPref('fs', Math.max(0, P.fs - 1)),
    BracketLeft: () => zoomBy(-1), BracketRight: () => zoomBy(1), KeyI: () => setPref('theme', isNight() ? 'light' : 'dark'),
    Slash: () => e.shiftKey ? $('#keys').classList.toggle('on') : $('#bar').classList.toggle('hide')
  };
  const dg = /^(Digit|Numpad)([0-3])$/.exec(c);
  const f = dg ? () => setPref('depth', +dg[2]) : keys[c];
  if (f) { e.preventDefault(); f(); }
});
}
