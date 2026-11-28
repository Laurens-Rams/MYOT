const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {JSDOM} = require('jsdom');

async function check() {
  const web = path.join(__dirname, '../app/web');
  const dom = new JSDOM(fs.readFileSync(path.join(web, 'index.html'), 'utf8'));
  global.document = dom.window.document;
  global.addEventListener = dom.window.addEventListener.bind(dom.window);
  global.dispatchEvent = dom.window.dispatchEvent.bind(dom.window);
  global.Event = dom.window.Event;
  const dialog = document.querySelector('#device-picker');
  const {createDevicePicker} = await import(pathToFileURL(path.join(web, 'device-picker.js')).href);
  const originalTimeout = global.setTimeout;
  const settle = () => new Promise(resolve => setImmediate(resolve));
  let refresh, requests = 0;
  try {
    global.setTimeout = callback => { refresh = callback; return 1; };
    const open = createDevicePicker({
      info: () => ({platform:'darwin', preferred_input:'router', router_host:'192.168.1.1'}),
      liveHelper: () => true, prepare: async () => {},
      showDialog: () => { dialog.open = true; },
      request: async () => { requests++; return {devices:[{id:'test',name:'Test phone',detail:'USB'}]}; },
      connect: async () => { throw Error('The receiver closed before the session started.'); }
    });
    open();
    await settle();
    document.querySelector('#iphone-source').click();
    await settle();
    document.querySelector('#device-list button').click();
    await settle();
    const before = requests;
    await refresh();
    assert.ok(requests > before);
    assert.ok(document.querySelector('#device-list button'));
    const failure = document.querySelector('#picker-error');
    assert.equal(failure.hidden, false);
    assert.match(failure.textContent, /receiver closed/);
    assert.equal(dialog.open, true);
    document.querySelector('#router-source').click();
    await settle();
    assert.equal(failure.hidden, true);
    console.log('A failed connection stays visible through a device-list refresh and clears on changing source.');
  } finally {
    global.setTimeout = originalTimeout;
    dom.window.close();
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
