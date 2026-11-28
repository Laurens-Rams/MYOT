import { AirfieldAPI } from './api.js';
import { AppSelection } from './app-selection.js';
import { loadSwitchSettings } from './app-switch-settings.js';
import { withDisplayPhoneNames } from './phone-names.js';
import { SoundTransitions, loadSoundSettings } from './sound-transitions.js';
import { interactionAudioState } from './interaction-runtime.js';
import { instrumentOutput } from './audio-output.js';
import { OutputEffects } from './output-effects.js';
import { drumSpaceState } from './drum-space.js';
import { drumStutterState } from './drum-stutter.js';
import { neutralEffectState } from './neutral-effects.js';
import { synthActionEffects } from './synth-action-effects.js';
import { TrafficSession, trafficPlaying } from './traffic-playing.js';
import { packetSettings } from './packet-note-settings.js';
import { PianoSession } from './piano-session.js';
import { DrumSession } from './drum-session.js';
import { DrumCueAudio } from './drum-cue-audio.js';
import { DrumDistanceTempo } from './drum-distance-tempo.js';
import { GuitarSession } from './guitar-session.js';
import { DubSession } from './dub-session.js';
import { OverlapSessions } from './overlap-sessions.js';
import { BackgroundSynth } from './background-synth-session.js';
import { InteractionAudio } from './interaction-audio.js';
import { AppVoices } from './app-voices.js';
import { AppOpeningAudio } from './app-opening-audio.js';
import { AppOpeningSession } from './app-opening-session.js';
import { TrafficMusicLayers } from './traffic-music-layers.js';
import { MusicClockPublisher } from './music-clock-publisher.js';
import { musicalVisualClock } from './visual-beat.js';
import { whatsappSettings } from './whatsapp-live-settings.js';
import { browserDrums } from './browser-drums.js';
import { CirclePerform } from './circle-perform.js';

const api = new AirfieldAPI(document.querySelector('meta[name="airfield-token"]').content);
const selection = new AppSelection();
const switchPreferences = loadSwitchSettings(localStorage);
const distanceTempo = new DrumDistanceTempo();
const musicClock = new MusicClockPublisher(api);
const traffic = new TrafficSession({api});
const readMotion = () => [];
const report = message => dispatchEvent(new CustomEvent('myot:error', {detail: message}));
let state = null;
let stateReceivedAt = 0;
let fadedState = null;
let soundWanted = false;
let soundRouting = null;
let generation = 0;
let outputEffects;
let sessions = [];

const transitions = new SoundTransitions({
  onEnvelope: (track, id, envelope) => instrumentOutput.setRouteEnvelope(track, id, envelope),
  finishingFade: (track, id) => instrumentOutput.finishingFade(track, id)
});
const audioState = instrument => distanceTempo.project(transitions.view(fadedState || interactionAudioState(state), instrument));
const readTraffic = instrument => (track, now) =>
  trafficPlaying(state) || typeof instrument === 'string' && packetSettings(instrument).enabled
    ? traffic.read(track, now) : null;

function updateSoundButton() {
  const playing = soundWanted || sessions.some(session => session.enabled || session.starting);
  api.setMusicalClock(playing);
  outputEffects?.setPlaying(playing);
  dispatchEvent(new CustomEvent('myot:audio', {detail: {playing}}));
  const button = document.querySelector('#sound-toggle');
  button.textContent = playing ? 'Mute' : 'Enable sound';
  button.setAttribute('aria-pressed', String(playing));
}
const status = result => {
  if (result.state === 'error') report(result.message);
  updateSoundButton();
};
const piano = new PianoSession({api, readTraffic: readTraffic('piano'), readMotion,
  visualizeMuted: true, onNote: event => drums.pianoNote(event), onStatus: status});
