// Short display names. Recognition confidence and individual readings remain
// in inspection; shortening a caption does not strengthen its evidence.
import {spotifyActionLabels} from '../spotify-activity-model.js';
export const CUE_LABELS=Object.freeze({
  text_send:'Message sent',send:'Message sent',send_candidate:'Possible send',receive:'Message received',
  photo_like_send:'Photo sent',media_upload:'Media upload',typing:'Typing',typing_pulse:'Typing',
  voice_note_recording_pulse:'Voice note',voice_note_pause_pulse:'Voice note stop',
  call:'Call',audio:'Call audio',video:'Call video',call_answered:'Call answered?',video_call_answered:'Video call answered?',feed:'Scrolling',downloads:'Downloading',
  maps_voice:'Voice search',maps_typing:'Typing',maps_search:'Search',maps_loading:'Loading',maps_exchanges:'Exchanges',maps_strength:'Maps traffic',
  ...spotifyActionLabels,spotify_loading:'Loading',spotify_strength:'Spotify traffic'
});
export const isVoice=action=>['voice_note_recording_pulse','voice_note_pause_pulse'].includes(action.kind);
export const isSpotifyAction=kind=>Object.hasOwn(spotifyActionLabels,kind);
export const isMainCue=action=>!['media','maps_exchanges','maps_strength','spotify_strength'].includes(action.kind);
export const cueFamily=kind=>['text_send','send'].includes(kind)?'message_sent':kind;
