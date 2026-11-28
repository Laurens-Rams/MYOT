// Display ownership separately from whether a source may currently make sound.
export function trackDevice(state, number) {
  return state.devices?.find(d => d.track === number - 1 &&
    (state.source?.mode !== 'wifi' || d.admitted));
}

export function trackName(state, number) {
  const device = trackDevice(state, number);
  if (device) return `${device.name} · ${device.label}${device.primary ? ' · your phone' : ''}`;
  if (state.source?.mode !== 'wifi' && number === 1 && state.track_one_device)
    return `${state.track_one_device.name} · waiting for your phone`;
  return 'No phone assigned';
}

export function trackReading(device, track, connectionLost = false) {
  if (connectionLost) return {value: '—', status: 'Connection lost'};
  if (!device?.admitted) return {value: '—', status: 'Waiting for entry'};
  const wifi = device.wifi;
  const retained = wifi?.associated && wifi.calibrated &&
    !wifi.calibration?.capture && (wifi.signal_fresh || wifi.held) &&
    Number.isFinite(wifi.closeness);
  const value = track?.fresh ? Math.round(track.closeness * 100)
    : retained ? Math.round(wifi.closeness * 100) : '—';
  const leaving = device.release_remaining_s != null
    ? `Leaving · ${device.release_remaining_s.toFixed(1)} s` : null;
  const status = wifi?.held && retained ? `Last reading${leaving ? ' · ' + leaving.toLowerCase() : ''}`
    : leaving || (track?.fresh ? `Updated ${track.age_s.toFixed(1)} s ago` : 'Signal missing');
  return {value, status};
}
