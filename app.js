import { CATS, cleanTranscript, statementsOf, findThemes, balance, fuzzyMatch, words, norm, tokenMatch, clusterVectors } from './analyze.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDay = s => { const t = dayOf(new Date()), y = dayOf(new Date(Date.now() - 864e5)); return s === t ? 'Heute' : s === y ? 'Gestern' : parseDay(s).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }); };
const fmtTime = ts => new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const fmtMB = b => (b / 1048576).toFixed(b > 1e8 ? 0 : 1).replace('.', ',') + ' MB';
const QUESTIONS = { kritiker: 'Was sagt die kritische Stimme gerade? Lass sie ausreden.', erfolg: 'Was ist heute gut gelaufen? Wo warst du gut genug?', glueck: 'Wann hast du dich heute wirklich glücklich gefühlt?' };
const MODELS = [
  { id: 'onnx-community/whisper-base', name: 'Schnell', size: 'ca. 80–150 MB', note: 'Gute Erkennung, schnell auf fast jedem Handy.' },
  { id: 'onnx-community/whisper-small', name: 'Genauer', size: 'ca. 250–400 MB', note: 'Deutlich besseres Deutsch, braucht länger.' },
];

/* ---------- Einstellungen ---------- */
const S = Object.assign({ model: MODELS[0].id, cpu: false, themes: [], sem: false }, (() => { try { return JSON.parse(localStorage.getItem('gd.settings')) || {}; } catch { return {}; } })());
const saveS = () => { try { localStorage.setItem('gd.settings', JSON.stringify(S)); } catch {} };
const ready = { get asr() { return localStorage.getItem('gd.ready.' + S.model) === '1'; }, set asr(v) { localStorage.setItem('gd.ready.' + S.model, v ? '1' : '0'); } };

/* ---------- IndexedDB ---------- */
let dbp;
function db() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('gedanken', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('entries', { keyPath: 'id' }); d.createObjectStore('emb', { keyPath: 'k' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(store, mode); const st = t.objectStore(store); const out = fn(st); t.oncomplete = () => res(out && 'result' in out ? out.result : out); t.onerror = () => rej(t.error); });
}
const put = (s, v) => tx(s, 'readwrite', st => st.put(v));
const del = (s, k) => tx(s, 'readwrite', st => st.delete(k));
const all = s => tx(s, 'readonly', st => st.getAll());

let entries = [];
const byId = id => entries.find(e => e.id === id);
async function saveEntry(e) { e.updatedAt = Date.now(); await put('entries', e); const i = entries.findIndex(x => x.id === e.id); if (i < 0) entries.push(e); else entries[i] = e; render(); }

/* ---------- Worker ---------- */
const worker = new Worker('./worker.js', { type: 'module' });
let seq = 0; const pending = new Map();
let prog = { asr: null, emb: null, embed: null }, device = '';
worker.onmessage = ({ data: m }) => {
  if (m.type === 'progress') { prog[m.kind] = m; showProgress(); return; }
  if (m.type === 'ready') { if (m.kind === 'asr') { device = m.device; ready.asr = true; } prog[m.kind] = null; renderModel(); return; }
  const p = pending.get(m.id); if (!p) return; pending.delete(m.id);
  m.type === 'error' ? p.rej(new Error(m.error)) : p.res(m);
};
const call = (msg, transfer) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); worker.postMessage({ ...msg, id }, transfer || []); });

let loadingASR = null;
function loadModel() {
  if (!loadingASR) {
    loadingASR = call({ type: 'load', model: S.model, device: S.cpu ? 'wasm' : 'auto' })
      .then(() => { ready.asr = true; renderModel(); processQueue(); })
      .catch(e => { toast('Modell konnte nicht geladen werden: ' + e.message); })
      .finally(() => { loadingASR = null; renderModel(); });
    renderModel();
  }
  return loadingASR;
}

