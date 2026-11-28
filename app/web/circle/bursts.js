// A display burst is local to one visible turn and the selected phone's stream.
import {flowKey, SERVICE_STYLES} from './flow-lines.js';

export const BURST_GAP_MS = 200;
export const LINK_GAP_MS = 750;

function serverOf(packet) {
  const hint = packet[17];
  if (hint && !hint.ambiguous) return hint.name || '';
  return '';
}

function laneFor(flow) {
  let hash = 0;
  for (const character of String(flow)) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) | 0;
  return (hash >>> 0) % 4;
}

// Anchor a burst pair at its first short, observed change of direction.
// Later turns between those same bursts add evidence to the existing link.
function observePayload(state, burst, packet, links) {
  const last = state.lastPayload;
  if (last && last.burst.direction !== burst.direction && packet[0] - last.packet[0] <= LINK_GAP_MS) {
    const up = burst.direction === 'up' ? burst : last.burst;
    const down = burst.direction === 'down' ? burst : last.burst;
    const key = up.id + '/' + down.id;
    const link = state.exchanges.get(key);
    if (link) {
      link.turns++;
    } else {
      const first = {from:last.burst, to:burst, exit:last.packet, entry:packet, turns:1,
        fromAtTurn:last.burst.payload, toAtTurn:burst.payload + packet[6]};
      state.exchanges.set(key,first);
      links.push(first);
    }
  }
  state.lastPayload = {burst,packet};
}

export class BurstWindow {
  constructor({maxDuration=Infinity}={}) { this.maxDuration=maxDuration;this.reset(); }

  reset() {
    this.first = this.tail = null;
    this.length = 0;
    this.states = new Map();
    this.bursts = [];
    this.links = [];
    this.owners = new Map();
    this.packetIds = new Map();
    this.duplicatePacketIds = new Set();
    this.unknownCount = 0;
    this.serviceCounts = new Map();
  }

  update(events) {
    if (this.first !== events[0] || this.length > events.length ||
        (this.length && events[this.length - 1] !== this.tail)) this.reset();
    for (let index = this.length; index < events.length; index++) this.add(events[index]);
    this.first = events[0];
    this.tail = events.at(-1);
    this.length = events.length;
    return this;
  }

  add(packet) {
    const [time, id, flow, direction, protocol, captured, payload] = packet;
    const key = flowKey(packet);
    const flags = packet[8];
    const proof = packet[18];
    const hint = proof || packet[17];
    const service = hint && !hint.ambiguous && Object.hasOwn(SERVICE_STYLES, hint.service)
      && hint.service !== 'unknown' ? hint.service : null;
    const server = serverOf(packet);
    const opening = protocol === 'tcp' && flags.includes('SYN') && !flags.includes('ACK');
    let state = this.states.get(key);
    const idle = protocol === 'udp' ? 15000 : 120000;
    if (key === null || !state || opening || state.closed || time < state.time ||
        time - state.time > idle || service !== state.service || server !== state.server) {
      state = {direction: {}, exchanges:new Map(), lastPayload:null, lane: laneFor(flow), service, server};
      if (key !== null) this.states.set(key, state);
    }
    let burst = state.direction[direction];
    if (!burst || time - burst.end > BURST_GAP_MS || time-burst.start>=this.maxDuration) {
      burst = {id, flow, direction, protocol, service, server, start: time, end: time,
        lane: state.lane, evidence: proof?.basis || packet[17]?.basis || (service ? 'Observed server name' : ''), captured: 0, payload: 0, packets: [], flags: new Set()};
      this.bursts.push(burst);
      if (!service) this.unknownCount++;
      else this.serviceCounts.set(service,(this.serviceCounts.get(service) || 0)+1);
      state.direction[direction] = burst;
    }
    if (key !== null && service && payload > 0) observePayload(state, burst, packet, this.links);
    burst.end = time;
    burst.captured += captured;
    burst.payload += payload;
    burst.packets.push(packet);
    for (const flag of flags) if (flag === 'SYN' || flag === 'FIN' || flag === 'RST') burst.flags.add(flag);
    this.owners.set(packet, burst);
    if(this.packetIds.has(id))this.duplicatePacketIds.add(id);
    this.packetIds.set(id,packet);
    state.time = time;
    state.closed = protocol === 'tcp' && (flags.includes('FIN') || flags.includes('RST'));
  }
}
