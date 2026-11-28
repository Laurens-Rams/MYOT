import {spotifyActionLabels} from './spotify-activity-model.js';
// Applied to one phone and reader epoch. Timing is always the router capture clock.
export const playbackLabels = Object.freeze({
  spotify_change:'Possible play (new song)', spotify_pause:'Possible pause', spotify_resume:'Possible resume',
  spotify_player:spotifyActionLabels.spotify_control
});

export function routerTime(packet) {
  const ns = packet[13];
  return typeof ns === 'string' && /^\d{1,22}$/.test(ns) && ns !== '0'
    ? Number(BigInt(ns)/1000n)/1000 : NaN;
}

export function playbackRole(name, protocol) {
  if (/^(?:spclient\.|[a-z\d-]+-spclient\.)/.test(name) && name.endsWith('.spotify.com')) return 'client';
  if (protocol === 'tcp' && /^(?:[a-z\d-]+-)?dealer\.g2\.spotify\.com$/.test(name)) return 'dealer';
  return null;
}

export function playbackPacket(p, proofs) {
  if (p[17]?.ambiguous || !Number.isSafeInteger(p[16])) return null;
  const proof = proofs.apply(p.slice(0,17))[17];
  if (proof?.service !== 'spotify' || !proof.validated) return null;
  const role = playbackRole(proof.name, p[4]);
  const client = role === 'client';
  const time = routerTime(p);
  if (!role || !Number.isFinite(time)) return null;
  return {id:p[1], client, protocol:p[4], connection:proof.connectionId, segment:p[16], decoder:p[0],
    time, bytes:proof.acceptedBytes, up:p[3]==='up'};
}

// Some selections have a compact client exchange even without a dealer reply.
// Keep its small response on the same verified QUIC connection as the request.
function compactSelections(flow, watermarks) {
  const found=[];
  for(let i=1;i<flow.length-2;i++) {
    const request=flow[i], ack=flow[i+1];
    if(!request.up || request.bytes<1480 || request.bytes>1560 || ack.up || ack.bytes!==37 ||
       ack.time-request.time>15) continue;
    let prefix=flow[i-1];
    if(prefix.up && prefix.bytes>=1000 && prefix.bytes<=1500)prefix=flow[i-2];
    if(!prefix?.up || prefix.bytes<50 || prefix.bytes>70 || request.time-prefix.time>5) continue;
    if(watermarks && !(watermarks.get(request.segment)-request.time>650)) continue;
    let response=false;
    for(let j=i+2;j<flow.length && flow[j].time-request.time<=150;j++) {
      const p=flow[j];
      if(p.bytes>=800) { response=false;break; }
      if(!p.up && p.bytes>=100 && p.bytes<=500)response=true;
    }
    if(response)found.push({id:request.id,decoder:request.decoder,label:playbackLabels.spotify_change,
      request:request.bytes,delay:null,method:'client_selection'});
  }
  return found;
}