/* ---------- Transkriptions-Warteschlange ---------- */
let busy = false;
async function toPCM(blob) {
  const ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
  try {
    const buf = await ac.decodeAudioData(await blob.arrayBuffer());
    if (buf.numberOfChannels === 1) return buf.getChannelData(0).slice();
    const a = buf.getChannelData(0), b = buf.getChannelData(1), out = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = (a[i] + b[i]) / 2;
    return out;
  } finally { ac.close(); }
}
async function processQueue() {
  if (busy) return;
  const next = entries.filter(e => e.status === 'wartet' && e.audio).sort((a, b) => a.createdAt - b.createdAt)[0];
  if (!next) return;
  if (!ready.asr && !loadingASR) { renderModel(); return; }
  busy = true;
  try {
    next.status = 'läuft'; render();
    const pcm = await toPCM(next.audio);
    const r = await call({ type: 'transcribe', audio: pcm, model: S.model, device: S.cpu ? 'wasm' : 'auto' }, [pcm.buffer]);
    const text = cleanTranscript(r.text);
    const cur = byId(next.id); if (!cur) return;
    cur.text = cur.text ? cur.text + ' ' + text : text;
    cur.status = text ? 'fertig' : 'leer';
    await saveEntry(cur);
  } catch (e) {
    const cur = byId(next.id); if (cur) { cur.status = 'fehler'; cur.err = String(e.message || e); await saveEntry(cur); }
  } finally { busy = false; setTimeout(processQueue, 50); }
}

