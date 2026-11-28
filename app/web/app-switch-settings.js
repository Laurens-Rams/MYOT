export const SWITCH_STORAGE_KEY = 'airfield-app-switching-v1';

export const SWITCH_CONTROLS = [
  {key:'confirmSeconds', label:'Confirmation time', unit:'s', min:.25, max:3, step:.25, initial:.75,
    help:'The app title, Auto instrument and app voice share this decision. Fresh Maps typing/search and Spotify browsing/scrolling patterns can switch immediately without a byte lead. Repeated named Maps exchanges and Spotify Controls use this confirmation span; a new Maps receiver choice with a fresh Maps exchange can also switch immediately. One isolated control/exchange, streaming downloads and simultaneous competing actions do not use that shortcut. Lower this time for faster changes. Raise it if the app flickers. A new WhatsApp typing sequence, outgoing send/upload or client-led opening can switch immediately. Incoming WhatsApp traffic and the receiver nomination alone keep an established other app selected. Later typing pulses leave Instagram’s confirmation running. A new receiver choice plus a fresh Instagram traffic lead can finish the return immediately. If Instagram goes quiet, a fresh typing pulse can bring WhatsApp back. When both apps meet Minimum exchange, a switch based on volume waits twice as long unless the receiver also picks the new app.'},
  {key:'leadRatio', label:'Traffic lead', unit:'×', min:1.5, max:8, step:.5, initial:3,
    help:'For Instagram, WhatsApp, Google Maps and YouTube, compare the last two seconds of traffic attributed to each app. At 3×, the new app needs three times as many bytes as the next busiest. Lower allows closer contests to switch. Higher favours the current title.'},
  {key:'minKiB', label:'Minimum exchange', unit:'KiB', min:1, max:32, step:1, initial:4,
    help:'Combined upload and download over two seconds for a volume-based switch. Both directions must appear, with two quarter-second samples of at least one eighth of this amount. Lower admits lighter traffic. Higher filters small background exchanges. This byte floor applies to volume switching; WhatsApp also needs outgoing action or client-led opening evidence to replace another app. The separate qualified Maps/Spotify path retains its own request/reply checks. After Instagram finishes loading, a fresh, named two-way WhatsApp exchange can qualify on the next quiet quarter-second update.'},
  {key:'quietSeconds', label:'Quiet hold', unit:'s', min:1, max:15, step:.5, initial:8,
    help:'How long recent two-way activity protects the current service from a competing title. A clear traffic lead can switch sooner. A name alone lasts up to four seconds. WhatsApp gets twice this time after a chat action or a burst on its chat connection. Reading pause can keep an established app selected longer before Neutral. This does not tell us which app is on screen.'},
  {key:'readingSeconds', label:'Reading pause', unit:'s', min:0, max:90, step:5, initial:30,
    help:'Keep established Instagram, WhatsApp and Google Maps selected for at least this long after qualifying activity, even if the receiver reports quiet. Fresh evidence for another app can switch sooner. Action lights and strength still expire normally. Missing input clears the selection. This favours quiet reading over a quick return to Neutral, so an app can also linger after Home. Zero restores the shorter Quiet hold alone.'},
];
export const SWITCH_DEFAULTS = Object.freeze(Object.fromEntries(SWITCH_CONTROLS.map(f => [f.key,f.initial])));

export function switchSettings(value) {
  return Object.fromEntries(SWITCH_CONTROLS.map(({key,min,max,step,initial}) => {
    const n = value?.[key];
    const bounded = Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : initial;
    return [key, min + Math.round((bounded - min) / step) * step];
  }));
}

export function loadSwitchSettings(storage) {
  try { return switchSettings(JSON.parse(storage.getItem(SWITCH_STORAGE_KEY))); }
  catch { return {...SWITCH_DEFAULTS}; }
}

export function saveSwitchSettings(storage, value) {
  storage.setItem(SWITCH_STORAGE_KEY, JSON.stringify(switchSettings(value)));
}
