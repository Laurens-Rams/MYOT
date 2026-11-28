/* Actual Magenta Piano Genie inference. One CPU worker, histories created on demand. */
// Declare the legacy regenerator global so the pinned TF bundle does not use
// its dynamic Function fallback. Keeps script-src free of unsafe-eval.
var regeneratorRuntime;
importScripts('./vendor/piano-genie/tf-4.22.0.min.js', './vendor/piano-genie/tf-backend-wasm-4.22.0.min.js', './vendor/piano-genie/model.worker.js', './piano-genie-free.js');
let models = [], loading, initialized = false, sharedWeights, checkpoint;
const modelLoads = new Map();
const modelCount = () => models.filter(Boolean).length;
const histories = Array(6).fill(0);
const lastNotes = Array(6).fill(null);
const repeatedCounts = Array(6).fill(0);
const lastModelTimes = Array(6).fill(null);
const recentNotes = Array.from({length: 6}, () => []);

async function ensureModel(index) {
  if (!Number.isInteger(index) || index < 0 || index >= 6) throw new Error('Invalid piano voice.');
  if (models[index]) return models[index];
  if (!modelLoads.has(index)) modelLoads.set(index, (async () => {
    const model = new PianoGenieModels.PianoGenie(checkpoint);
    await model.initialize(sharedWeights);
    models[index] = model;
    postMessage({type: 'progress', phase: 'loading', modelCount: modelCount(), backend: tf.getBackend()});
    return model;
  })());
  return modelLoads.get(index);
}

async function initialize() {
  if (initialized) return;
  if (loading) return loading;
  loading = (async () => {
    tf.disableDeprecationWarnings();
    tf.setPlatform('airfield-worker', {
      fetch: (url, options) => fetch(url, options), now: () => performance.now(),
      encode: text => new TextEncoder().encode(text),
      decode: (bytes, encoding) => new TextDecoder(encoding || 'utf-8').decode(bytes),
      isTypedArray: value => ArrayBuffer.isView(value) && !(value instanceof DataView),
    });
    // SIMD WebAssembly is still CPU inference; do not compete with the visual GPU.
    // Threads stay off: no SharedArrayBuffer/cross-origin isolation or worker pool.
    tf.env().set('WASM_HAS_MULTITHREAD_SUPPORT', false);
    tf.wasm.setWasmPaths(new URL('./vendor/piano-genie/', self.location.href).href);
    try {
      if (!await tf.setBackend('wasm')) throw new Error('WebAssembly backend unavailable');
      await tf.ready();
    } catch (error) {
      console.warn('Piano Genie: WebAssembly unavailable, using slower CPU backend.', error);
      await tf.setBackend('cpu'); await tf.ready();
    }
    checkpoint = new URL('./vendor/piano-genie/checkpoint/', self.location.href).href;
    const response = await fetch(checkpoint + 'weights_manifest.json');
    if (!response.ok) throw new Error(`Piano Genie manifest: HTTP ${response.status}`);
    const manifest = await response.json();
    const weights = await tf.io.loadWeights(manifest, checkpoint);
    sharedWeights=weights;
    // The weights are immutable and shared; each instance owns its own LSTM state.
    // Terminating this worker releases all weights and states together.
    // This edition admits one phone. Do not initialise four unused histories;
    // the independent left hand (or another requested voice) is created once.
    await ensureModel(0);
    initialized = true;
  })();
  return loading;
}

