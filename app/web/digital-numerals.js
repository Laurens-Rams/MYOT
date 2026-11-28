// Geometric, arcade and segmented numerals. Broad strokes hold moving grains;
// these points are destinations only, never a painted text layer.
const DIGITS = [
  ['01110','11011','11011','11011','11011','11011','01110'],
  ['00110','01110','00110','00110','00110','00110','11111'],
  ['01110','11011','00011','00110','01100','11000','11111'],
  ['11110','00011','00011','01110','00011','00011','11110'],
  ['11011','11011','11011','11111','00011','00011','00011'],
  ['11111','11000','11000','11110','00011','11011','01110'],
  ['01111','11000','11000','11110','11011','11011','01110'],
  ['11111','00011','00011','00110','01100','01100','01100'],
  ['01110','11011','11011','01110','11011','11011','01110'],
  ['01110','11011','11011','01111','00011','00011','11110'],
];

const SEGMENTS = ['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg'];

export function digitalGlyph(value, size, font = 'geometric', weight = 1.35) {
  const label = /^\d{1,3}$/.test(String(value)) ? String(value) : '0';
  const h = size * .78, shapes = [];
  if (font === 'arcade') {
    const cellY = h / 7, cellX = h * .116, expansion = (weight - 1) * h * .025;
    [...label].forEach((digit, i) => DIGITS[Number(digit)].forEach((row, y) => [...row].forEach((bit, x) => {
      if (bit === '1') shapes.push([(i * 6 + x + .5) * cellX, (y + .5) * cellY, cellX / 2 + expansion, cellY / 2 + expansion]);
    })));
  } else {
    const geometric = font !== 'digital', w = h * .52;
    const thickness = h * (geometric ? .18 : .105) * weight;
    const advance = w + h * (geometric ? .25 : .16);
    const bars = {
      a:[w/2,0,w/2,thickness/2], b:[w,h/4,thickness/2,h/4],
      c:[w,h*.75,thickness/2,h/4], d:[w/2,h,w/2,thickness/2],
      e:[0,h*.75,thickness/2,h/4], f:[0,h/4,thickness/2,h/4],
      g:[w/2,h/2,w/2,thickness/2],
    };
    [...label].forEach((digit,i) => {
      if (geometric && digit === '1') {
        // Give 1 the same cap height and baseline as its neighbours, with a
        // broad foot and top flag instead of a short isolated segment pair.
        const x = i * advance;
        shapes.push([x+w*.55,h/2,thickness/2,(h+thickness)/2]);
        shapes.push([x+w*.275,0,w*.275,thickness/2]);
        // Inset the foot slightly so neighbouring 1s keep a visible gap.
        shapes.push([x+w/2,h,w/2+thickness*.28,thickness/2]);
        return;
      }
      [...SEGMENTS[Number(digit)]].forEach(key => {
      const [x,y,rx,ry] = bars[key];
      // The geometric font joins broad square strokes. The earlier digital
      // readout keeps bevelled, separated segments for direct comparison.
      shapes.push([x+i*advance,y,rx-(geometric?0:thickness*.12),ry-(geometric?0:thickness*.12)]);
      });
    });
  }
  const minX=Math.min(...shapes.map(([x,,rx])=>x-rx)), maxX=Math.max(...shapes.map(([x,,rx])=>x+rx));
  const minY=Math.min(...shapes.map(([,y,,ry])=>y-ry)), maxY=Math.max(...shapes.map(([,y,,ry])=>y+ry));
  const points=[], bevel=font==='digital'?h*.035*weight:0;
  for(let y=minY;y<=maxY;y+=4)for(let x=minX;x<=maxX;x+=4)
    if(shapes.some(([cx,cy,rx,ry])=>Math.abs(x-cx)<=rx&&Math.abs(y-cy)<=ry&&Math.abs(x-cx)+Math.abs(y-cy)<=rx+ry-bevel))points.push([x,y]);
  const cx=(Math.min(...points.map(p=>p[0]))+Math.max(...points.map(p=>p[0])))/2;
  const cy=(Math.min(...points.map(p=>p[1]))+Math.max(...points.map(p=>p[1])))/2;
  // Snap the centred sample coordinates to half pixels. This keeps neighbour
  // lookup exact across font weights instead of losing cells to float noise.
  return points.map(([x,y])=>[Math.round((x-cx)*2)/2,Math.round((y-cy)*2)/2]);
}
