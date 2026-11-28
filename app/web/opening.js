/* A folded loop of fine contours. This opening composition uses no network data. */
const field = document.querySelector('#opening-field');
const packetLayer = document.querySelector('.opening-packets');
const letters = 'AFDCEBFADCBFEAC';
const packets = [];
if (packetLayer) {
  for (const [index, letter] of Array.from(letters).entries()) {
    const packet = document.createElement('span');
    const phase = (index + 0.4) / letters.length;
    const period = 29 + (7 * index) % 19;
    const reverse = index % 3 === 1;
    packet.className = 'opening-packet';
    packet.textContent = letter;
    packet.style.offsetDistance = `${100 * phase}%`;
    packet.style.setProperty('--period', `${period}s`);
    packet.style.setProperty('--delay', `${-period * (reverse ? 1 - phase : phase)}s`);
    packet.style.setProperty('--direction', reverse ? 'reverse' : 'normal');
    packetLayer.append(packet);
    packets.push(packet);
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
  // Each letter follows one of the actual drawn strands, including through the fold.
  const byStrand = new Map(packets.map((packet, i) => [Math.floor((i + 0.5) * count / packets.length), packet]));
  ctx.strokeStyle = gradient;
  ctx.lineWidth = width < 500 ? 0.48 : 0.57;
  for (let i = 0; i < count; i++) {
    const strand = tau * i / count;
    const packet = byStrand.get(i);
    const vertices = [];
    ctx.globalAlpha = 0.26 + 0.36 * (0.5 + 0.5 * Math.sin(strand + 1.5));
    ctx.beginPath();
    for (let step = 0; step <= 320; step++) {
      const [x, y] = point(tau * step / 320, strand);
      if (step === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      if (packet && step % 2 === 0) {
        vertices.push(`${(x + width / 2).toFixed(2)} ${(y + height / 2).toFixed(2)}`);
      }
    }
    ctx.stroke();
    if (packet) packet.style.offsetPath = `path("M${vertices.join(' L')} Z")`;
  }
  ctx.globalAlpha = 1;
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