const drums = new DrumSession({api, cue: new DrumCueAudio(), readMotion, readSpatialMotion: readMotion,
  readTraffic: readTraffic(['drums', 'beat', 'jazzdrums']),
  readRouteGain: (track, now) => transitions.gain(track, 'drums', now * 1000),
  readResonator: track => outputEffects?.resonator(track), onStatus: status,
  clock: track => {
    if (distanceTempo.bpm != null && (distanceTempo.following || !state?.graph?.graph?.studio?.overrides?.[track - 1])) return distanceTempo;
    const clock = piano.clock.overrides.get(track) || piano.clock;
    if (!piano.enabled) return null;
    if (clock.settings.jazz && clock.jam.anchor !== null) return clock.jam;
    const bpm = clock.settings.rhythm.bpm;
    const origin = clock.nextBeat - clock.gridStep * clock.interval;
    return Number.isFinite(origin) ? {bpm, beatAt: at => (at - origin) * bpm / 60, timeFor: beat => origin + beat * 60 / bpm} : null;
  }
});
const guitar = new GuitarSession({api, onStatus: status});
const synth = new OverlapSessions(['synth'], (id, onStatus) =>
  new DubSession({api, readSharedChord: () => synth.sessions.get('synth')?.voices.find(v => v.control?.valid && v.bedNotes?.length)?.bedNotes || [],
    router: instrumentOutput.scoped(id), readSpatialMotion: readMotion, readMotion, readTraffic: readTraffic(id), onStatus}), {keepOutput: true, onStatus: status});
const appVoices = new AppVoices({api, owner: piano.owner, onError: report, onStatus: status});
const openingAudio = new AppOpeningAudio({piano: piano.engine.audio, onError: report});
const appOpenings = new AppOpeningSession({audio: openingAudio,
  layers: new TrafficMusicLayers({audio: openingAudio}), beatAt: at => distanceTempo.beatAt(at)});
const background = new BackgroundSynth({report, readChord: () => {
  const voice = synth.sessions.get('synth')?.voices.find(v => v.control?.valid && v.bedNotes?.length);
  return voice ? {bedNotes: voice.bedNotes, bedUpperNotes: voice.activityBase?.bedUpperNotes || voice.fieldBase?.bedUpperNotes || []} : {};
}});
const neutral = new InteractionAudio({api, readMotion, readBurst: (track, now) => traffic.readNeutral(track, now), report});
sessions = [piano, drums, guitar, synth, appVoices, background, neutral];
for (const session of sessions) session.owner = piano.owner;
outputEffects = new OutputEffects({api, router: instrumentOutput, readMotion, readShake: () => [],
  readDrumTracks: () => drums.resonatorTracks,
  state: () => drumSpaceState(drumStutterState(neutralEffectState(audioState())))});
instrumentOutput.onError = message => {stopAudio(); report(message);};
piano.engine.audio.onNoteScheduled = (track, lead) => transitions.noteScheduled(track, 'piano', lead);

const circle = new CirclePerform({container: document.querySelector('#app'), api,
  state: () => distanceTempo.project(state), readClock: () => musicalVisualClock({
    drums, piano, sharedClock: distanceTempo, playing: soundWanted,
    bpm: state?.graph?.graph?.studio?.shared?.bpm || 125
  })});

