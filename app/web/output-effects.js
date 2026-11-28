import { textureLibrary } from './texture-settings.js';

const STORAGE_KEY = 'airfield-output-effects-v1';

/** Configure the browser texture inserts from the saved instrument preset. */
export class OutputEffects {
  constructor({router, state, storage = globalThis.localStorage}) {
    Object.assign(this, {router, state});
    let saved;
    try {saved = JSON.parse(storage?.getItem(STORAGE_KEY) || '{}');} catch {}
    this.textures = textureLibrary(saved?.textures);
    this.bypassed = saved?.bypassed === true;
  }
  setPlaying(playing) {
    this.router.textures.configure(this.textures, this.bypassed);
    this.router.textures.state(this.state(), Boolean(playing));
  }
  resonator() {return {enabled: false};}
  destroy() {this.setPlaying(false);}
}
