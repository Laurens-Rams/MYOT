import { NativeCircleRenderer } from './circle/native-renderer.js';
import { circleFeed } from './circle-feed.js';
import { importedCircleSettings } from './circle-imported-settings.js';
import { normalizePeriod } from './circle/circle-time.js';
import { normalizeVisuals } from './circle/visual-settings.js';
import { mainBandSettings } from './circle/main-concentric-model.js';
import { PIANO_CIRCLE_CHANNEL } from './piano-circle-events.js';

/** Read-only presentation for the one-phone browser instrument. */
export class CirclePerform {
  constructor({container, api, state, readClock}) {
    Object.assign(this, {container, api, state, readClock});
    let saved;
    try {saved = JSON.parse(localStorage.getItem('airfield-circle-design.v1'));} catch {}
    this.view = {
      visuals: normalizeVisuals({...importedCircleSettings.visuals, ...saved?.visuals,
        showJoinSidebar: false, joinQR: false, joinQRAfterJoin: false, positionFollow: false}),
      settings: mainBandSettings(saved?.bands || importedCircleSettings.bands),
      period: normalizePeriod(saved?.period ?? importedCircleSettings.period)
    };
    this.stage = document.createElement('section');
    this.stage.id = 'circle-perform-stage';
    this.stage.setAttribute('aria-label', 'Live phone traffic');
    container.append(this.stage);
    container.dataset.performVisual = 'circle';
    this.requests = new Set();
    this.visibility = () => this.sync();
    document.addEventListener('visibilitychange', this.visibility);
    this.sync();
  }
  sync() {
    this.renderer?.destroy();
    this.renderer = null;
    this.channel?.close();
    for (const controller of this.requests) controller.abort();
    this.requests.clear();
    if (document.hidden || this.disposed) return;
    const names = {piano: 'Piano', drums: 'Groove drums', guitar: 'Scroll guitar',
      synth: 'Synth field', neutral: 'Neutral', none: 'Silent'};
    this.renderer = new NativeCircleRenderer({stage: this.stage, view: this.view,
      readShake: () => [], readClock: this.readClock,
      shouldSave: () => false, shouldPreview: () => false,
      readJoinCode: async () => null,
      readFeed: async () => {const source = this.state(); return circleFeed(source, source?.graph, names);},
      readPackets: (phone, after, epoch, evidence_after = 0) => this.read('/api/packet-observer?' +
        new URLSearchParams({phone, after, epoch, evidence_after})),
      onStatus: text => {this.stage.setAttribute('aria-label', text);},
      onDetail: (_name, _content, resume) => resume()
    });
    this.channel = new BroadcastChannel(PIANO_CIRCLE_CHANNEL);
    this.channel.onmessage = ({data}) => {
      if (data?.type === 'clear') this.renderer?.clear(data.track, data.instrument);
      else this.renderer?.note(data);
    };
  }
  async read(path) {
    const controller = new AbortController();
    this.requests.add(controller);
    try {return await this.api.request(path, undefined, {signal: controller.signal});}
    finally {this.requests.delete(controller);}
  }
  destroy() {
    this.disposed = true;
    document.removeEventListener('visibilitychange', this.visibility);
    this.sync();
    this.stage.remove();
  }
}
