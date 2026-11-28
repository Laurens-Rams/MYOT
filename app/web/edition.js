import {browserSystem, guideFor, setupProblem, systems} from './setup-guide.js';

const $ = selector => document.querySelector(selector);
const token = $('meta[name="airfield-token"]')?.content;
const detected = browserSystem(navigator);
const begin = $('#begin');
const beginLabel = begin.querySelector('[data-button-label]') || begin;
const guide = $('#setup-guide');
const guestDialog = $('#guest-dialog');
const local = Boolean(token);
let setupInfo = {};
let topic = 'launch';
let operation = '';
let started = false;
let engineReady = false;
let audioPlaying = false;
let guestUrl = '';
let guestSignature;
let lastObservedAt = -Infinity;
let lastState;
let action = 'connect';

function setText(element, value) {
  if (element && element.textContent !== value) element.textContent = value;
}

function setError(message = '') {
  setText($('#session-error'), message);
  $('#session-error').hidden = !message;
}

async function request(path, body) {
  const headers = {'X-Airfield-Token': token};
  if (body) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(path, {
      method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
      headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(12000)
    });
  } catch {
    throw Error('The local tool is unreachable. Check its terminal and try again.');
  }
  if (response.status === 403) throw Error('The local session has changed. Open the address in the launcher again.');
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'The local tool could not complete this request.');
  return data;
}

function renderGuide() {
  const platform = setupInfo.platform || detected;
  const known = Object.hasOwn(systems, platform);
  $('#guide-platform').hidden = known;
  const os = known ? platform : $('#guide-platform-select').value;
  const content = guideFor(topic, os, setupInfo.message);
  setText($('#guide-platform-name'), systems[os] || '');
  setText($('#guide-title'), content.title);
  const steps = content.steps.map(([title, line, command, ending]) => {
    const item = document.createElement('li');
    const group = document.createElement('div');
    const heading = document.createElement('strong');
    heading.textContent = title;
    const text = document.createElement('p');
    text.append(line);
    if (command) {
      const code = document.createElement('code');
      code.textContent = command;
      text.append(code, ending);
    }
    group.append(heading, text);
    item.append(group);
    return item;
  });
  $('#guide-steps').replaceChildren(...steps);
  for (const selector of ['#guide-source', '#guide-download']) {
    const link = $(selector);
    if (link) link.hidden = !(content.source && link.getAttribute('href'));
  }
}

function openDialog(dialog, opener) {
  if (!dialog || dialog.open) return;
  dialog.addEventListener('close', () => {
    if (opener?.getClientRects().length) opener.focus({preventScroll: true});
  }, {once: true});
  dialog.showModal();
}

$('#show-guide').onclick = () => { renderGuide(); openDialog(guide, $('#show-guide')); };
$('#guide-platform-select').onchange = renderGuide;
$('#guide-close').onclick = () => guide.close();
$('#guest-info').onclick = () => openDialog(guestDialog, $('#guest-info'));
$('#guest-dialog-close').onclick = () => guestDialog.close();

function showSetup(next, nextTopic, message) {
  action = next;
  topic = nextTopic;
  const labels = {connect: 'Connect', check: 'Check again', preparing: 'Preparing…', checking: 'Checking…', starting: 'Connecting…'};
  setText(beginLabel, labels[next]);
  begin.disabled = !['connect', 'check'].includes(next);
  setText($('#setup-status'), message);
  $('#show-guide').hidden = ['preparing', 'checking', 'starting'].includes(next);
  if (guide.open) renderGuide();
}

function phase(value) {
  document.body.dataset.phase = value;
  $('#waiting').hidden = value !== 'waiting';
  $('#session-controls').hidden = value === 'setup';
  $('#session-note').hidden = value !== 'live';
  if (value === 'setup' && guestDialog.open) guestDialog.close();
  if (value !== 'setup' && guide.open) guide.close();
}

function guestNotice(notice) {
  if (!notice) return;
  const signature = [notice.url, Boolean(notice.automatic)].join('|');
  if (signature === guestSignature) return;
  guestSignature = signature;
  let url = '';
  try {
    const address = new URL(notice.url);
    if (address.protocol === 'http:' && !address.username && !address.password) url = address.href;
  } catch { /* The local server can report that its notice is unavailable. */ }
  guestUrl = url;
  const instruction = !url
    ? 'Show the Wi-Fi notice on this computer before the phone joins.'
    : notice.automatic
      ? 'The notice may open when the phone joins. If it doesn’t, open this address on the phone.'
      : 'After joining, open this address on the phone to read the Wi-Fi notice.';
  setText($('#notice-hint'), instruction);
  setText($('#guest-description'), instruction);
  for (const id of ['#notice-url', '#guest-link']) {
    const link = $(id);
    if (url) {
      if (link.getAttribute('href') !== url) link.href = url;
      setText(link, url);
    } else {
      link.removeAttribute('href');
      setText(link, '');
    }
    link.hidden = !url;
  }
  for (const id of ['#copy-notice', '#copy-guest-link']) {
    const button = $(id);
    if (button) button.hidden = !url;
  }
}

