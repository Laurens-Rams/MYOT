// Independent image filters, referenced against grainrad.com on 15 October 2026.
// All settings belong to the finished image, never to identities or sensing.
const range=(label,value,min,max,step=.01)=>({label,value,min,max,step});
const choice=(label,value,options)=>({label,value,options});
const color=(label,value)=>({label,value,type:'color'});
const common={brightness:range('Brightness',0,-100,100,1),contrast:range('Contrast',0,-100,100,1)};
const colors={colorMode:choice('Colour','blue',['blue','original','white']),ink:color('Ink colour','#0a89ff'),paper:color('Background','#000000')};
const charset=choice('Character set','numeric',['numeric','standard','ascii','binary','custom']);
export const SCREEN_FILTERS={
 matrixRain:{name:'Matrix Rain',fields:{blend:choice('Rain blending','original',['original','lighten','screen','add']),placement:choice('Rain placement','overlap',['overlap','right','notes']),rainColour:choice('Rain colours','ink',['ink','source']),numberClarity:range('Number clarity',0,0,1,.05),characterSet:charset,customChars:{label:'Custom characters',value:'AIR/FIELD0123456789',type:'text'},cellSize:range('Cell size',12,4,40,1),spacing:range('Spacing',0,0,1),speed:range('Speed',1,0,5),trailLength:range('Trail length',30,5,50,1),direction:choice('Direction','right',['down','up','left','right']),glow:range('Glow',2,0,2),bgOpacity:range('Background opacity',.3,0,1),threshold:range('Threshold',0,0,1),ink:color('Rain colour','#0a89ff'),...common}},
 ascii:{name:'ASCII',fields:{characterSet:choice('Character set','ascii',['ascii','numeric','standard','binary','custom']),customChars:{label:'Custom characters',value:' .:-=+*#%@',type:'text'},cellSize:range('Cell size',12,4,40,1),spacing:range('Spacing',.05,0,.8),...colors,...common}},
 dithering:{name:'Dithering',fields:{method:choice('Pattern','bayer8',['bayer2','bayer4','bayer8','noise']),size:range('Pixel size',2,1,12,1),levels:range('Colour levels',2,2,12,1),intensity:range('Dither amount',1,0,2),...colors,...common}},
 halftone:{name:'Halftone',fields:{size:range('Spacing',8,3,40,1),scale:range('Dot scale',1,.2,2),angle:range('Angle',45,0,180,1),shape:choice('Shape','circle',['circle','square','diamond','line']),...colors,...common}},
 dots:{name:'Dots',fields:{size:range('Dot spacing',8,3,40,1),scale:range('Size multiplier',1,.2,2),spacing:range('Gap',1,1,3),shape:choice('Shape','circle',['circle','square','diamond','line']),grid:choice('Grid','square',['square','hex']),...colors,...common}},
 contour:{name:'Contour',fields:{levels:range('Levels',8,2,24,1),width:range('Line thickness',1,.2,4),fill:choice('Fill','lines',['lines','filled']),...colors,...common}},
 pixelSort:{name:'Pixel Sort',fields:{direction:choice('Direction','horizontal',['horizontal','vertical']),threshold:range('Threshold',.08,0,1),length:range('Streak length',64,4,128,1),intensity:range('Intensity',.8,0,1),reverse:choice('Order','ascending',['ascending','descending']),...common}},
 blockify:{name:'Blockify',fields:{size:range('Block size',12,2,64,1),style:choice('Style','full',['full','border','inset']),border:range('Border width',1,0,6),...colors,...common}},
 threshold:{name:'Threshold',fields:{levels:range('Levels',2,2,12,1),threshold:range('Threshold point',.15,0,1),dither:choice('Dither','off',['off','on']),...colors,...common}},
 edgeDetection:{name:'Edge Detection',fields:{algorithm:choice('Algorithm','sobel',['sobel','laplacian']),threshold:range('Threshold',.08,0,1),width:range('Line width',1,1,6,1),...colors,...common}},
 crosshatch:{name:'Crosshatch',fields:{size:range('Line spacing',6,3,24),angle:range('Angle',45,0,180,1),layers:range('Layers',3,1,4,1),width:range('Line width',.15,.03,.6),...colors,...common}},
 waveLines:{name:'Wave Lines',fields:{count:range('Line count',50,5,160,1),amplitude:range('Amplitude',20,0,80),frequency:range('Frequency',1,.1,8),width:range('Line thickness',.4,.05,2),direction:choice('Direction','horizontal',['horizontal','vertical']),speed:range('Speed',1,0,4),...colors,...common}},
 noiseField:{name:'Noise Field',fields:{scale:range('Scale',6,1,30),amount:range('Displacement',.04,0,.25),speed:range('Speed',.5,0,3),octaves:range('Detail',4,1,6,1),style:choice('Style','distort',['distort','field']),...colors,...common}},
 voronoi:{name:'Voronoi',fields:{size:range('Cell size',30,8,100,1),width:range('Edge width',.3,0,2),randomness:range('Randomness',.8,0,1),...colors,...common}},
 vhs:{name:'VHS',fields:{distortion:range('Distortion',.5,0,1),noise:range('Noise',.3,0,1),bleed:range('Colour bleed',.5,0,1),scanlines:range('Scanlines',.3,0,1),tracking:range('Tracking error',.2,0,1),speed:range('Speed',1,0,3),...common}}
};
export const POST_FIELDS={bloom:range('Bloom',0,0,2),grain:range('Grain',0,0,1),chromatic:range('Chromatic split',0,0,12),scanlines:range('Scanlines',0,0,1),vignette:range('Vignette',0,0,1),curve:range('CRT curve',0,0,.3),phosphor:range('Phosphor trails',0,0,.92)};
export function filterDefaults(id){return Object.fromEntries(Object.entries(SCREEN_FILTERS[id]?.fields||{}).map(([k,f])=>[k,f.value]));}
function normalizeFields(value,fields){return Object.fromEntries(Object.entries(fields).map(([key,field])=>{
 const v=value?.[key];let n=field.value;
 if(field.options){if(field.options.includes(v))n=v;}
 else if(field.type==='color'){if(typeof v==='string'&&/^#[\da-f]{6}$/i.test(v))n=v;}
 else if(field.type==='text'){if(typeof v==='string')n=[...v].slice(0,128).join('');}
 else if(typeof v==='number'&&Number.isFinite(v))n=Math.max(field.min,Math.min(field.max,v));
 return [key,n];
}));}
export function normalizeScreenFilters(value={}){return {
 screenFilter:Object.hasOwn(SCREEN_FILTERS,value.screenFilter)?value.screenFilter:'off',
 filterMix:typeof value.filterMix==='number'&&Number.isFinite(value.filterMix)?Math.max(0,Math.min(1,value.filterMix)):1,
 filterSettings:Object.fromEntries(Object.entries(SCREEN_FILTERS).map(([k,s])=>[k,normalizeFields(value.filterSettings?.[k],s.fields)])),
 filterPost:normalizeFields(value.filterPost,POST_FIELDS)
};}
export function screenFiltersActive(look){return look.filterMix>0&&(look.screenFilter!=='off'||Object.values(look.filterPost||{}).some(v=>v>0));}
export const FILTER_CHARSETS={numeric:'0123456789',binary:'01',ascii:' .:-=+*#%@',standard:'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789'};
