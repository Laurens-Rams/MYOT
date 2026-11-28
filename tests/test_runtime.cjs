const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');
const {JSDOM} = require('jsdom');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const fixture = JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-B', '-c', `import json, tempfile
from pathlib import Path
import receiver
from run import EditionRuntime
with tempfile.TemporaryDirectory() as temp:
    adapter = receiver.SharedWifiAdapter(Path(temp) / 'wifi')
    runtime = EditionRuntime(config_path=Path(temp) / 'config.json', wifi_adapter=adapter)
    try:
        runtime.import_config(json.loads(Path('preset.json').read_text()), persist=False)
        print(json.dumps(runtime.state()))
    finally:
        runtime.close()
`], {cwd: root, encoding: 'utf8'}));
const dom = new JSDOM(read('app/web/index.html'), {url: 'http://myot.test/', pretendToBeVisual: true});
for (const name of ['Node', 'document', 'localStorage', 'CustomEvent', 'Event', 'HTMLElement', 'Element', 'MutationObserver']) global[name] = dom.window[name];
global.window = dom.window;
Object.defineProperty(global, 'navigator', {value: window.navigator, configurable: true});
window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
window.HTMLDialogElement.prototype.close = function () {
  this.open = false;
  this.dispatchEvent(new window.Event('close'));
};
// This smoke test exercises lifecycle and state; pixel rendering is a browser check.
window.HTMLCanvasElement.prototype.getContext = () => null;
for (const name of ['addEventListener', 'removeEventListener', 'dispatchEvent']) global[name] = window[name].bind(window);
global.matchMedia = () => ({matches: false, addEventListener() {}, removeEventListener() {}});
global.requestAnimationFrame = () => 1;
global.cancelAnimationFrame = () => {};
global.BroadcastChannel = class {postMessage() {} close() {}};
global.Worker = class {postMessage() {} terminate() {}};
global.AudioWorkletNode = class {};
global.ResizeObserver = class {observe() {} disconnect() {}};
for (const [key, value] of Object.entries(JSON.parse(read('browser-preset.json')))) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
const requests = [], errors = [], states = [];
const commands = [];
let clock = fixture.edition_state_at;
let current = structuredClone(fixture);
let blockSetup = false, stopGate;
const response = data => ({ok: true, json: async () => structuredClone(data)});
global.fetch = async (url, options = {}) => {
  const {pathname} = new URL(url, 'http://myot.test');
  requests.push(pathname);
  if (pathname === '/api/state') return response(current);
  if (pathname === '/api/setup' && blockSetup) return new Promise(() => {});
  if (pathname === '/api/setup') return response({ready:false, running:current.running, platform:'darwin', router_host:'192.168.2.1'});
  if (pathname === '/browser-preset.json') return response(JSON.parse(read('browser-preset.json')));
  assert.equal(pathname, '/api/command');
  const body = JSON.parse(options.body);
  commands.push(body);
  if (body.command === 'devices') {
    const devices = ['router','same_wifi'].includes(body.connection) ? [
      {id:'first', name:'First phone', detail:'192.168.2.2'},
      {id:'second', name:'Second phone', detail:'192.168.2.3'}
    ] : [{id:'usb', name:'My iPhone', detail:'iPhone'}];
    return response({devices});
  }
  if (body.command === 'start') {
    current = {...fixture, running:true, edition_state_at:++clock, source:{mode:'wifi', state:'scanning'},
      wifi:{...fixture.wifi, input:body.connection, selected_device:'Second phone', phones:[]}};
  } else if (body.command === 'stop') {
    if (stopGate) await stopGate;
    current = {...fixture, edition_state_at:++clock};
  }
  return response(current);
};
addEventListener('myot:error', event => errors.push(event.detail));
addEventListener('myot:state', event => states.push(event.detail));
(async () => {
  try {
    await import(pathToFileURL(path.join(root, 'app/web/app.js')).href);
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.ok(states.length > 0, 'The app receives the current backend state');
    assert.ok(document.querySelector('#circle-perform-stage'), 'The live presentation is mounted');
    assert.equal(document.querySelector('#sound-toggle').getAttribute('aria-pressed'), 'false');
    assert.deepEqual(errors, []);
    assert.equal(document.querySelector('#circle-perform-stage').dataset.feedError, undefined);
    document.querySelector('meta[name="airfield-token"]').content = 'fixture-token';
    await import(pathToFileURL(path.join(root, 'app/web/edition.js')).href);
    const el = id => document.getElementById(id);
    const settle = () => new Promise(resolve => setTimeout(resolve, 30));
    // jsdom has no audio hardware. Verify the gesture crosses the sound boundary.
    let unlocks = 0, playRequests = 0;
    addEventListener('myot:unlock', event => { unlocks++; event.stopImmediatePropagation(); }, {capture:true});
    el('sound-toggle').onclick = () => {playRequests++;};
    assert.match(el('begin').textContent, /Choose device/);
    el('begin').click();
    await settle();
    assert.deepEqual([...el('device-list').querySelectorAll('span')].map(n => n.textContent), ['First phone', 'Second phone']);
    assert.equal(commands.some(c => c.command === 'start'), false);
    assert.equal(el('device-list').children[1].disabled, true);
    el('device-list').children[1].click();
    assert.equal(commands.some(c => c.command === 'start'), false);
    el('participant-consent').click();
    assert.equal(el('device-list').children[1].disabled, false);
    el('device-list').children[1].click();
    await settle();
    assert.equal(document.body.dataset.phase, 'waiting');
    assert.equal(el('waiting-title').textContent, 'Second phone');
    assert.equal(unlocks, 1);
    assert.equal(playRequests, 1);
    assert.equal(el('guest-path').hidden, true);
    const start = commands.find(c => c.command === 'start');
    assert.deepEqual(start, {command:'start', mode:'wifi', connection:'same_wifi', method:'dual', participant_consent:true, device:'second'});
    dispatchEvent(new CustomEvent('myot:state', {detail:{...current, edition_state_at:++clock,
      wifi:{...current.wifi, phones:[{associated:true}],same_wifi:{paths:{ipv4:{up:3,down:4},ipv6:{up:2,down:0}},remaining_s:590}}}}));
    assert.equal(document.body.dataset.phase, 'live');
    assert.match(el('session-note').textContent,/IPV4: both directions/);
    assert.match(el('session-note').textContent,/IPV6: outgoing only/);
    // Change device must not wait on hotspot/setup checks, even when they hang.
    blockSetup = true;
    let finishStop;
    stopGate = new Promise(resolve => { finishStop = resolve; });
    el('change-device').click();
    await settle();
    assert.equal(el('change-device').disabled, true);
    assert.match(el('change-device').textContent, /Stopping/);
    assert.equal(el('device-picker').open, false);
    el('change-device').click();
    assert.equal(commands.filter(c => c.command === 'stop').length, 1);
    finishStop();
    stopGate = undefined;
    await settle();
    assert.equal(el('device-picker').open, true);
    assert.equal(el('participant-consent').checked, false);
    assert.deepEqual([...el('device-list').querySelectorAll('span')].map(n => n.textContent),
      ['First phone', 'Second phone']);
    el('participant-consent').click();
    el('device-list').children[0].click();
    await settle();
    assert.equal(el('device-picker').open, false);
    assert.equal(document.body.dataset.phase, 'waiting');
    assert.equal(commands.filter(c => c.command === 'start').length, 2);
    assert.equal(commands.filter(c => c.command === 'start')[1].device, 'first');
    assert.equal(unlocks, 2);
    el('change-device').click();
    await settle();
    assert.equal(el('device-picker').open, true);
    assert.equal(commands.filter(c => c.command === 'stop').length, 2);
    blockSetup = false;
    el('router-source').click();
    await settle();
    assert.equal(el('router-address').hidden,false);
    assert.equal(el('same-wifi-options').hidden,true);
    assert.match(el('device-list').textContent,/Second phone/);
    el('iphone-source').click();
    await settle();
    assert.equal(el('router-address').hidden, true);
    assert.match(el('device-list').textContent, /My iPhone/);
    el('picker-close').click();
    el('hotspot-mode').click();
    await settle();
    assert.match(el('begin').textContent, /Check again/);
    assert.equal(commands.filter(c => c.command === 'start').length, 2);
    console.log('Device picker: same-Wi-Fi selection, partial coverage, router/USB options, waiting/live states, end/switch and hotspot fallback passed.');
    dispatchEvent(new Event('myot:stop-audio'));
    assert.equal(document.querySelector('#sound-toggle').getAttribute('aria-pressed'), 'false');
    dispatchEvent(new Event('pagehide'));
    assert.equal(document.querySelector('#circle-perform-stage'), null);
    console.log('Browser runtime: imports, state polling, presentation mounting and teardown passed.');
  } finally {
    dispatchEvent(new Event('pagehide'));
    dom.window.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