/* ---------- Aufnahme ---------- */
let rec = null;
async function startRec(cat) {
  if (rec) return;
  if (!navigator.mediaDevices?.getUserMedia) { toast('Mikrofon wird hier nicht unterstützt.'); return; }
  const ov = $('#rec'); ov.className = 'on ' + cat;
  $('#recTitle').textContent = CATS[cat].label; $('#recQ').textContent = QUESTIONS[cat]; $('#recTime').textContent = '0:00'; $('#recHint').textContent = 'Mikrofon wird gestartet …';
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch { ov.className = ''; toast('Kein Zugriff aufs Mikrofon. Bitte in Chrome erlauben.'); return; }
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(t => window.MediaRecorder?.isTypeSupported?.(t)) || '';
  const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks = []; mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  const ac = new AudioContext(); const an = ac.createAnalyser(); an.fftSize = 512; ac.createMediaStreamSource(stream).connect(an);
  const data = new Uint8Array(an.fftSize); const t0 = Date.now();
  let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  rec = { cat, mr, chunks, stream, ac, lock, t0, raf: 0, keep: true };
  const tick = () => {
    an.getByteTimeDomainData(data); let s = 0; for (const v of data) s += ((v - 128) / 128) ** 2;
    const lv = Math.min(1, Math.sqrt(s / data.length) * 4);
    $('#ring').style.setProperty('--lv', (0.55 + lv * 0.45).toFixed(3));
    const sec = Math.floor((Date.now() - t0) / 1000); $('#recTime').textContent = `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
    rec.raf = requestAnimationFrame(tick);
  };
  mr.start(1000); tick(); $('#recHint').textContent = 'Sprich einfach los. Tippe auf Fertig, wenn du fertig bist.';
  if (navigator.vibrate) navigator.vibrate(30);
}
async function stopRec(keep) {
  if (!rec) return;
  const r = rec; rec = null; cancelAnimationFrame(r.raf);
  const done = new Promise(res => r.mr.onstop = res);
  r.mr.stop(); await done;
  r.stream.getTracks().forEach(t => t.stop()); r.ac.close(); try { r.lock?.release(); } catch {}
  $('#rec').className = '';
  if (!keep) { toast('Verworfen'); return; }
  const dur = (Date.now() - r.t0) / 1000;
  if (dur < 1) { toast('Zu kurz, nichts gespeichert'); return; }
  const now = new Date();
  const e = { id: crypto.randomUUID(), cat: r.cat, createdAt: now.getTime(), day: dayOf(now), text: '', audio: new Blob(r.chunks, { type: r.mr.mimeType }), dur, status: 'wartet' };
  await saveEntry(e);
  toast(ready.asr || loadingASR ? 'Gespeichert, wird transkribiert …' : 'Gespeichert. Lade das Sprachmodell, um es in Text umzuwandeln.');
  if (!ready.asr && !loadingASR && localStorage.getItem('gd.autoload') === '1') loadModel();
  processQueue();
}
$('#recStop').onclick = () => stopRec(true);
$('#recDiscard').onclick = () => stopRec(false);
$$('[data-rec]').forEach(b => b.onclick = () => startRec(b.dataset.rec));
$$('[data-type]').forEach(b => b.onclick = () => openSheet(null, b.dataset.type));

/* ---------- Bearbeiten ---------- */
const sheet = $('#sheet'); let editing = null, sheetCat = 'kritiker', delArm = false;
function openSheet(id, cat) {
  editing = id ? byId(id) : null; sheetCat = editing ? editing.cat : cat; delArm = false;
  $('#sheetTitle').textContent = editing ? `${fmtDay(editing.day)}, ${fmtTime(editing.createdAt)}` : 'Neuer Eintrag';
  $('#sheetText').value = editing?.text || '';
  $$('#sheetCats .chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.c === sheetCat));
  const a = $('#sheetAudio'); a.innerHTML = '';
  if (editing?.audio) { const au = document.createElement('audio'); au.controls = true; au.src = URL.createObjectURL(editing.audio); a.append(au); const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.textContent = 'Audio löschen, Text behalten'; x.onclick = async () => { editing.audio = null; await saveEntry(editing); a.innerHTML = ''; $('#sheetRetr').hidden = true; }; a.append(x); }
  $('#sheetRetr').hidden = !editing?.audio; $('#sheetDel').hidden = !editing; $('#sheetDel').textContent = 'Löschen';
  sheet.showModal(); if (!editing) setTimeout(() => $('#sheetText').focus(), 50);
}
$$('#sheetCats .chip').forEach(c => c.onclick = () => { sheetCat = c.dataset.c; $$('#sheetCats .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); });
$('#sheetSave').onclick = async () => {
  const text = $('#sheetText').value.trim();
  if (editing) { editing.text = text; editing.cat = sheetCat; if (text && editing.status !== 'läuft') editing.status = 'fertig'; await saveEntry(editing); }
  else if (text) { const now = new Date(); await saveEntry({ id: crypto.randomUUID(), cat: sheetCat, createdAt: now.getTime(), day: dayOf(now), text, status: 'fertig' }); }
  sheet.close(); toast('Gespeichert');
};
$('#sheetRetr').onclick = async () => { editing.text = ''; editing.status = 'wartet'; await saveEntry(editing); sheet.close(); if (!ready.asr) loadModel(); processQueue(); };
$('#sheetDel').onclick = async () => {
  if (!delArm) { delArm = true; $('#sheetDel').textContent = 'Wirklich löschen?'; $('#sheetDel').className = 'btn danger'; return; }
  await del('entries', editing.id); entries = entries.filter(e => e.id !== editing.id); sheet.close(); $('#sheetDel').className = 'btn ghost'; render(); toast('Gelöscht');
};
sheet.addEventListener('close', () => { $('#sheetDel').className = 'btn ghost'; $$('#sheetAudio audio').forEach(a => URL.revokeObjectURL(a.src)); });

/* ---------- Darstellung ---------- */
function highlight(text, q) {
  if (!q) return esc(text);
  const qs = words(q).map(norm).filter(w => w.length >= 3);
  return String(text).split(/(\s+)/).map(w => { const n = norm(w.replace(/[^\p{L}]/gu, '')); return n && qs.some(x => tokenMatch(x, n)) ? `<mark>${esc(w)}</mark>` : esc(w); }).join('');
}
function entryHTML(e, q) {
  const st = { wartet: ready.asr ? 'Wartet auf Transkription …' : 'Wartet auf das Sprachmodell', 'läuft': 'Wird transkribiert …', fehler: 'Transkription fehlgeschlagen, tippe zum Wiederholen', leer: 'Nichts erkannt' }[e.status];
  const body = e.text ? `<p>${highlight(e.text, q)}</p>` : '';
  return `<button class="entry" data-id="${esc(e.id)}"><span class="stripe c-${e.cat}"></span><span><span class="meta"><b class="t-${e.cat}">${CATS[e.cat].short}</b><span>${fmtTime(e.createdAt)}</span>${e.dur ? `<span>${Math.round(e.dur)} s</span>` : ''}</span>${body}${st && (!e.text || e.status === 'läuft') ? `<p class="st">${st}</p>` : ''}</span><span></span></button>`;
}
function bindEntries(root) { root.querySelectorAll('.entry').forEach(b => b.onclick = () => openSheet(b.dataset.id)); }

function renderStart() {
  const t = dayOf(new Date());
  $('#today').textContent = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  const td = entries.filter(e => e.day === t).sort((a, b) => b.createdAt - a.createdAt);
  for (const c of Object.keys(CATS)) { const n = td.filter(e => e.cat === c).length; $(`[data-cnt="${c}"]`).textContent = n ? `heute ${n}×` : ''; }
  const l = $('#todayList');
  l.innerHTML = td.length ? td.map(e => entryHTML(e)).join('') : '<div class="empty">Noch nichts heute. Tippe oben auf eine Farbe und sprich los.</div>';
  bindEntries(l);
}

let filt = '', q = '';
function renderHistory() {
  $('#totalCount').textContent = entries.length ? `${entries.length} Einträge` : '';
  let list = entries.filter(e => !filt || e.cat === filt);
  if (q.trim()) list = list.filter(e => fuzzyMatch(q, e.text || ''));
  list.sort((a, b) => b.createdAt - a.createdAt);
  const h = $('#history');
  if (!list.length) { h.innerHTML = `<div class="empty">${q ? 'Nichts gefunden.' : 'Noch keine Einträge.'}</div>`; return; }
  const groups = new Map(); for (const e of list) { if (!groups.has(e.day)) groups.set(e.day, []); groups.get(e.day).push(e); }
  h.innerHTML = [...groups].map(([d, es]) => { const neg = es.filter(e => e.cat === 'kritiker').length, pos = es.length - neg; return `<div class="dayhead"><span>${fmtDay(d)}</span><span class="small muted">${neg} kritisch · ${pos} positiv</span></div><div class="list">${es.map(e => entryHTML(e, q)).join('')}</div>`; }).join('');
  bindEntries(h);
}
$('#search').oninput = e => { q = e.target.value; renderHistory(); };
$$('#catFilter .chip').forEach(c => c.onclick = () => { filt = c.dataset.f; $$('#catFilter .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); renderHistory(); });

let period = 7, openTheme = null;
function inPeriod() {
  if (!period) return entries;
  const from = dayOf(new Date(Date.now() - (period - 1) * 864e5));
  return entries.filter(e => e.day >= from);
}
const pct = (n, t) => t ? (n / t * 100).toFixed(1) + '%' : '0';
function renderOverview() {
  const es = inPeriod().filter(e => e.text || e.status !== 'leer');
  const { days, sum } = balance(es);
  const tot = sum.kritiker + sum.erfolg + sum.glueck;
  const span = period ? `In den letzten ${period} Tagen` : 'Insgesamt';
  $('#verdict').textContent = !tot ? 'Noch keine Einträge in diesem Zeitraum.' : sum.pos > sum.neg ? `${span} überwiegt das Positive: ${sum.pos} zu ${sum.neg}.` : sum.pos < sum.neg ? `${span} war der Kritiker lauter: ${sum.neg} zu ${sum.pos}.` : `${span} hält es sich die Waage: ${sum.neg} zu ${sum.pos}.`;
  $('#sumbar').innerHTML = tot ? `<div class="stack3"><i class="c-kritiker" style="width:${pct(sum.kritiker, tot)}"></i><i class="c-erfolg" style="width:${pct(sum.erfolg, tot)}"></i><i class="c-glueck" style="width:${pct(sum.glueck, tot)}"></i></div><div class="legend"><span><i class="dot c-kritiker"></i>Kritiker <b>${sum.kritiker}</b></span><span><i class="dot c-erfolg"></i>Was gut lief <b>${sum.erfolg}</b></span><span><i class="dot c-glueck"></i>Glück <b>${sum.glueck}</b></span></div>` : '';
  const max = Math.max(1, ...days.map(d => Math.max(d.neg, d.pos)));
  $('#days').innerHTML = days.length ? `<div class="axis"><span></span><span>Kritiker</span><span>Positiv</span></div><div class="scale">${days.slice(0, 60).map(d => `<div class="srow"><span class="d">${fmtDay(d.day)}</span><span class="neg">${d.neg ? `<small>${d.neg}</small>` : ''}<i class="c-kritiker" style="width:${pct(d.neg, max)}"></i></span><span class="pos"><i class="c-erfolg" style="width:${pct(d.erfolg, max)}"></i><i class="c-glueck" style="width:${pct(d.glueck, max)}"></i>${d.pos ? `<small>${d.pos}</small>` : ''}</span></div>`).join('')}</div>` : '<div class="empty">Sobald du etwas einsprichst, erscheint hier jeder Tag als kleine Waage.</div>';

  const stmts = statementsOf(es);
  const themes = findThemes(stmts, S.themes).filter(t => t.kind === 'eigen' || t.count >= (stmts.length > 30 ? 2 : 1));
  themes.sort((a, b) => (b.kind === 'eigen') - (a.kind === 'eigen') || b.count - a.count);
  const kindName = { eigen: 'Eigenes Thema', muster: 'Erkanntes Muster', begriff: 'Häufiger Begriff' };
  $('#themes').innerHTML = themes.length ? themes.slice(0, 30).map((t, i) => {
    const key = t.kind + ':' + t.label, open = openTheme === key;
    return `<div class="theme"><button data-key="${esc(key)}" aria-expanded="${open}"><span><b>${esc(t.label)}</b><br><span class="kind">${kindName[t.kind]} · an ${t.days.size} ${t.days.size === 1 ? 'Tag' : 'Tagen'}</span></span><span class="n">${t.count}×</span>${t.count ? `<span class="stack3"><i class="c-kritiker" style="width:${pct(t.by.kritiker, t.count)}"></i><i class="c-erfolg" style="width:${pct(t.by.erfolg, t.count)}"></i><i class="c-glueck" style="width:${pct(t.by.glueck, t.count)}"></i></span>` : ''}</button>${open ? `<ul>${t.items.slice(0, 40).map(s => `<li><span class="t-${s.cat}">${fmtDay(s.day)}:</span> ${t.kind === 'eigen' ? highlight(s.text, t.label) : esc(s.text)}</li>`).join('') || '<li class="muted">Noch keine Treffer.</li>'}</ul>${t.kind === 'eigen' ? `<button class="x" data-rm="${esc(t.label)}" style="margin:0 0 8px 8px">Thema entfernen</button>` : ''}` : ''}</div>`;
  }).join('') : '<div class="empty">Themen erscheinen, sobald ein paar Gedanken zusammengekommen sind.</div>';
  $$('#themes [data-key]').forEach(b => b.onclick = () => { openTheme = openTheme === b.dataset.key ? null : b.dataset.key; renderOverview(); });
  $$('#themes [data-rm]').forEach(b => b.onclick = () => { S.themes = S.themes.filter(x => x !== b.dataset.rm); saveS(); renderOverview(); });
  renderSemantic(stmts);
}
$$('#period .chip').forEach(c => c.onclick = () => { period = +c.dataset.p; $$('#period .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); renderOverview(); });
$('#themeInput').oninput = e => {
  const v = e.target.value.trim();
  if (v.length < 3) { $('#themePreview').textContent = ''; return; }
  const n = statementsOf(entries).filter(s => fuzzyMatch(v, s.text)).length;
  $('#themePreview').textContent = n ? `Passt schon zu ${n} ${n === 1 ? 'Aussage' : 'Aussagen'}.` : 'Noch keine Treffer, wird ab jetzt mitgezählt.';
};
$('#addTheme').onsubmit = e => { e.preventDefault(); const v = $('#themeInput').value.trim(); if (!v) return; if (!S.themes.includes(v)) S.themes.unshift(v); saveS(); $('#themeInput').value = ''; $('#themePreview').textContent = ''; openTheme = 'eigen:' + v; renderOverview(); };

/* ---------- Bedeutungs-Gruppen (optional) ---------- */
let semBusy = false, semCache = null;
async function renderSemantic(stmts) {
  const box = $('#semantic');
  if (!S.sem) { box.innerHTML = ''; return; }
  if (semCache && semCache.sig === stmts.map(s => s.key).join()) { drawSem(semCache.cl); return; }
  if (semBusy) return;
  box.innerHTML = '<h2>Ähnliche Gedanken</h2><p class="muted">Wird berechnet … beim ersten Mal wird dafür ein Modell geladen.</p><div class="bar" data-prog="emb"><i></i></div><span class="small muted"></span>';
  semBusy = true;
  try {
    const stored = new Map((await all('emb')).map(x => [x.k, x.v]));
    const missing = [...new Set(stmts.map(s => s.text).filter(t => !stored.has(t)))];
    if (missing.length) { const r = await call({ type: 'embed', texts: missing }); missing.forEach((t, i) => { stored.set(t, r.vecs[i]); put('emb', { k: t, v: r.vecs[i] }); }); }
    const cl = clusterVectors(stmts, stmts.map(s => stored.get(s.text)));
    semCache = { sig: stmts.map(s => s.key).join(), cl }; drawSem(cl);
  } catch (e) { box.innerHTML = `<h2>Ähnliche Gedanken</h2><p class="muted">Nicht verfügbar: ${esc(e.message)}</p>`; }
  finally { semBusy = false; }
}
function drawSem(cl) {
  $('#semantic').innerHTML = `<h2>Ähnliche Gedanken</h2><p class="muted small" style="margin-top:-6px">Nach Bedeutung gruppiert, auch wenn die Worte verschieden sind.</p><div class="list">${cl.slice(0, 12).map(c => { const by = { kritiker: 0, erfolg: 0, glueck: 0 }; c.items.forEach(s => by[s.cat]++); return `<div class="theme"><button><span><b>„${esc(c.items[0].text.slice(0, 70))}${c.items[0].text.length > 70 ? '…' : ''}“</b><br><span class="kind">und ${c.items.length - 1} ähnliche</span></span><span class="n">${c.items.length}×</span><span class="stack3"><i class="c-kritiker" style="width:${pct(by.kritiker, c.items.length)}"></i><i class="c-erfolg" style="width:${pct(by.erfolg, c.items.length)}"></i><i class="c-glueck" style="width:${pct(by.glueck, c.items.length)}"></i></span></button><ul>${c.items.slice(1, 6).map(s => `<li><span class="t-${s.cat}">${fmtDay(s.day)}:</span> ${esc(s.text)}</li>`).join('')}</ul></div>`; }).join('') || '<div class="empty">Noch keine ähnlichen Gedanken gefunden.</div>'}</div>`;
}

/* ---------- Modell-Status ---------- */
function showProgress() {
  for (const k of ['asr', 'emb', 'embed']) { const p = prog[k]; const el = document.querySelector(`[data-prog="${k}"]`); if (el && p) { el.querySelector('i').style.width = pct(p.loaded, p.total || 1); const t = el.nextElementSibling; if (t) t.textContent = k === 'embed' ? `${p.loaded} von ${p.total}` : `${fmtMB(p.loaded)} von ${fmtMB(p.total)}`; } }
}
function renderModel() {
  const m = MODELS.find(x => x.id === S.model) || MODELS[0];
  const waiting = entries.filter(e => e.status === 'wartet').length;
  let html = '';
  if (loadingASR) html = `<div class="note"><b>Sprachmodell wird geladen (einmalig)</b><div class="bar" data-prog="asr"><i></i></div><span class="small muted">Startet …</span></div>`;
  else if (!ready.asr) html = `<div class="note"><div><b>Einmalig: Spracherkennung laden</b><br><span class="small muted">${m.name}, ${m.size}. Am besten im WLAN. Danach funktioniert alles offline${waiting ? `. ${waiting} ${waiting === 1 ? 'Aufnahme wartet' : 'Aufnahmen warten'}` : ''}.</span></div><div class="row"><button class="btn" data-load>Jetzt laden</button></div></div>`;
  $('#modelNote').innerHTML = html;
  $('#modelState').innerHTML = loadingASR ? `<b>Wird geladen …</b><div class="bar" data-prog="asr"><i></i></div><span class="small muted"></span>` : ready.asr ? `<span><b>Bereit</b> · ${esc(m.name)}${device ? ` · ${device === 'webgpu' ? 'Grafikchip' : 'Prozessor'}` : ''}</span><span class="small muted">Funktioniert offline.</span>` : `<span>Noch nicht geladen.</span><div class="row"><button class="btn" data-load>Jetzt laden</button></div>`;
  $$('[data-load]').forEach(b => b.onclick = () => { localStorage.setItem('gd.autoload', '1'); loadModel(); });
  $('#modelOpts').innerHTML = MODELS.map(x => `<label class="opt"><input type="radio" name="model" value="${x.id}" ${x.id === S.model ? 'checked' : ''}><span><b>${x.name}</b> · ${x.size}<br><span class="muted small">${x.note}</span></span></label>`).join('');
  $$('#modelOpts input').forEach(r => r.onchange = () => { S.model = r.value; saveS(); device = ''; renderModel(); if (localStorage.getItem('gd.autoload') === '1' && !ready.asr) loadModel(); });
  showProgress();
}
$('#cpuOnly').checked = S.cpu; $('#cpuOnly').onchange = e => { S.cpu = e.target.checked; saveS(); };
$('#semOn').checked = S.sem; $('#semOn').onchange = e => { S.sem = e.target.checked; saveS(); semCache = null; renderOverview(); };

async function renderStorage() {
  let est = ''; try { const e = await navigator.storage.estimate(); est = `${fmtMB(e.usage || 0)} belegt (inkl. Modelle)`; } catch {}
  const audios = entries.filter(e => e.audio).length;
  let pers = ''; try { pers = (await navigator.storage.persisted()) ? 'Dauerhaft gespeichert' : 'Speicher nicht dauerhaft geschützt'; } catch {}
  $('#storage').innerHTML = `<span>${entries.length} Einträge, ${audios} mit Audio</span><span class="muted">${esc(est)}</span><span class="muted">${esc(pers)}</span>`;
}

/* ---------- Sicherung ---------- */
$('#exportBtn').onclick = () => {
  const data = { app: 'gedanken', version: 1, exportedAt: new Date().toISOString(), settings: { themes: S.themes }, entries: entries.map(({ audio, ...e }) => e) };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = `gedanken-${dayOf(new Date())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text()); let n = 0;
    for (const x of d.entries || []) { if (!x.id || !CATS[x.cat] || byId(x.id)) continue; if (x.status === 'wartet' || x.status === 'läuft') x.status = x.text ? 'fertig' : 'leer'; await put('entries', x); entries.push(x); n++; }
    for (const t of d.settings?.themes || []) if (!S.themes.includes(t)) S.themes.push(t);
    saveS(); render(); toast(`${n} Einträge geladen`);
  } catch { toast('Datei konnte nicht gelesen werden'); }
  e.target.value = '';
};
let dropArm = false;
$('#dropAudio').onclick = async () => {
  if (!dropArm) { dropArm = true; $('#dropAudio').textContent = 'Wirklich alle Audios löschen?'; setTimeout(() => { dropArm = false; $('#dropAudio').textContent = 'Alle Audios löschen'; }, 4000); return; }
  for (const e of entries) if (e.audio && e.text) { e.audio = null; await put('entries', e); }
  dropArm = false; $('#dropAudio').textContent = 'Alle Audios löschen'; render(); toast('Audios gelöscht, Texte bleiben');
};

