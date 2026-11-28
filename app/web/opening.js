/* A folded loop of fine contours. This opening composition uses no network data. */
const field = document.querySelector('#opening-field');

function drawField() {
  const bounds = field.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const density = Math.min(window.devicePixelRatio || 1, 2);
  field.width = Math.round(bounds.width * density);
  field.height = Math.round(bounds.height * density);
  const ctx = field.getContext('2d');
  if (!ctx) return;

  const width = bounds.width;
  const height = bounds.height;
  ctx.scale(density, density);
  ctx.translate(width / 2, height / 2);
  const tau = 2 * Math.PI;
  // An open centre holds the wordmark at every aspect ratio.
  const rx = width * 0.386;
  const ry = height * 0.323;
  const tube = Math.min(width * 0.061, height * 0.145);
  const scale = Math.min(1, width / 640);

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

  // Draw continuous filaments as well as arcs. Variable length leaves ink and space.
  const gradient = ctx.createLinearGradient(-width * 0.42, -height * 0.18, width * 0.44, height * 0.21);
  gradient.addColorStop(0, '#b7c1c8');
  gradient.addColorStop(0.25, '#d7dbdf');
  gradient.addColorStop(0.50, '#748493');
  gradient.addColorStop(0.75, '#8193a5');
  gradient.addColorStop(1, '#d5dce1');

  function trace(start, end, strand, segments) {
    ctx.beginPath();
    for (let part = 0; part <= segments; part++) {
      const [x, y] = point(start + (end - start) * part / segments, strand);
      if (part === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const count = width < 500 ? 64 : 92;
  ctx.strokeStyle = gradient;
  ctx.lineWidth = width < 500 ? 0.48 : 0.57;
  for (let i = 0; i < count; i++) {
    const strand = tau * i / count;
    ctx.globalAlpha = 0.26 + 0.36 * (0.5 + 0.5 * Math.sin(strand + 1.5));
    trace(0, tau, strand, 320);
  }
  // Blue and white echo the sent/received colours of the live circle.
  ctx.lineWidth = 0.8 * scale + 0.25;
  for (let i = 0; i < 19; i++) {
    const strand = i * 0.071 + 1.6;
    ctx.strokeStyle = i % 4 === 0 ? '#c6dbff' : '#659bff';
    ctx.globalAlpha = 0.6;
    trace(3.23 + i * 0.007, 4.47 - i * 0.015, strand, 95);
  }
  ctx.globalAlpha = 1;
}

if (field) {
  new ResizeObserver(drawField).observe(field);
  drawField();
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
