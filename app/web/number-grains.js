import { digitalGlyph } from './digital-numerals.js';
import {phoneGrainColour,phoneGrainScale,phoneGrainLight} from './movement-grains.js';
import { normalizeNumberLook } from './number-look.js';
import {normalizeMovementLook} from './movement-look.js';
import { pianoColorRGB } from './piano-look.js';
import {ORIGINAL_GRAIN_FINISH,grainLight} from './grain-finish.js';
// The numerals travel through a persistent field: nearby grains are pulled in,
// lag behind the strokes, and settle back into their neighbourhood on release.
export const numberSize = (width, height) => Math.max(78, Math.min(150, width / 9, height / 5.2));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = v => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };
const scatter = seed => { const v = Math.sin(seed * 614.9 + 5.7) * 43758.5453; return v - Math.floor(v); };

export class NumberGrains {
  constructor() {
    this.points = []; this.glyphs = new Map();
    this.strokeIndices = new WeakMap(); this.strokeNeighbours = new WeakMap();
    this.strokeContours = new WeakMap(); this.contourNeighbours = new WeakMap();
    this.look = normalizeNumberLook();
    this.motionTime = 0;
    this.movementLook=null;
    this.pianoGuards = new WeakMap();
  }

  setLook(value) {
    const next = normalizeNumberLook(value);
    if (Object.keys(next).every(key => next[key] === this.look[key])) return;
    this.look = next;
    this.refreshVisibility();
  }

  refreshVisibility(){
    for(const grain of this.points)grain.visibleSeed=grain.visibilitySeed<.48*(grain.fringe?this.look.border:grain.contour&&(!this.movementLook||this.preserveStrokes)?this.look.contour:this.look.inside);
  }

  setMovementLook(value=null,{preserveStrokes=false}={}){
    const next=value?normalizeMovementLook(value):null,previous=this.movementLook;
    const changedMode=this.preserveStrokes!==preserveStrokes;
    if(!changedMode&&(next&&previous&&Object.keys(next).every(k=>next[k]===previous[k])||!next&&!previous))return;
    this.preserveStrokes=preserveStrokes;
    this.movementLook=next;
    if(changedMode||!!next!==!!previous)for(const grain of this.points)grain.shape=null;
    this.refreshVisibility();
  }

  setPianoLook(value,color='#0082fc',matchNumbers=true) {
    this.pianoLook=normalizeNumberLook(value);this.pianoMatchNumbers=matchNumbers;
    if(this.pianoColor!==color){
      this.pianoColor=color;
      const rgb=pianoColorRGB(color).map(c=>c*255),blue=[0,130,252];this.pianoRGB=rgb;
      this.pianoColors=Array.from({length:17},(_,i)=>`rgb(${blue.map((c,j)=>Math.round(c+(rgb[j]-c)*i/16)).join(',')})`);
    }
  }