// Live input supplies closed-through router times per segment. Offline replay has a known end.
export function matchPlayback(events, watermarks) {
  const sequences = [], requests = [], dealerGroups = new Map();
  const prefixes = new Map(), clientChanges = [], quicFlows=new Map();
  for (const e of events) {
    const key = e.segment + '/' + e.connection;
    if (e.client) {
      if(e.protocol==='udp') {
        if(!quicFlows.has(key))quicFlows.set(key,[]);
        quicFlows.get(key).push(e);
      }
      const tail = prefixes.get(key) || [];
      tail.push(e);
      if (tail.length > 4) tail.shift();
      prefixes.set(key, tail);
      if (!e.up && e.bytes === 72) {
        for (const signed of [[96,-37,-72], [96,-37,33,-72]]) {
          const last = tail.slice(-signed.length);
          if (last.length === signed.length && e.time-last[0].time <= 250 &&
              last.every((p,i) => (p.up ? p.bytes : -p.bytes) === signed[i])) {
            sequences.push({decoder:last[0].decoder, exact:signed.length===3});
            // Let the longer dealer exchange complete before judging an overlap.
            if (signed.length===3 && (!watermarks || watermarks.get(e.segment)-e.time > 650))
              clientChanges.push({id:e.id, decoder:last[0].decoder, label:playbackLabels.spotify_change,
                request:96, delay:null, method:'client_sequence'});
          }
        }
      }
      if (e.up && ((e.bytes>=1400 && e.bytes<=1600) || (e.bytes>=350 && e.bytes<=390))) requests.push(e);
    } else if (!e.up) {
      const groups = dealerGroups.get(key) || [];
      let g = groups.at(-1);
      if (!g || e.time-g.end > 40) {
        g = {id:e.id, start:e.time, decoder:e.decoder, bytes:0, segment:e.segment};
        groups.push(g);
      }
      g.bytes += e.bytes;
      g.end = e.time;
      dealerGroups.set(key, groups);
    }
  }
  const cues = [];
  for (const groups of dealerGroups.values()) {
    let lastCue = -Infinity;
    for (let i=0; i<groups.length; i++) {
      const g = groups[i];
      if (g.start-lastCue < 450) continue;
      const next = groups[i+1];
      const selection = g.bytes>=2500 && g.bytes<=5000 && next?.bytes>=9000 &&
        next.start-g.end>=70 && next.start-g.end<=250;
      if (!selection && (g.bytes<9000 || g.bytes>14500)) continue;
      const end = selection ? next.end : g.end;
      if (watermarks && !(watermarks.get(g.segment) - end > 40)) continue;
      const request = requests.findLast(e => e.segment===g.segment && e.time<=g.start &&
        g.start-e.time<=450 && (selection ? e.bytes>=1400 : e.bytes<=390));
      if (!request) continue;
      const delay = g.start-request.time;
      let label;
      if (selection && delay>=150) label=playbackLabels.spotify_change;
      else if (!selection && delay>=40 && delay<=180) label=playbackLabels.spotify_resume;
      else if (!selection && delay>=250) label=playbackLabels.spotify_pause;
      else continue;
      cues.push({id:g.id, label, decoder:g.decoder, request:request.bytes, delay:Math.round(delay),
        first:g.bytes, second:selection ? next.bytes : null});
      lastCue=g.start;
    }
  }
  for(const flow of quicFlows.values())clientChanges.push(...compactSelections(flow,watermarks));
  for (const change of clientChanges) {
    if (!cues.some(c => Math.abs(c.decoder-change.decoder) <= 450)) cues.push(change);
  }
  cues.sort((a,b)=>a.decoder-b.decoder);
  return {cues, sequences};
}

export const playbackNotes = {
  spotify_change:'Traffic resembles starting a different song. The recordings showed a two-part dealer reply, a 96/37/72-byte client sequence, or a short client request sequence followed by a small reply. Audible playback is inferred.',
  spotify_pause:'A small request followed by a dealer reply after 250–450 ms.',
  spotify_resume:'Play on the same song. A small request followed by a dealer reply after 40–180 ms.',
  spotify_player:'A two-way Spotify client exchange matched a broad control pattern.'
};

export function playbackQualifier(cue) {
  if(cue?.method==='single_song_estimate') return 'Estimated';
  return '';
}

export function playbackHistory(data,running,cue=data?.patchPlayback) {
  const age=data?.now_ms-cue?.decoder;
  if(!running || !data?.stream_id || !['active','held','waiting'].includes(data.state) ||
     data.capture_health?.capture_ready===false || data.reader_recovery?.state==='recovering' ||
     !Number.isSafeInteger(cue?.id) || !Object.values(playbackLabels).includes(cue.label) ||
     !(age>=0 && age<30000)) return null;
  return {label:[cue.label,playbackQualifier(cue),age<1000?'now':Math.floor(age/1000)+' s ago'].filter(Boolean).join(' · '),
    on:age<2500};
}

export function recentPlayback(data) {
  const age=data?.now_ms-data?.patchPlayback?.decoder;
  return age>=0 && age<12000;
}

export function playbackReadings(data,running,traffic) {
  const lights=playbackLights(data,running);
  const playback=Object.values(lights).find(light=>light.on || light.detail);
  if (!playback || traffic.spotify_control.on) return traffic;
  return {...traffic,spotify_control:{...traffic.spotify_control,...playback,available:true}};
}

export function playbackLights(data, running) {
  const cue = data?.patchPlayback;
  const age = data?.now_ms - cue?.decoder;
  const fresh = running && data?.stream_id && data.capture_health?.capture_ready !== false &&
    data.reader_recovery?.state !== 'recovering' && ['active','held','waiting'].includes(data.state) &&
    age >= 0 && age < 12000 && Number.isSafeInteger(cue?.id);
  return Object.fromEntries(Object.entries(playbackLabels).map(([key,label]) => {
    const latest = fresh && cue.label === label;
    const detail = age < 2500 ? (playbackQualifier(cue) || 'Now') :
      [playbackQualifier(cue),Math.floor(age/1000)+' s ago'].filter(Boolean).join(' · ');
    return [key, {on:!!latest && age < 2500, detail:latest ? detail : ''}];
  }));
}