self.onmessage = async ({data}) => {
  const {type, id} = data;
  try {
    if (type === 'init') {
      await initialize();
      postMessage({type: 'ready', id, modelCount: modelCount(), backend: tf.getBackend(), tensors: tf.memory().numTensors});
    } else if (type === 'reset') {
      const index=data.voice==='left'?5:data.track-1;
      if (initialized && index>=0 && index<6) {
        models[index]?.resetState();
        histories[index] = data.generation;
        lastNotes[index] = null;
        lastModelTimes[index] = null;
        repeatedCounts[index] = 0;
        recentNotes[index] = [];
      }
    } else if (type === 'hit') {
      const index = data.voice==='left'?5:data.track-1;
      if (!initialized) throw new Error('Piano Genie is not ready.');
      if (!Number.isInteger(index) || index < 0 || index >= 6) throw new Error('Invalid piano voice.');
      if (Date.now() > data.deadline || data.generation !== histories[index]) {
        postMessage({type: 'note', id, cancelled: true});
        return;
      }
      const model = await ensureModel(index);
      // Expired jobs never advance musical memory or emerge in a delayed burst.
      if (Date.now() > data.deadline || data.generation !== histories[index]) {
        postMessage({type: 'note', id, cancelled: true});
        return;
      }
      const repeatLimit = Number.isFinite(Number(data.repeatLimit)) ? Math.max(0, Math.min(8, Math.round(Number(data.repeatLimit)))) : 0;
      // Keep the next choice inside the real model: after the allowed repetition,
      // remove only the preceding pitch from this one inference's allowed notes.
      // A one-note range remains playable; there is no alternative to select.
      const avoidRepeat = repeatLimit > 0 && repeatedCounts[index] >= repeatLimit && data.keyList.length > 1;
      let allowedNotes = avoidRepeat ? data.keyList.filter(note => note !== lastNotes[index]) : data.keyList;
      if (data.modelOnly && data.soloFreedom && data.keyList.length >= 3) {
        // Repetition alone misses A/B/A/B loops. Temporarily leave overused
        // pitches out of this inference, but never substitute a chosen note.
        const counts = new Map();
        for (const pitch of recentNotes[index]) counts.set(pitch, (counts.get(pitch) || 0) + 1);
        if (recentNotes[index].length >= 8 && counts.size <= 2) {
          const fresh = allowedNotes.filter(pitch => (counts.get(pitch) || 0) < 4);
          if (fresh.length) allowedNotes = fresh;
        }
      }
      const keys = allowedNotes.map(note => note - 21);
      const freeBurst = data.freeGenie === true && data.kind === 'typing' && data.modelOnly;
      // Overlapping bursts share this phone's history. Give the decoder the
      // interval from its previous actual model attack, whichever burst it was.
      const timed = Number.isFinite(data.time);
      const delta = freeBurst && timed && lastModelTimes[index] !== null
        ? Math.max(0, data.time - lastModelTimes[index]) : data.deltaTime;
      model.overrideDeltaTime(delta);
      const start = performance.now();
      // Positive-temperature sampling requires at least two outcomes. A travel
      // constraint or repeat mask can leave exactly one; greedy sampling still
      // runs the same LSTM inference and advances its state for that valid note.
      const temperature = allowedNotes.length === 1 ? 0 : data.temperature;
      const note = (freeBurst ? freeGenieKey(model, keys, temperature) : model.nextFromKeyList(data.button, keys, temperature)) + 21;
      const notes = [note];
      if (data.modelOnly) {
        const count = Math.max(1, Math.min(3, Math.round(data.modelVoices || 1)));
        for (let voice = 1; voice < count; voice++) {
          // Same learned history, elapsed time zero for a simultaneous note.
          // No root/third/fifth arithmetic, chord table or pitch sequence.
          const palette = (data.harmonyKeys || data.keyList).filter(pitch => !notes.includes(pitch));
          if (!palette.length || Date.now() > data.deadline) break;
          model.overrideDeltaTime(0);
          const next = model.nextFromKeyList(data.button, palette.map(pitch => pitch - 21), palette.length === 1 ? 0 : data.temperature) + 21;
          notes.push(next);
        }
      }
      repeatedCounts[index] = note === lastNotes[index] ? repeatedCounts[index] + 1 : 1;
      lastNotes[index] = note;
      lastModelTimes[index] = timed ? data.time : null;
      recentNotes[index].push(note);
      if (recentNotes[index].length > 12) recentNotes[index].shift();
      postMessage({type: 'note', id, note, notes, inferenceMs: performance.now() - start, tensors: tf.memory().numTensors,
        ...(data.reportTypingChoice ? {typingChoiceCount:allowedNotes.length} : {})});
    }
  } catch (error) {
    postMessage({type: 'error', id, message: String(error.message || error)});
  }
};