function stopAudio() {
  generation++;
  soundWanted = false;
  piano.engine.audio.keepOutputOpen = false;
  appOpenings.stop();
  musicClock.stop();
  synthActionEffects.setPlaying(false);
  for (const session of sessions) session.stop();
  browserDrums.stop();
  outputEffects.setPlaying(false);
  updateSoundButton();
}
function updateAudio() {
  if (!state) return;
  const interaction = interactionAudioState(state);
  distanceTempo.update(interaction, performance.now() / 1000);
  musicClock.update(distanceTempo.visual(), soundWanted);
  const mix = audioState();
  appOpenings.update(interaction, {enabled: soundWanted, receivedAt: stateReceivedAt});
  background.update(mix);
  instrumentOutput.textures.state(mix, soundWanted, {routeState: audioState});
  traffic.update(interaction, soundWanted);
  neutral.update(mix, {fieldState: state, neutralState: audioState('neutral')});
  synth.update(audioState);
  guitar.update(audioState('guitar'));
  drums.update(audioState(['drums', 'beat', 'jazzdrums']), {transitions: soundWanted});
  piano.update(audioState('piano'));
  appVoices.update(mix, {enabled: soundWanted});
}
function instrumentReady(id, track) {
  if (id === 'guitar') return guitar.enabled && !!guitar.voices[track - 1];
  if (['synth'].includes(id)) return synth.ready(id);
  return !!({piano, drums, beat: drums, jazzdrums: drums, guitar, neutral}[id]?.enabled);
}
function entryWait(id, track) {
  if (id === 'drums') return appOpenings.drumEntryWait(track, state, stateReceivedAt);
  if (id !== 'piano' || !whatsappSettings().enabled) return 0;
  const studio = state?.graph?.graph?.studio;
  const bpm = Number(studio?.overrides?.[track - 1]?.bpm || studio?.shared?.bpm) || 120;
  return Math.min(600, 60000 / Math.max(1, bpm));
}
function startInstruments() {
  if (!soundWanted || state?.output?.panic) return Promise.resolve();
  const graphs = Object.fromEntries(['piano', 'drums', 'jazzdrums', 'beat', 'guitar'].map(id => [id, audioState(id)?.graph?.graph]));
  const enabled = id => graphs[id]?.nodes.find(n => n.id === id)?.params.enabled !== false;
  const tasks = [neutral.start(), background.start(), synth.start(), appOpenings.start()];
  const start = (session, active) => {
    if (active) tasks.push(session.start());
    else if (session.enabled || session.starting) session.stop();
  };
  start(piano, enabled('piano') && graphs.piano?.edges.some(e => e.source.startsWith('track-') && ['genie', 'jazz'].includes(e.target)));
  start(drums, ['drums', 'beat', 'jazzdrums'].some(id => enabled(id) && graphs[id]?.studio?.assignments.includes(id)));
  start(guitar, enabled('guitar') && graphs.guitar?.studio?.assignments.includes('guitar'));
  return Promise.all(tasks).finally(updateSoundButton);
}
function receive(next) {
  if (state?.graph?.session === next.graph?.session && state.graph.revision > next.graph.revision) return;
  stateReceivedAt = performance.now();
  state = selection.update(withDisplayPhoneNames(next), switchPreferences);
  dispatchEvent(new CustomEvent('myot:state', {detail: state}));
  fadedState = transitions.update(interactionAudioState(state), {enabled: soundWanted,
    seconds: loadSoundSettings().fadeSeconds, ready: instrumentReady, waitForNote: entryWait});
  updateAudio();
  updateSoundButton();
  const effective = audioState();
  const routing = JSON.stringify([effective?.graph?.graph?.edges, effective?.graph?.graph?.studio?.assignments, transitions.signature()]);
  if (routing !== soundRouting) {
    soundRouting = routing;
    if (soundWanted) void startInstruments().catch(reportError);
  }
}
function reportError(error) {if (!error.cancelled) report(error.message);}

document.querySelector('#sound-toggle').onclick = async () => {
  if (soundWanted || sessions.some(session => session.enabled || session.starting)) {
    stopAudio();
    try {receive(await api.command('panic'));} catch (error) {reportError(error);}
    return;
  }
  if (!state) return;
  const current = generation;
  soundWanted = true;
  updateSoundButton();
  try {
    void appOpenings.start().catch(reportError);
    if (loadSoundSettings().appVoices) void appVoices.output.prepare().catch(reportError);
    void drums.prepareMappedAudio(state.graph?.graph?.studio).catch(reportError);
    const resumed = await api.command('resume');
    if (current !== generation || !soundWanted) return;
    receive(resumed);
    await startInstruments();
    if (current !== generation || !soundWanted) return;
    const graph = state.graph.graph;
    const mapped = new Set([...graph.studio.assignments, ...Object.values(graph.studio.activity_map || {})]);
    const uses = id => mapped.has(id) && graph.nodes.find(node => node.id === id)?.params.enabled !== false;
    if (uses('piano') && instrumentOutput.lastSampleRate) void Promise.all([
      piano.engine.audio.prepareOutput(), piano.engine.prepareSamples(instrumentOutput.lastSampleRate), piano.engine.prepareVisuals()
    ]).catch(reportError);
    void synth.warm([...mapped].filter(uses)).catch(reportError);
    if (uses('guitar')) void guitar.warm((state.devices || []).filter(d => d.admitted).map(d => d.track + 1)).catch(reportError);
  } catch (error) {
    if (current !== generation) return;
    stopAudio(); reportError(error);
  }
};
api.poll(receive, error => {
  if (state) receive({...state, connection_lost: true, running: false, devices: [],
    graph: {...state.graph, tracks: state.graph.tracks.map(track => ({...track, active: false, fresh: false}))},
    source: {...state.source, state: 'error', message: 'Connection to the local tool was interrupted.'}});
  reportError(error);
});
addEventListener('myot:unlock', () => {
  void browserDrums.start().catch(reportError);
  void openingAudio.start().catch(reportError);
  void piano.engine.audio.prepareOutput().catch(reportError);
});
addEventListener('myot:stop-audio', stopAudio);
addEventListener('pagehide', () => {
  stopAudio(); circle.destroy(); api.stopPolling(); traffic.destroy(); outputEffects.destroy();
  for (const session of sessions) session.destroy?.();
});
