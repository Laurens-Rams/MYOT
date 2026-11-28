/* A folded loop of fine contours. This opening composition uses no network data. */
const field = document.querySelector('#opening-field');
const packetLayer = document.querySelector('.opening-packets');
const letters = 'AFDCEBFADCBFEAC';
const trackCount = 16;
const packetsPerTrack = 8;
const tracks = [];
if (packetLayer) {
  for (let lane = 0; lane < trackCount; lane++) {
    const track = document.createElement('div');
    track.className = 'opening-track';
    for (let slot = 0; slot < packetsPerTrack; slot++) {
      const index = slot * trackCount + lane;
      const packet = document.createElement('span');
      const phase = (slot / packetsPerTrack + (lane + 0.3) * 0.618034) % 1;
      const period = 29 + ((index * 17) % 47) * 0.4;
      const reverse = index % 5 < 2;
      packet.className = 'opening-packet';
      packet.textContent = letters[index % letters.length];
      packet.style.offsetDistance = `${100 * phase}%`;
      packet.style.setProperty('--period', `${period}s`);
      packet.style.setProperty('--delay', `${-period * (reverse ? 1 - phase : phase)}s`);
      packet.style.setProperty('--direction', reverse ? 'reverse' : 'normal');
      track.append(packet);
    }
    packetLayer.append(track);
    tracks.push(track);
  }
}

function drawField() {
  const width = field.clientWidth;
  const height = field.clientHeight;
  if (!width || !height) return;
  const density = Math.min(window.devicePixelRatio || 1, 2);
  field.width = Math.round(width * density);
  field.height = Math.round(height * density);
  const ctx = field.getContext('2d');
  if (!ctx) return;

  ctx.scale(density, density);
  ctx.translate(width / 2, height / 2);
  const tau = 2 * Math.PI;
  // An open centre holds the wordmark at every aspect ratio.
  const rx = width * 0.386;
  const ry = height * 0.323;
  const tube = Math.min(width * 0.061, height * 0.145);

  function point(theta, strand) {
    const weave = strand + theta * 3 + 0.5 * Math.sin(2 * theta);
    const thickness = tube * (0.90 + 0.21 * Math.cos(2 * theta - 0.5));
    const fold = Math.cos(weave) * thickness;
    const lift = Math.sin(weave) * thickness;
    const x = Math.cos(theta) * (rx + fold) + Math.sin(2 * theta - 0.2) * tube * 0.30;
    const y = Math.sin(theta) * (ry + 0.62 * fold) + lift * 0.70
      - Math.cos(theta) * ry * 0.31 + Math.sin(3 * theta - 0.8) * ry * 0.17;
    return [x, y];
  }

  const gradient = ctx.createLinearGradient(-width * 0.42, -height * 0.18, width * 0.44, height * 0.21);
  gradient.addColorStop(0, '#bfbfbf');
  gradient.addColorStop(0.25, '#dbdbdb');
  gradient.addColorStop(0.50, '#818181');
  gradient.addColorStop(0.75, '#919191');
  gradient.addColorStop(1, '#dbdbdb');

  const count = width < 500 ? 64 : 92;
  const byStrand = new Map(tracks.map((track, i) => [Math.floor((i + 0.5) * count / trackCount), track]));
  ctx.strokeStyle = gradient;
  ctx.lineWidth = width < 500 ? 0.48 : 0.57;
  for (let i = 0; i < count; i++) {
    const strand = tau * i / count;
    const track = byStrand.get(i);
    const vertices = [];
    ctx.globalAlpha = 0.26 + 0.36 * (0.5 + 0.5 * Math.sin(strand + 1.5));
    ctx.beginPath();
    for (let step = 0; step <= 320; step++) {
      const [x, y] = point(tau * step / 320, strand);
      if (step === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      if (track && step % 2 === 0) {
        vertices.push(`${(x + width / 2).toFixed(2)} ${(y + height / 2).toFixed(2)}`);
      }
    }
    ctx.stroke();
    if (track) track.style.setProperty('--strand', `path("M${vertices.join(' L')} Z")`);
  }
  ctx.globalAlpha = 1;

  if (!packetLayer) return;
  // Fixed pools of light reveal each letter as it travels through the fold.
  const lightCount = 23;
  const lights = Array.from({length: lightCount}, (_, i) => {
    const theta = tau * (i + 0.23 * Math.sin(i * 2.4)) / lightCount;
    const [x, y] = point(theta, tau * ((i * 0.381966) % 1));
    const radius = width * (0.036 + 0.006 * Math.sin(i * 1.7));
    const center = `${(x + width / 2).toFixed(2)}px ${(y + height / 2).toFixed(2)}px`;
    return `radial-gradient(circle ${radius.toFixed(2)}px at ${center}, #000 0%, rgb(0 0 0 / 0.82) 27%, rgb(0 0 0 / 0.22) 68%, transparent 100%)`;
  });
  lights.push('linear-gradient(rgb(0 0 0 / 0.09), rgb(0 0 0 / 0.09))');
  packetLayer.style.maskImage = lights.join(', ');
  packetLayer.dataset.ready = '';
}

if (field) {
  new ResizeObserver(drawField).observe(field);
}
const about = document.querySelector('#about-dialog');
const aboutOpen = document.querySelector('#about-open');
aboutOpen.addEventListener('click', () => about.showModal());
document.querySelector('#about-close').addEventListener('click', () => about.close());
about.addEventListener('close', () => aboutOpen.focus());
about.addEventListener('click', event => {
  if (event.target !== about) return;
  const r = about.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) about.close();
});