  setPianoMotion(clarity=0,source=null) {
    this.pianoClarity=clamp(clarity,0,1);
    this.pianoSource=source;
    this.pianoGuard=null;
    if(!source?.glyph?.length||source.life<.01||this.pianoClarity<.001)return;
    let mask=this.pianoGuards.get(source.glyph);
    if(!mask){
      // Cache a small, softly expanded stroke mask. This protects the actual
      // blue strokes without cutting a rectangular hole through the keyboard.
      const x0=Math.floor(Math.min(...source.glyph.map(p=>p[0]))/4)-4;
      const y0=Math.floor(Math.min(...source.glyph.map(p=>p[1]))/4)-4;
      const width=Math.ceil(Math.max(...source.glyph.map(p=>p[0]))/4)-x0+5;
      const height=Math.ceil(Math.max(...source.glyph.map(p=>p[1]))/4)-y0+5;
      const data=new Uint8Array(width*height);
      for(const [x,y]of source.glyph){
        const gx=Math.round(x/4)-x0,gy=Math.round(y/4)-y0;
        for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
          const col=gx+dx,row=gy+dy;if(col<0||col>=width||row<0||row>=height)continue;
          const value=Math.round(255*(1-smooth((Math.hypot(dx,dy)-1)/3)));
          const index=row*width+col;if(value>data[index])data[index]=value;
        }
      }
      mask={x0,y0,width,height,data};this.pianoGuards.set(source.glyph,mask);
    }
    this.pianoGuard={...mask,x:source.x,y:source.y};
  }

  pianoClearance(x,y) {
    const g=this.pianoGuard;if(!g)return 1;
    const px=(x-g.x)/4-g.x0,py=(y-g.y)/4-g.y0;
    const col=Math.floor(px),row=Math.floor(py);
    if(col<0||row<0||col>=g.width-1||row>=g.height-1)return 1;
    const fx=px-col,fy=py-row,i=row*g.width+col;
    const mask=(g.data[i]*(1-fx)+g.data[i+1]*fx)*(1-fy)+(g.data[i+g.width]*(1-fx)+g.data[i+g.width+1]*fx)*fy;
    return 1-.9*this.pianoClarity*mask/255;
  }

  resize(width, height) {
    if (this.width === width && this.height === height) return;
    this.width = width; this.height = height;
    const count = clamp(Math.round(width * height / 35), 4800, 28000);
    let seed = 901;
    const random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
    this.points = Array.from({length: count}, () => {
      const hx = 22 + random() * Math.max(1, width - 44), hy = random() * height;
      const grainSeed = random(), variation = scatter(grainSeed);
      // Keep the existing loose cohort. Part of the former fill instead
      // follows the actual contour, leaving a lighter interior.
      const fringe = variation < .36, contour = !fringe && variation < .72;
      const visibilitySeed = scatter(grainSeed + .83);
      const visibleSeed = visibilitySeed < .48 * (fringe ? this.look.border : contour&&(!this.movementLook||this.preserveStrokes) ? this.look.contour : this.look.inside);
      return {hx, hy, x: hx, y: hy, vx: 0, vy: 0, seed: grainSeed, light: 0, glow: 0,
        owner: null, shape: null, target: 0, walkAt: 0, anchorX: null, anchorY: null,
        fringe, contour, visibleSeed, visibilitySeed,
        size: 2.1 + scatter(grainSeed + .37) * .7};
    });
  }

  glyph(label, size) {
    const key = `${this.look.font}:${this.look.weight}:${label}:${size.toFixed(2)}`;
    if (this.glyphs.has(key)) return this.glyphs.get(key);
    const points = digitalGlyph(label, size, this.look.font, this.look.weight);
    // At most 101 current proximity values per size; don't retain past sizes.
    if (this.glyphs.size >= 110) this.glyphs.clear();
    this.glyphs.set(key, points);
    return points;
  }

  contours(glyph) {
    let result = this.strokeContours.get(glyph);
    if (result) return result;
    const cells = new Set(glyph.map(([x, y]) => `${x}:${y}`));
    const indices = [];
    glyph.forEach(([x, y], i) => {
      if (!cells.has(`${x-4}:${y}`) || !cells.has(`${x+4}:${y}`) ||
          !cells.has(`${x}:${y-4}`) || !cells.has(`${x}:${y+4}`)) indices.push(i);
    });
    result = {indices, set: new Set(indices)};
    this.strokeContours.set(glyph, result);
    return result;
  }

  neighbours(glyph, contourOnly = false) {
    const cache = contourOnly ? this.contourNeighbours : this.strokeNeighbours;
    let result = cache.get(glyph);
    if (result) return result;
    const indices = new Map(glyph.map(([x, y], i) => [`${x}:${y}`, i]));
    const boundary = contourOnly ? this.contours(glyph).set : null;
    result = glyph.map(([x, y], i) => {
      const nearby = [];
      for (let dy = -12; dy <= 12; dy += 4) for (let dx = -12; dx <= 12; dx += 4) {
        if ((!dx && !dy) || dx * dx + dy * dy > 160) continue;
        const index = indices.get(`${x + dx}:${y + dy}`);
        if (index !== undefined && (!boundary || boundary.has(index))) nearby.push(index);
      }
      return nearby.length ? nearby : [i];
    });
    cache.set(glyph, result);
    return result;
  }

  step(sources, dt, time, reducedMotion = false) {
    // Advance internal movement independently of source positions and without
    // a phase jump when the movement slider changes.
    this.motionTime += Math.max(0, time - (this.lastTime ?? time)) * this.look.motion;
    this.lastTime = time; time = this.motionTime;
    sources = sources.filter(s => s.life > .002 && s.glyph.length);
    const elapsed = clamp(dt, 0, .05), steps = Math.ceil(elapsed * 120), h = elapsed / Math.max(1, steps);
    for (const grain of this.points) {
      const followsContour=grain.contour&&(!this.movementLook||this.preserveStrokes);
      if (!grain.visibleSeed && grain.glow < .001) {
        grain.light=0;grain.owner=null;grain.shape=null;grain.heat=0;
        grain.x=grain.hx;grain.y=grain.hy;grain.vx=grain.vy=0;
        continue;
      }
      let best = 0, priority = 0, source = null;
      // Home-based recruitment lets the moving number pick up new grains and
      // leave old ones behind. Different capture thresholds soften the edge.
      for (const s of sources) {
        // Piano grains belong to one visible note until its release finishes.
        // Numerals retain their original free recruitment behaviour.
        if(this.lockOwners&&grain.owner){
          if(grain.owner!==(s.id??s))continue;
          source=s;best=Math.min(1,s.life*4);break;
        }
        const dx=grain.hx-s.x,dy=grain.hy-s.y,distanceSquared=dx*dx+dy*dy;
        if (distanceSquared >= s.reach*s.reach) continue;
        const distance = Math.sqrt(distanceSquared);
        const pull = (1 - smooth((distance / s.reach - .65) / .35)) * Math.min(1, s.life * 4);
        const local = pull * (1 - .18 * distance / s.reach) * (grain.owner === (s.id ?? s) ? 1.06 : 1);
        if (local > priority && pull > .12 + grain.seed * .18) { best = pull; priority = local; source = s; }
      }
      if (!source && grain.glow < .001) {
        grain.light=0;grain.owner=null;grain.shape=null;grain.heat=0;
        grain.x=grain.hx;grain.y=grain.hy;grain.vx=grain.vy=0;
        continue;
      }
      const heat=clamp(source?.colourLevel??source?.motionLevel??0,0,1);
      grain.heat=source?heat:(grain.heat||0)*Math.exp(-elapsed*3);
      grain.motionPhase=source?.motionLevel===undefined?0:(grain.motionPhase||0)+(reducedMotion?0:elapsed*heat*5*this.look.motion);
      const phase = grain.seed * Math.PI * 2;
      const drift = reducedMotion ? 0 : 1;
      let tx = grain.hx + Math.sin(time * .32 + phase) * 7 * drift;
      let ty = grain.hy + Math.cos(time * .27 + phase * 1.7) * 5 * drift;
      let carryX = 0, carryY = 0;
      if (source) {
        const owner = source.id ?? source;
        const contour = followsContour ? this.contours(source.glyph) : null;
        if (grain.owner !== owner || grain.shape !== source.glyph) {
          let retained = null;
          if (grain.owner === owner && grain.shape && scatter(grain.seed + 2.4) < .78) {
            let indices = this.strokeIndices.get(source.glyph);
            if (!indices) {
              indices = new Map(source.glyph.map(([x, y], index) => [`${x}:${y}`, index]));
              this.strokeIndices.set(source.glyph, indices);
            }
            const old = grain.shape[grain.target];
            retained = indices.get(`${old[0]}:${old[1]}`) ?? null;
            if (contour && !contour.set.has(retained)) retained = null;
          }
          // Pick a nearby stroke from a distributed sample, then keep that
          // destination. Shared strokes survive a value change; a minority
          // redistributes so newly added segments can collect grains too.
          if (retained !== null) grain.target = retained;
          else {
            let nearest = Infinity;
            for (let i = 0; i < 3; i++) {
              const slot = Math.floor((grain.seed + i / 3) % 1 * (contour ? contour.indices.length : source.glyph.length));
              const index = contour ? contour.indices[slot] : slot;
              const point = source.glyph[index];
              const distance = (source.x + point[0] - grain.x) ** 2 + (source.y + point[1] - grain.y) ** 2;
              if (distance < nearest) { nearest = distance; grain.target = index; }
            }
          }
          grain.owner = owner; grain.shape = source.glyph;
          grain.walkAt = time + .16 + .26 * grain.seed;
        } else if (!reducedMotion && time >= grain.walkAt) {
          // Circulate through neighbouring stroke cells instead of pinning
          // each grain to one pixel once it has reached the numeral.
          const choices = this.neighbours(source.glyph, followsContour)[grain.target];
          grain.target = choices[Math.floor(scatter(grain.seed + grain.walkAt * .31) * choices.length)];
          // Advance the clock rather than accumulating one frame of delay at
          // every turn. Skip missed history after a paused/background tab.
          grain.walkAt += .16 + .26 * grain.seed;
          if (grain.walkAt < time) grain.walkAt = time + .16 + .26 * grain.seed;
        }
        const target = source.glyph[grain.target];
        const expansion=1+(this.movementLook?.expansion||0)*heat;
        tx = source.x + target[0]*expansion;
        ty = source.y + target[1]*expansion;
        if(!reducedMotion&&heat>0){
          // Keep the core legible; loose grains draw the directional swipe.
          const tail=grain.fringe ? .3+grain.seed*.9 : grain.seed*.06;
          tx-=(source.swipeX||0)*tail;ty-=(source.swipeY||0)*tail;
        }
        grain.anchorX = tx; grain.anchorY = ty;
        // A fuller fringe rolls around the strokes on different paths and
        // speeds. The broad letter body holds continuous internal flow.
        const spread = (grain.fringe ? 20 + scatter(grain.seed + .61) * 28 : followsContour ? 1.4 : 2.5)*(1+heat*.5)
          +(this.preserveStrokes&&!grain.fringe?0:(this.movementLook?.spread||0))*(.45+.55*heat)*(grain.fringe?1.5:1);
        const wobble = phase + (reducedMotion ? 0 : time * (.65 + grain.seed) * (grain.seed < .5 ? -1 : 1) + Math.sin(time * 1.4 + phase)+grain.motionPhase);
        const breath = reducedMotion ? 1 : .65 + .35 * Math.sin(time * 1.8 + phase * 1.7);
        tx += Math.cos(wobble) * spread * breath;
        ty += Math.sin(wobble) * spread * breath;
        // Only a little of the source's motion transfers to a grain. Inertia
        // remains visible instead of carrying every dot as one rigid object.
        const carry = reducedMotion ? 0 : (.08 + .14 * grain.seed+heat*(grain.fringe?.6:.82))*(this.movementLook?.attraction===undefined?1:.35+.65*this.movementLook.attraction);
        carryX = (source.vx ?? 0) * carry;
        carryY = (source.vy ?? 0) * carry;
      } else { grain.owner = null; grain.shape = null; }
      const stiffness = (grain.fringe ? 12 + 20 * scatter(grain.seed + .29) : (followsContour ? 44 : 32) + 24 * scatter(grain.seed + .29))
        *(this.movementLook?this.movementLook.attraction*(1+heat*.5):1+heat*(grain.fringe?2:3));
      const spring = source ? stiffness * (.65 + .35 * best) : 5 + grain.seed * 4;
      const damping = (source ? 1.8 : 2.1) * Math.sqrt(spring);
      for (let i = 0; i < steps; i++) {
        const dx = tx - grain.x, dy = ty - grain.y, distance = Math.hypot(dx, dy);
        // A small sideways pull bends the arrival path; it dies away at the
        // stroke, so the number can still gather clearly when it settles.
        const curl = source && distance > 2 ? Math.min(42, distance * .75) * Math.sin(phase + time * .55) / distance : 0;
        grain.vx += (dx * spring - dy * curl - (grain.vx - carryX) * damping) * h;
        grain.vy += (dy * spring + dx * curl - (grain.vy - carryY) * damping) * h;
        const limit=260+heat*900;
        grain.x += clamp(grain.vx, -limit, limit) * h;
        grain.y += clamp(grain.vy, -limit, limit) * h;
      }
      if (reducedMotion) { grain.x = tx; grain.y = ty; grain.vx = grain.vy = 0; }
      // Show the actual journey, not just the final few pixels. Brightness
      // follows individual arrival and lingers briefly on departing grains;
      // there is no circular light mask or halo around the source.
      const distance = Math.hypot(grain.x - tx, grain.y - ty);
      const landed = 1 / (1 + (distance / 23) ** 2);
      const light = source && grain.visibleSeed
        ? source.life * (.18 + .72 * landed) * (.72 + .28 * grain.seed) * (grain.fringe ? .65 : followsContour ? 1.08 : 1)
        : 0;
      if (reducedMotion) grain.glow = light;
      else grain.glow += (light - grain.glow) * (1 - Math.exp(-elapsed * (source ? 5+heat*8 : 1.7)));
      // Fade each grain by distance from its stroke destination, including
      // during release. Distant background grains remain hidden.
      const nearby = grain.anchorX === null ? 0 : 1 - smooth((Math.hypot(grain.x - grain.anchorX, grain.y - grain.anchorY) - 34) / 36);
      grain.light = grain.glow * nearby;
    }
  }

  pianoSources(keys) {
    // Separate strikes of the same pitch when their frozen positions differ.
    const grouped=new Map();
    for(const key of keys){
      const id=key.id??key.note;
      if(!grouped.has(id))grouped.set(id,[]);
      grouped.get(id).push(key);
    }
    this.pianoGlyphs ||= new Map();
    const sources=[];
    for(const [note,parts]of grouped){
      const left=Math.min(...parts.map(p=>p.x)),top=Math.min(...parts.map(p=>p.y));
      const width=Math.max(...parts.map(p=>p.x+p.width))-left;
      const height=Math.max(...parts.map(p=>p.y+p.height))-top;
      const regions=parts.map(p=>({x:p.x-left,y:p.y-top,width:p.width,height:p.height}));
      const cacheKey=JSON.stringify(regions.map(r=>[r.x,r.y,r.width,r.height].map(v=>Math.round(v*1000)/1000)));
      let shape=this.pianoGlyphs.get(cacheKey);
      if(!shape){
        const cx=Math.ceil(width/8)*4,cy=Math.ceil(height/8)*4,glyph=[];
        for(let y=2;y<height;y+=4)for(let x=2;x<width;x+=4)
          if(regions.some(r=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height))glyph.push([x-cx,y-cy]);
        if(!glyph.length)glyph.push([0,0]);
        shape={cx,cy,glyph};
        if(this.pianoGlyphs.size>=100)this.pianoGlyphs.clear();
        this.pianoGlyphs.set(cacheKey,shape);
      }
      sources.push({id:`piano:${note}`,x:left+shape.cx,y:top+shape.cy,glyph:shape.glyph,
        life:parts[0].strength,brightness:parts[0].brightness??1,reach:Math.max(120,Math.hypot(width,height)*.95)});
    }
    return sources;
  }

  revealKeys(keys,dt,time,reducedMotion) {
    // Reuse the numeral simulator itself: same grain cohorts, stroke contour,
    // spring, curl, wandering, density controls and motion clock. Each existing
    // grain has at most one temporary key state and is still drawn only once.
    const keyLook=this.pianoLook||this.look;
    if(!this.pianoField){this.pianoField=new NumberGrains();this.pianoField.motionTime=this.motionTime;this.pianoField.lastTime=time;}
    const field=this.pianoField;
    field.lockOwners=true;
    field.setLook(keyLook);
    const sources=this.pianoSources(keys),owners=[];
    const activeOwners=new Set(sources.filter(s=>s.life>.002).map(s=>s.id));
    field.points=[];
    for(const p of this.points){
      if(!sources.length||p.light>=.1){p.keyGrain=null;continue;}
      // Once a note has gone, discard its hidden simulation before recycling
      // this grain. A new note recruits from home, never from the old outline.
      if(p.keyGrain?.owner&&!activeOwners.has(p.keyGrain.owner))p.keyGrain=null;
      // Same density and cohorts, with a different thinning sample so keys can
      // use grains left hidden by a nearby number rather than stealing its ink.
      const visibilitySeed=p.keyGrain?.visibilitySeed??scatter(p.seed+2.83);
      const visibleSeed=visibilitySeed<.48*(p.fringe?keyLook.border:p.contour?keyLook.contour:keyLook.inside);
      if(!visibleSeed&&!(p.keyGrain?.glow>.001)){p.keyGrain=null;continue;}
      if(!sources.some(s=>(p.hx-s.x)**2+(p.hy-s.y)**2<s.reach*s.reach)){p.keyGrain=null;continue;}
      const q=p.keyGrain ||= {...p,x:p.hx,y:p.hy,vx:0,vy:0,light:0,glow:0,
        owner:null,shape:null,target:0,walkAt:0,anchorX:null,anchorY:null};
      q.visibilitySeed=visibilitySeed;q.visibleSeed=visibleSeed;
      field.points.push(q);owners.push(p);
    }
    // Linked grains share the numbers' clock. Independent grains keep their
    // own continuous clock so changing their speed cannot alter the numbers.
    if(this.pianoMatchNumbers!==false){field.motionTime=this.motionTime;field.lastTime=time;}
    field.step(sources,dt,time,reducedMotion);
    const strength=new Map(sources.map(s=>[s.id,s.life]));
    const brightness=new Map(sources.map(s=>[s.id,s.brightness]));
    for(let i=0;i<owners.length;i++){
      const p=owners[i],q=field.points[i],baseLight=q.light*Math.sqrt(strength.get(q.owner)||0);
      const fringe=q.fringe?1-.65*(this.pianoClarity||0):1;
      const light=clamp(baseLight*(brightness.get(q.owner)??1)*fringe*this.pianoClearance(q.x,q.y),0,1);
      if(baseLight<=0)continue;
      const numberLight=p.renderLight;
      p.renderX=q.x;p.renderY=q.y;p.renderLight=1-(1-numberLight)*(1-light);
      p.renderMotionLight=1-(1-p.light)*(1-baseLight);
      p.renderKeyMix=p.renderLight>0?(1-numberLight)*light/p.renderLight:0;
    }
  }

  revealBubbles(bubbles, keys = [], dt = 1/60, time = 0, reducedMotion = false) {
    // These are masks over the existing grains, never painted circles or a
    // second particle population. Dim/loose grains bend gently onto each rim;
    // bright numeral grains keep their positions so the reading stays clear.
    for(const p of this.points){
      p.renderX=p.x;p.renderY=p.y;
      p.renderLight=p.light*(p.fringe&&p.owner===this.pianoSource?.id?1-.5*(this.pianoClarity||0):1);
      p.renderMotionLight=p.light;p.renderKeyMix=0;
    }
    if(keys.length||this.pianoField?.points.length)this.revealKeys(keys,dt,time,reducedMotion);
    const keyLook=this.pianoLook||this.look;
    for(const p of this.points){
      const visible=p.visibilitySeed<.48*(p.fringe?keyLook.border:p.contour?keyLook.contour:keyLook.inside);
      if(!visible&&!p.keyGrain?.visibleSeed)continue;
      for(const b of bubbles){
        const dx=p.renderX-b.x,dy=p.renderY-b.y,extent=b.radius+9;
        if(Math.abs(dx)>extent||Math.abs(dy)>extent)continue;
        const distance=Math.hypot(dx,dy),gap=distance-b.radius;
        if(Math.abs(gap)>9)continue;
        const rim=Math.exp(-gap*gap/22)*b.strength;
        const litRim=clamp(rim*(b.brightness??1)*this.pianoClearance(p.renderX,p.renderY),0,1);
        const oldLight=p.renderLight,added=(1-oldLight)*litRim;
        p.renderLight=1-(1-p.renderLight)*(1-litRim);
        p.renderMotionLight=1-(1-p.renderMotionLight)*(1-rim);
        // Existing bright number grains retain their blue even when a coloured
        // key bubble crosses them; hidden/key grains take the chosen key colour.
        if(p.renderLight>0)p.renderKeyMix=(oldLight*p.renderKeyMix+(p.light<.1?added:0))/p.renderLight;
        if(distance>1&&(p.fringe||p.renderMotionLight<.1)){
          const pull=-gap*rim*.4/distance;
          p.renderX+=dx*pull;p.renderY+=dy*pull;
        }
      }
    }
  }

  draw(ctx,finish=ORIGINAL_GRAIN_FINISH) {
    // Small opacity steps avoid the old abrupt dim/medium/bright ring changes.
    let color='#0082fc';ctx.fillStyle=color;
    for (let band = 1; band <= 16; band++) {
      ctx.globalAlpha = band / 16;
      for (const p of this.points) {
        const bucket = Math.round(phoneGrainLight(grainLight(p.renderLight??p.light,finish.contrast),p) * 16);
        if (bucket === band) {
          const next=p.heat>0?`rgb(${phoneGrainColour(p.heat,p.renderKeyMix,this.pianoRGB).join(',')})`:this.pianoColors?.[Math.round((p.renderKeyMix||0)*16)]||'#0082fc';
          if(next!==color){color=next;ctx.fillStyle=color;}
          const size=p.size*finish.size*phoneGrainScale(p),offset=(p.size-size)*.5;
          const x=(p.renderX??p.x)+offset,y=(p.renderY??p.y)+offset;
          if(finish.style==='pixel')ctx.fillRect(x,y,size,size);
          else if(finish.style==='diamond'){
            const radius=size*.70710678,cx=x+size*.5,cy=y+size*.5;
            ctx.beginPath();ctx.moveTo(cx,cy-radius);ctx.lineTo(cx+radius,cy);ctx.lineTo(cx,cy+radius);ctx.lineTo(cx-radius,cy);ctx.closePath();ctx.fill();
          }else if(finish.style==='soft'){
            // A few nested discs approximate the smooth GPU edge in fallback.
            ctx.globalAlpha=band/16*.28;
            for(const scale of [1.15,.85,.55]){ctx.beginPath();ctx.arc(x+size*.5,y+size*.5,size*.5*scale,0,Math.PI*2);ctx.fill();}
            ctx.globalAlpha=band/16;
          }else {ctx.beginPath();ctx.arc(x+size*.5,y+size*.5,size*.5,0,Math.PI*2);ctx.fill();}
        }
      }
    }
    ctx.globalAlpha = 1;
  }
}