/* ---------- Navigation ---------- */
let view = 'start';
function show(v) {
  view = v; $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $$('nav.tabs button').forEach(b => b.dataset.v === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  render(); window.scrollTo(0, 0);
}
$$('nav.tabs button').forEach(b => b.onclick = () => show(b.dataset.v));
function render() {
  if (view === 'start') renderStart();
  if (view === 'verlauf') renderHistory();
  if (view === 'ueberblick') renderOverview();
  if (view === 'mehr') { renderStorage(); }
  renderModel();
}

let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); }

/* ---------- Start ---------- */
(async () => {
  try { entries = await all('entries'); } catch { toast('Speicher nicht verfügbar'); }
  for (const e of entries) if (e.status === 'läuft') e.status = 'wartet';
  try { navigator.storage?.persist?.(); } catch {}
  render();
  if (localStorage.getItem('gd.autoload') === '1' || ready.asr) loadModel();
  processQueue();
  const p = new URLSearchParams(location.search).get('neu');
  if (p && CATS[p]) { history.replaceState(null, '', location.pathname); startRec(p); }
})();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => {
    // Nach der ersten Installation einmal neu laden, damit Mehrkern-Berechnung (schneller) aktiv wird
    if (!self.crossOriginIsolated && !sessionStorage.getItem('gd.coi')) {
      navigator.serviceWorker.ready.then(() => { if (navigator.serviceWorker.controller && !rec) { sessionStorage.setItem('gd.coi', '1'); location.reload(); } });
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (!sessionStorage.getItem('gd.coi') && !rec) { sessionStorage.setItem('gd.coi', '1'); location.reload(); } });
    }
  }).catch(() => {});
}
