// A contiguous Gaussian, paired for linear texture filtering. Increasing the
// radius changes the weights, never stretches apart a few discrete samples.
export function bloomKernel(radius=1){
 const sigma=.8+Math.max(0,Math.min(3,Number.isFinite(radius)?radius:1))*1.5;
 const weights=Array.from({length:17},(_,i)=>Math.exp(-.5*(i/sigma)**2));
 const total=weights[0]+2*weights.slice(1).reduce((a,b)=>a+b,0);
 const pairs=new Float32Array(16);
 for(let i=1;i<=16;i+=2){
  const a=weights[i],b=weights[i+1],sum=a+b,j=i-1;
  pairs[j]=(i*a+(i+1)*b)/sum;pairs[j+1]=sum/total;
 }
 return {centre:weights[0]/total,pairs};
}
