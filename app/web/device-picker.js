export function createDevicePicker({request, info, liveHelper, prepare, connect, showDialog}) {
  const $ = selector => document.querySelector(selector);
  const dialog = $('#device-picker');
  const host = $('#router-host');
  const list = $('#device-list');
  const status = $('#picker-status');
  const router = $('#router-source');
  const iphone = $('#iphone-source');
  let source = 'router';
  let timer, pending, generation = 0, signature = null, connecting = false;

  function cancelRefresh() {
    generation++;
    clearTimeout(timer);
  }

  function renderDevices(devices) {
    const next = JSON.stringify(devices);
    if (signature === next) return;
    signature = next;
    const focused = document.activeElement?.dataset.device;
    const buttons = devices.map(device => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.device = device.id;
      const name = document.createElement('span');
      name.textContent = device.name;
      const detail = document.createElement('small');
      detail.textContent = device.detail;
      button.append(name, detail);
      button.onclick = async () => {
        if (connecting) return;
        connecting = true;
        cancelRefresh();
        const options = connection();
        for (const element of [router, iphone, host, $('#picker-close'), ...list.children]) element.disabled = true;
        status.textContent = 'Connecting to ' + device.name + '…' + (source === 'iphone' ? ' Check Terminal if asked for permission.' : '');
        try {
          // Unlock sound in the device-selection gesture.
          dispatchEvent(new Event('myot:unlock'));
          if (pending) await pending.catch(() => {});
          await connect({...options, device: device.id});
          dialog.close();
        } catch (error) {
          status.textContent = error.message;
          renderDevices([]);
          schedule(3500);
        } finally {
          connecting = false;
          for (const element of [router, iphone, host, $('#picker-close'), ...list.children]) element.disabled = false;
        }
      };
      return button;
    });
    list.replaceChildren(...buttons);
    if (focused) buttons.find(button => button.dataset.device === focused)?.focus({preventScroll: true});
  }

  function connection() {
    return source === 'router' ? {connection: source, host: host.value.trim()} : {connection: source};
  }

  function schedule(delay) {
    clearTimeout(timer);
    if (dialog.open) timer = setTimeout(refresh, delay);
  }

  async function refresh() {
    if (!dialog.open || connecting) return;
    const current = generation;
    if (pending) {
      await pending.catch(() => {});
      if (generation !== current || !dialog.open || connecting) return;
    }
    if (!liveHelper()) {
      status.textContent = info().preview ? 'Preview mode. Launch the tool normally to see devices.' : 'Open the local tool to see your devices here.';
      $('#picker-helper').hidden = Boolean(info().preview);
      return;
    }
    $('#picker-helper').hidden = true;
    const options = connection();
    if (source === 'router' && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(options.host)) {
      status.textContent = 'Enter your router’s local address.';
      return;
    }
    if (!list.childElementCount) status.textContent = source === 'router' ? 'Checking the router…' : 'Looking for a trusted iPhone…';
    const task = Promise.all([request('/api/command', {command: 'devices', ...options}), prepare()]);
    pending = task;
    let retry = 6000;
    try {
      const [response] = await task;
      if (current !== generation || !dialog.open) return;
      renderDevices(response.devices);
      status.textContent = response.devices.length ? '' : source === 'router'
        ? 'No wireless devices listed yet. Join this router’s Wi-Fi on your phone.'
        : 'Connect your iPhone by USB, unlock it and tap Trust.';
    } catch (error) {
      if (current !== generation || !dialog.open) return;
      renderDevices([]);
      status.textContent = error.message;
      retry = 15000;
    } finally {
      if (pending === task) pending = undefined;
      if (current === generation) schedule(retry);
    }
  }

  function chooseSource(value) {
    if (connecting) return;
    cancelRefresh();
    source = value;
    router.setAttribute('aria-pressed', String(source === 'router'));
    iphone.setAttribute('aria-pressed', String(source === 'iphone'));
    $('#router-address').hidden = source !== 'router';
    $('#picker-hint').textContent = source === 'router' ? 'Select your phone from your OpenWrt router to start.' : 'Leave Wi-Fi on. Plug your iPhone into this Mac, then select it below.';
    $('#picker-help-text').textContent = source === 'router'
      ? 'Use an OpenWrt router you manage, with iw, tcpdump and a trusted SSH key for root from this computer. For other routers, use iPhone via USB on a Mac, or Computer hotspot.'
      : 'Install and open Xcode once. Connect the unlocked phone with a data cable and trust this Mac in Finder and on the phone. Keep it connected while you play.';
    renderDevices([]);
    status.textContent = '';
    refresh();
  }

  router.onclick = () => chooseSource('router');
  iphone.onclick = () => chooseSource('iphone');
  host.oninput = () => {
    cancelRefresh();
    renderDevices([]);
    status.textContent = '';
    schedule(650);
  };
  $('#picker-close').onclick = () => dialog.close();
  dialog.addEventListener('cancel', event => { if (connecting) event.preventDefault(); });
  dialog.addEventListener('close', cancelRefresh);
  addEventListener('pagehide', cancelRefresh);

  return opener => {
    const mac = info().platform === 'darwin';
    iphone.hidden = !mac;
    if (source === 'iphone' && !mac) source = 'router';
    if (!host.value && info().router_host) host.value = info().router_host;
    $('#picker-help').open = false;
    showDialog(dialog, opener);
    chooseSource(source);
  };
}