function copyHandler(buttonId, linkId) {
  const button = $(buttonId);
  if (!button) return;
  const label = button.textContent;
  let reset;
  button.onclick = async () => {
    if (!guestUrl) return;
    try {
      await navigator.clipboard.writeText(guestUrl);
      setText(button, 'Copied');
    } catch {
      const range = document.createRange();
      range.selectNodeContents($(linkId));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      setText(button, 'Address selected');
    }
    clearTimeout(reset);
    reset = setTimeout(() => setText(button, label), 1800);
  };
}
copyHandler('#copy-notice', '#notice-url');
copyHandler('#copy-guest-link', '#guest-link');

function showState(state) {
  // A poll sent before Connect can arrive after the successful command response.
  const observedAt = state.edition_state_at;
  if (Number.isFinite(observedAt)) {
    if (observedAt < lastObservedAt) return;
    lastObservedAt = observedAt;
  }
  lastState = state;
  if (!started || operation === 'stop') return;
  if (state.connection_lost) {
    phase('waiting');
    setText($('#waiting-title'), 'Connection interrupted');
    setText($('#waiting-message'), 'Keep the launcher open. The circle will return when it reconnects.');
    $('#guest-path').hidden = true;
    return;
  }
  if (state.source?.state === 'error' || !state.running) {
    started = false;
    dispatchEvent(new Event('myot:stop-audio'));
    phase('setup');
    const message = state.source?.state === 'error' ? state.source.message : 'The session ended. Check the connection to start again.';
    setupInfo = {...setupInfo, ready: false, running: false, message};
    showSetup('check', setupProblem(setupInfo)[0], message);
    return;
  }
  const live = Boolean(state.wifi?.phones?.length);
  phase(live ? 'live' : 'waiting');
  $('#guest-path').hidden = false;
  guestNotice(state.guest_notice);
  setText($('#waiting-title'), 'Join the shared Wi-Fi');
  setText($('#waiting-message'), 'On your phone, join this computer’s hotspot. Open an app to bring the circle to life.');
  setText($('#session-note'), 'Blue · sent     White · received     App and action labels are estimates');
}

addEventListener('myot:state', event => showState(event.detail));
addEventListener('myot:audio', event => {
  audioPlaying = event.detail.playing;
  setText($('#sound-button'), audioPlaying ? 'Mute' : 'Enable sound');
  $('#sound-button').setAttribute('aria-pressed', String(audioPlaying));
});
addEventListener('myot:error', event => { if (started && !lastState?.connection_lost) setError(event.detail); });
$('#sound-button').onclick = () => $('#sound-toggle')?.click();
$('#fullscreen').hidden = !document.fullscreenEnabled;
$('#fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { setError('Fullscreen is unavailable in this browser.'); }
};

async function loadEngine() {
  if (engineReady) return;
  const preferences = await request('/browser-preset.json');
  for (const [key, value] of Object.entries(preferences)) {
    localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
  for (const link of $('#engine-styles').content.children) document.head.append(link.cloneNode(true));
  document.head.append($('#edition-style'));
  await import('./app.js');
  engineReady = true;
}

async function check() {
  showSetup('checking', topic, 'Checking this computer…');
  try {
    setupInfo = await request('/api/setup');
  } catch (error) {
    showSetup('check', 'offline', error.message);
    return;
  }
  guestNotice(setupInfo.guest_notice || {url: null, automatic: false});
  const [problem, message] = setupProblem(setupInfo);
  if (setupInfo.preview || !setupInfo.ready && !setupInfo.running) {
    showSetup('check', problem, message);
    return;
  }
  if (!engineReady) {
    showSetup('preparing', 'engine', 'Loading the instruments…');
    try { await loadEngine(); }
    catch {
      showSetup('check', 'engine', 'The instruments could not load. Reopen the local tool.');
      return;
    }
  }
  showSetup('connect', problem, message);
  if (setupInfo.running) {
    started = true;
    phase('waiting');
    if (lastState?.running) showState(lastState);
  }
}

$('#stop-session').onclick = async () => {
  if (operation) return;
  operation = 'stop';
  try {
    dispatchEvent(new Event('myot:stop-audio'));
    await request('/api/command', {command: 'stop'});
    started = false;
    phase('setup');
    setError();
    await check();
    begin.focus({preventScroll: true});
  } catch (error) { setError(error.message); }
  finally { operation = ''; }
};

begin.onclick = async () => {
  if (operation) return;
  if (!local) {
    if (!detected && (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform))) {
      renderGuide();
      openDialog(guide, begin);
    } else {
      window.open('http://127.0.0.1:61329/', '_blank', 'noopener,noreferrer');
      showSetup('check', 'launch', 'If the local tab didn’t open, start the tool on this computer.');
    }
    return;
  }
  operation = action;
  try {
    setError();
    if (action === 'check') { await check(); return; }
    showSetup('starting', 'ready', 'Starting the circle and sound…');
    dispatchEvent(new Event('myot:unlock'));
    const state = await request('/api/command', {command: 'start', mode: 'wifi'});
    started = true;
    showState(lastState?.edition_state_at > state.edition_state_at ? lastState : state);
    if (started && !audioPlaying) $('#sound-toggle')?.click();
  } catch (error) {
    dispatchEvent(new Event('myot:stop-audio'));
    setupInfo = {...setupInfo, ready: false, message: error.message};
    showSetup('check', setupProblem(setupInfo)[0], error.message);
  } finally { operation = ''; }
};

if (local) await check();
else showSetup('connect', 'launch', 'Start the local tool on your computer.');
