// Läuft im Hintergrund: Whisper (Sprache -> Text) und optional Satz-Embeddings.
// Alles lokal im Browser. Modelle werden einmal von huggingface.co geladen und dann im Browser-Cache gehalten.
import { pipeline, env } from './lib/transformers.min.js';

const base = new URL('./lib/', self.location.href).href;
env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.wasmPaths = { mjs: base + 'ort-wasm-simd-threaded.asyncify.mjs', wasm: base + 'ort-wasm-simd-threaded.asyncify.wasm' };
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;

let asr = null, asrKey = '', emb = null, asrP = null, asrPKey = '', embP = null;

async function hasWebGPU() {
  try { if (!navigator.gpu) return false; const a = await navigator.gpu.requestAdapter(); return a ? a : false; } catch { return false; }
}

function progress(kind) {
  const files = {};
  return p => {
    if (p.status === 'progress' && p.file) {
      files[p.file] = { loaded: p.loaded || 0, total: p.total || 0 };
      let l = 0, t = 0; for (const f of Object.values(files)) { l += f.loaded; t += f.total; }
      postMessage({ type: 'progress', kind, loaded: l, total: t });
    }
  };
}

function loadASR(model, devicePref) {
  const key = model + '|' + devicePref;
  if (asr && asrKey === key) return Promise.resolve(asr);
  if (asrP && asrPKey === key) return asrP;
  asrPKey = key;
  return asrP = loadASR2(model, devicePref).finally(() => { asrP = null; });
}
async function loadASR2(model, devicePref) {
  asr = null;
  let device = 'wasm', f16 = false;
  if (devicePref !== 'wasm') {
    const ad = await hasWebGPU();
    if (ad) { device = 'webgpu'; f16 = ad.features && ad.features.has('shader-f16'); }
  }
  const tryLoad = async dev => {
    const dtype = dev === 'webgpu' ? { encoder_model: f16 ? 'fp16' : 'fp32', decoder_model_merged: 'q4' } : { encoder_model: 'q8', decoder_model_merged: 'q8' };
    return pipeline('automatic-speech-recognition', model, { device: dev, dtype, progress_callback: progress('asr') });
  };
  try { asr = await tryLoad(device); }
  catch (e) {
    if (device !== 'webgpu') throw e;
    device = 'wasm'; asr = await tryLoad('wasm');
  }
  asrKey = model + '|' + devicePref;
  postMessage({ type: 'ready', kind: 'asr', device });
  return asr;
}

function loadEmb() { return embP ||= loadEmb2().catch(e => { embP = null; throw e; }); }
async function loadEmb2() {
  emb = await pipeline('feature-extraction', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', { device: 'wasm', dtype: 'q8', progress_callback: progress('emb') });
  postMessage({ type: 'ready', kind: 'emb' });
  return emb;
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'load') { await loadASR(m.model, m.device); postMessage({ type: 'done', id: m.id }); }
    else if (m.type === 'transcribe') {
      const p = await loadASR(m.model, m.device);
      const t0 = performance.now();
      const out = await p(m.audio, { language: 'german', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5, return_timestamps: false });
      postMessage({ type: 'done', id: m.id, text: (out.text || '').trim(), ms: performance.now() - t0 });
    } else if (m.type === 'loadEmb') { await loadEmb(); postMessage({ type: 'done', id: m.id }); }
    else if (m.type === 'embed') {
      const p = await loadEmb();
      const vecs = [];
      for (let i = 0; i < m.texts.length; i += 16) {
        const t = await p(m.texts.slice(i, i + 16), { pooling: 'mean', normalize: true });
        const dim = t.dims[1];
        for (let j = 0; j < t.dims[0]; j++) vecs.push(Array.from(t.data.slice(j * dim, (j + 1) * dim)).map(x => Math.round(x * 1e4) / 1e4));
        postMessage({ type: 'progress', kind: 'embed', loaded: Math.min(i + 16, m.texts.length), total: m.texts.length });
      }
      postMessage({ type: 'done', id: m.id, vecs });
    }
  } catch (e) {
    postMessage({ type: 'error', id: m.id, error: String(e && e.message || e) });
  }
};
