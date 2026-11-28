// Presentation-only bounds, following the displayed numerals without feeding
// back into their movement. Cache geometry: a glyph is shared across frames.
const bounds = new WeakMap();
export const MATRIX_SOURCE_LIMIT = 8;
export function matrixSources(sources = [], width = 1, height = 1) {
  const boxes = new Float32Array(MATRIX_SOURCE_LIMIT * 4);
  const lives = new Float32Array(MATRIX_SOURCE_LIMIT);
  const positions = new Float32Array(MATRIX_SOURCE_LIMIT);
  const ids=[];
  let count = 0;
  for (const source of sources) {
    if (count === MATRIX_SOURCE_LIMIT) break;
    if (!(source.life > .002) || !source.glyph?.length) continue;
    let box = bounds.get(source.glyph);
    if (!box) {
      let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
      for (const [x,y] of source.glyph) {left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
      box={x:(left+right)/2,y:(top+bottom)/2,rx:(right-left)/2+9,ry:(bottom-top)/2+9};
      bounds.set(source.glyph,box);
    }
    boxes.set([(source.x+box.x)/width,(source.y+box.y)/height,box.rx/width,box.ry/height],count*4);
    ids.push(source.id??count);
    positions[count]=Math.max(0,Math.min(1,source.rainPosition??source.x/width));
    lives[count++]=Math.max(0,Math.min(1,source.life));
  }
  return {boxes,lives,positions,count,ids};
}
