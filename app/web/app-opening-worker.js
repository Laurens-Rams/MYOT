import {openingSynthSamples} from './app-opening-synth.js';
self.onmessage=()=>{const channels=openingSynthSamples();self.postMessage({rate:24000,channels},channels.map(c=>c.buffer));};
