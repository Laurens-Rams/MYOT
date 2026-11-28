import {SWITCH_DEFAULTS} from './app-switch-settings.js';
import {VOICE_NOTE_TIMEOUT_MS} from './whatsapp-action-guard.js';

// A reading allowance only delays Neutral. It never supplies action evidence
// or blocks the separate, fresh-evidence comparison with another app.
export function appQuietWindow(model, data, prefs, name=model.primary) {
  const hold=prefs.quietSeconds*1000, now=data.now_ms;
  let deadline=Math.max(model.lastTraffic+hold,model.lastContact+Math.min(hold,4000));
  let delay=hold;
  if(name==='WhatsApp') {
    deadline=Math.max(deadline,model.lastContact+hold,model.lastChatActivity+2*hold,model.actionPriorityUntil);
    if(model.lastChatActivity+2*hold>=now)delay=2*hold;
    const voice=data.chat_clues?.voice_note_evidence,pulse=voice?.last;
    if(data.chat_clues?.usable && voice?.state==='recording_like' &&
        pulse?.kind==='voice_note_recording_pulse' && pulse.start_ms>=Math.max(model.since,model.actionFloor) &&
        pulse.emitted_ms<=now && now-pulse.start_ms<VOICE_NOTE_TIMEOUT_MS) {
      deadline=Math.max(deadline,pulse.start_ms+VOICE_NOTE_TIMEOUT_MS);delay=Math.max(delay,VOICE_NOTE_TIMEOUT_MS);
    }
  }
  const ordinaryDeadline=deadline;
  const reading=1000*(Number.isFinite(prefs.readingSeconds)?prefs.readingSeconds:SWITCH_DEFAULTS.readingSeconds);
  const anchor=Math.max(model.lastTraffic,name==='WhatsApp'?model.lastChatActivity:-Infinity);
  if(['Instagram','WhatsApp','Google Maps'].includes(name) && Number.isFinite(anchor)) {
    deadline=Math.max(deadline,anchor+reading);delay=Math.max(delay,reading);
  }
  return {deadline,delay,reading:now>ordinaryDeadline && now<=deadline};
}
