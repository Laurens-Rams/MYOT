// Independent local sampler. Source and output buffers use AudioContext.sampleRate.
// Hann-windowed grains separate sample position from playback pitch.
class PullSampler extends AudioWorkletProcessor {
  constructor({prepareStringProfile=true}={}) {
    super();
    this.sample = new Float32Array(0);
    this.leaseFrames = Infinity;
    this.mode = 'string'; this.target = 0; this.position = 0;
    this.semitones = 0; this.pitch = 0; this.gate = 0; this.envelope = 0;
    this.texture = 0; this.textureMix = 0; this.responseMs = 35; this.lingerMs = 450;
    this.cursor = 0; this.grains = []; this.nextGrain = 0; this.telemetry = 0;
    this.originalProfile = prepareStringProfile ? this.makeProfile(0) : null;
    this.stringProfile = this.originalProfile;
    this.port.onmessage = ({data}) => {
      if (Number.isFinite(data.leaseMs)) this.leaseFrames = Math.max(0, data.leaseMs) * sampleRate / 1000;
      if (data.sample) {this.sample = data.sample; this.cursor = 0; this.grains = []; this.nextGrain = 0; this.envelope = 0;}
      if (data.mode && data.mode !== this.mode) {this.mode = data.mode; this.grains = []; this.nextGrain = 0; this.envelope = 0;}
      if (Number.isFinite(data.position)) this.target = Math.max(0, Math.min(1, data.position));
      if (Number.isFinite(data.semitones)) this.semitones = Math.max(-36, Math.min(36, data.semitones));
      if (Number.isFinite(data.texture)) {
        const texture = Math.max(0, Math.min(1, data.texture));
        if (texture !== this.texture) {this.texture = texture; this.stringProfile = this.makeProfile(texture);}
      }
      if (Number.isFinite(data.responseMs)) this.responseMs = Math.max(5, Math.min(250, data.responseMs));
      if (Number.isFinite(data.lingerMs)) this.lingerMs = Math.max(50, Math.min(3000, data.lingerMs));
      if (data.gate !== undefined) this.gate = data.gate ? 1 : 0;
      if (data.reset) {this.cursor = 0; this.position = this.target; this.grains = []; this.nextGrain = 0; this.envelope = 0;}
    };
  }
  makeProfile(texture) {
    const size=Math.round(sampleRate*(.095-.073*texture));
    return {size,hop:Math.round(size/(4-2.7*texture)),texture,
      window:Float32Array.from({length:size},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(size-1)))};
  }
  read(position) {
    const n = this.sample.length;
    if (n < 2) return 0;
    const p = ((position % n) + n) % n, i = Math.floor(p), f = p-i;
    return this.sample[i]*(1-f)+this.sample[(i+1)%n]*f;
  }
  tape(position) {
    // Fade both ends of the loop; source trimming preserves short leading breaths.
    const n=this.sample.length, edge=Math.min(sampleRate*.012,n*.08);
    const fade=Math.min(1,position/edge,(n-position)/edge);
    return this.read(position)*Math.max(0,fade);
  }
  align(start,rate) {
    // Find a nearby phase match for the newest overlapping grain. This avoids
    // hollow cancellations and the hop-rate buzz of unaligned frozen grains.
    if(!this.grains.length)return start;
    const previous=this.grains[this.grains.length-1];
    const reference=previous.start+previous.age*previous.rate;
    if(Math.abs(reference-start)<.5)return start;
    const radius=Math.round(sampleRate*.016),count=48,stride=4;
    let referenceEnergy=0;
    const referenceSamples=new Float32Array(count);
    for(let j=0;j<count;j++){const v=this.read(reference+j*stride*previous.rate);referenceSamples[j]=v;referenceEnergy+=v*v;}
    if(referenceEnergy<.00001)return start;
    const score=offset=>{
      let dot=0,energy=0;
      for(let j=0;j<count;j++){const v=this.read(start+offset+j*stride*rate);dot+=v*referenceSamples[j];energy+=v*v;}
      return dot/Math.sqrt(Math.max(1e-12,energy*referenceEnergy))-.003*Math.abs(offset)/radius;
    };
    let best=0,bestScore=score(0);
    for(let offset=-radius;offset<=radius;offset+=8){const s=score(offset);if(s>bestScore){bestScore=s;best=offset;}}
    const coarse=best;
    for(let offset=coarse-7;offset<=coarse+7;offset++){const s=score(offset);if(s>bestScore){bestScore=s;best=offset;}}
    return start+best;
  }
  process(_inputs, outputs) {
    const output=outputs[0]; if(!output?.length) return true;
    const frames=output[0].length, n=this.sample.length;
    this.leaseFrames -= frames;
    if (this.leaseFrames <= 0) {
      this.gate = 0; this.envelope = 0; this.grains = [];
      for (const channel of output) channel.fill(0);
      return true;
    }
    const isString=this.mode==='string',profile=isString?this.stringProfile:this.originalProfile;
    const response=isString?this.responseMs/1000:.035;
    const smooth=1-Math.exp(-1/(sampleRate*response)),pitchSmooth=1-Math.exp(-1/(sampleRate*(isString?response+.010:.045)));
    // Linger specifies the time to fall by 60 dB, after the movement gate closes.
    const release=isString?this.lingerMs/(1000*Math.log(1000)):.065;
    const envStep=1-Math.exp(-1/(sampleRate*(this.gate ? .012 : release)));
    const textureSmooth=1-Math.exp(-1/(sampleRate*.020));
    let peak=0;
    for(let i=0;i<frames;i++) {
      this.textureMix+=((isString?this.texture:0)-this.textureMix)*textureSmooth;
      this.position+=(this.target-this.position)*smooth;
      this.pitch+=(this.semitones-this.pitch)*pitchSmooth;
      const rate=2**(this.pitch/12);
      this.envelope+=(this.gate-this.envelope)*envStep;
      let value=0;
      if(n>1 && this.envelope>0.00001) {
        if(this.mode==='tape') {
          value=this.tape(this.cursor); this.cursor=(this.cursor+rate)%n;
        } else {
          if(this.nextGrain--<=0) {
            // String scans a bounded region: its last grain ends at the clip end.
            const start=isString ? this.position*Math.max(0,n-profile.size*rate) : this.cursor;
            // Keep each grain's own window when controls change mid-sound.
            this.grains.push({start:this.align(start,rate),age:0,rate,profile}); this.nextGrain=profile.hop-1;
          }
          let weight=0;
          for(const grain of this.grains) {
            const w=grain.profile.window[grain.age]||0;
            value+=this.read(grain.start+grain.age*grain.rate)*w; weight+=w; grain.age++;
          }
          const texture=isString?this.textureMix:0;
          const denominator=weight+texture*Math.max(0,1-weight);
          value=weight>.0001 ? value/denominator : 0;
          this.grains=this.grains.filter(g=>g.age<g.profile.size);
          if(this.mode==='pitch') this.cursor=(this.cursor+1)%n;
        }
      } else if(this.grains.length) {this.grains=[];this.nextGrain=0;}
      const s=value*this.envelope;peak=Math.max(peak,Math.abs(s));
      for(const channel of output) channel[i]=Number.isFinite(s) ? s : 0;
    }
    this.telemetry+=frames;
    if(this.telemetry>=sampleRate/30){this.telemetry=0;this.port.postMessage({position:this.mode==='string'?this.position:(n?this.cursor/n:0),level:this.envelope,peak});}
    return true;
  }
}
registerProcessor('pull-sampler',PullSampler);
export {PullSampler};
