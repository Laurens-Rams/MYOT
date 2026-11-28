// Project the original persistent numeral grains directly. One simulator grain
// remains one point across value changes; never resample the painted glyph.
export function writeNumberGrains(points,positions,inks,diameters,colour=[1,1,1],size=1){
 let moving=0;
 for(let i=0;i<points.length;i++){
  const p=points[i],j=i*3,k=i*4,alpha=Math.round(Math.max(0,Math.min(1,p.light))*16)/16;
  positions[j]=p.x-800+p.size*.5;positions[j+1]=450-p.y-p.size*.5;positions[j+2]=0;
  inks[k]=colour[0];inks[k+1]=colour[1];inks[k+2]=colour[2];inks[k+3]=alpha;
  diameters[i]=p.size*1.3*size;if(alpha>0&&Math.hypot(p.vx,p.vy)>.1)moving++;
 }
 return moving;
}
