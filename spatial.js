const element = id => document.getElementById(id);
const canvas = element('spatial-map');
const context = canvas.getContext('2d');
const select = element('spatial-section');
const status = element('spatial-status');
const count = element('spatial-count');
const legend = element('spatial-legend');
const clearButton = element('spatial-clear');
const plot = canvas.closest('.plot-pair');
const tools = [...document.querySelectorAll('.viewer-toolbar button[data-mode]')];
const palette = [
  '#0069a6', '#d75723', '#228762', '#a44d98', '#895b25', '#5266c6',
  '#b52d54', '#328c9d', '#73790e', '#733eb2', '#b47500', '#2f7650',
  '#a63229', '#6752a0', '#075c69', '#c0567b', '#60783d', '#b06442',
];
let section;
let highlighted = -1;
let zoom = 1;
let offsetX = 0;
let offsetY = 0;
let drag;
let mode = 'pan';
let selection;

function projection() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const [minX, minY, maxX, maxY] = section.bounds;
  const scale = .94 * Math.min(width / (maxX - minX), height / (maxY - minY)) * zoom;
  return { scale, x0: (width - (minX + maxX) * scale) / 2 + offsetX,
    y0: (height - (minY + maxY) * scale) / 2 + offsetY };
}

function inPolygon(x, y, vertices) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const [ax, ay] = vertices[i];
    const [bx, by] = vertices[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function applySelection(kind, vertices) {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of vertices) {
    bounds[0] = Math.min(bounds[0], x);
    bounds[1] = Math.min(bounds[1], y);
    bounds[2] = Math.max(bounds[2], x);
    bounds[3] = Math.max(bounds[3], y);
  }
  const [minX, minY, maxX, maxY] = bounds;
  const groups = section.groups.map(group => group.points.filter(([x, y]) =>
    x >= minX && x <= maxX && y >= minY && y <= maxY &&
    (kind === 'box' || inPolygon(x, y, vertices))));
  selection = { kind, vertices, groups };
  const n = groups.reduce((sum, group) => sum + group.length, 0);
  element('spatial-selection').textContent = n
    ? `${n.toLocaleString('en')} of ${section.total.toLocaleString('en')} bins selected.`
    : 'No bins inside the selection.';
  clearButton.disabled = false;
  render();
}

function clearSelection() {
  selection = undefined;
  clearButton.disabled = true;
  element('spatial-selection').textContent = 'No selection.';
  render();
}

function cancelGesture() {
  if (!drag) return;
  const id = drag.id;
  drag = undefined;
  if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
}

function setMode(value) {
  cancelGesture();
  mode = value;
  plot.dataset.mode = value;
  for (const button of tools) button.setAttribute('aria-pressed', String(button.dataset.mode === value));
  render();
}

function drawShape(kind, vertices, live, scale, x0, y0) {
  const [[ax, ay], ...rest] = vertices;
  const sx = x => x0 + x * scale;
  const sy = y => y0 + y * scale;
  context.save();
  context.lineWidth = 1.5;
  context.strokeStyle = '#244481';
  context.fillStyle = 'rgba(63, 119, 212, 0.12)';
  if (live) context.setLineDash([5, 4]);
  context.beginPath();
  if (kind === 'box') {
    const [bx, by] = rest[0] || vertices[0];
    context.rect(sx(ax), sy(ay), (bx - ax) * scale, (by - ay) * scale);
  } else {
    context.moveTo(sx(ax), sy(ay));
    for (const [x, y] of rest) context.lineTo(sx(x), sy(y));
    if (rest.length > 1) context.closePath();
  }
  if (live) context.fill();
  context.stroke();
  context.restore();
}
let frame;
let request;

function render() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    const bitmapWidth = Math.round(width * ratio);
    const bitmapHeight = Math.round(height * ratio);
    if (canvas.width !== bitmapWidth || canvas.height !== bitmapHeight) {
      canvas.width = bitmapWidth;
      canvas.height = bitmapHeight;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    if (!section) return;
    const { scale, x0, y0 } = projection();
    const size = Math.min(7, Math.max(1.15, 1.65 * zoom));
    const order = Array.from(section.groups.keys()).filter(index => index !== highlighted);
    if (highlighted >= 0) order.push(highlighted);
    for (const index of order) {
      const group = section.groups[index];
      const emphasize = highlighted < 0 || highlighted === index;
      const paint = (points, alpha) => {
        context.globalAlpha = alpha;
        context.fillStyle = group.color;
        for (const [x, y] of points) {
          const px = x0 + x * scale;
          const py = y0 + y * scale;
          if (px >= -size && py >= -size && px <= width + size && py <= height + size) {
            context.fillRect(px - size / 2, py - size / 2, size, size);
          }
        }
      };
      paint(group.points, selection ? (emphasize ? .16 : .06) : (emphasize ? 1 : .15));
      if (selection) paint(selection.groups[index], emphasize ? 1 : .55);
    }
    context.globalAlpha = 1;
    if (selection) drawShape(selection.kind, selection.vertices, false, scale, x0, y0);
    if (drag && drag.kind !== 'pan') drawShape(drag.kind, drag.vertices, true, scale, x0, y0);
  });
}

function reset() {
  cancelGesture();
  zoom = 1;
  offsetX = offsetY = 0;
  render();
}

function updateLegend() {
  const buttons = section.groups.map((group, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'legend-item';
    button.setAttribute('aria-pressed', String(index === highlighted));
    const swatch = document.createElement('i');
    swatch.style.backgroundColor = group.color;
    button.append(swatch, `${group.label} · ${group.points.length.toLocaleString('en')}`);
    button.onclick = () => {
      highlighted = highlighted === index ? -1 : index;
      Array.from(legend.children).forEach((item, i) => item.setAttribute('aria-pressed', String(i === highlighted)));
      render();
    };
    return button;
  });
  legend.replaceChildren(...buttons);
}

async function load(id) {
  request?.abort();
  const current = new AbortController();
  request = current;
  section = undefined;
  clearSelection();
  setMode('pan');
  for (const button of tools) button.disabled = button.dataset.mode !== 'pan';
  highlighted = -1;
  legend.replaceChildren();
  element('spatial-field').textContent = '';
  count.textContent = '—';
  status.textContent = 'Loading tissue map…';
  reset();
  try {
    const response = await fetch(`./data/spatial/${id}.json`, { signal: current.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (request !== current) return;
    const groups = data.labels.map((label, index) => ({ label, color: palette[index % palette.length], points: [] }));
    const missing = { label: 'Unannotated', color: '#9299a6', points: [] };
    const bounds = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y, code] of data.points) {
      (code < 0 ? missing : groups[code]).points.push([x, y]);
      bounds[0] = Math.min(bounds[0], x);
      bounds[1] = Math.min(bounds[1], y);
      bounds[2] = Math.max(bounds[2], x);
      bounds[3] = Math.max(bounds[3], y);
    }
    if (missing.points.length) groups.push(missing);
    section = { groups, bounds, total: data.points.length };
    for (const button of tools) button.disabled = false;
    element('spatial-field').textContent = data.field;
    count.textContent = data.points.length.toLocaleString('en');
    status.textContent = `${select.selectedOptions[0].textContent} · ${data.labels.length} niches`
      + (missing.points.length ? ` · ${missing.points.length.toLocaleString('en')} unannotated` : '');
    updateLegend();
    render();
  } catch (error) {
    if (request === current) status.textContent = 'Unable to load this section. Reload the page to try again.';
  }
}

function changeZoom(factor) {
  zoom = Math.max(.5, Math.min(12, zoom * factor));
  render();
}

function mapPosition(event) {
  const rect = canvas.getBoundingClientRect();
  const { scale, x0, y0 } = projection();
  return [(event.clientX - rect.left - x0) / scale, (event.clientY - rect.top - y0) / scale];
}

function updateGesture(event, final = false) {
  const [cx, cy] = [event.clientX, event.clientY];
  if (drag.kind === 'pan') {
    offsetX = cx - drag.x;
    offsetY = cy - drag.y;
  } else if (drag.kind === 'box') {
    drag.vertices[1] = mapPosition(event);
  } else if (final || Math.hypot(cx - drag.lastX, cy - drag.lastY) >= 3) {
    drag.vertices.push(mapPosition(event));
    drag.lastX = cx;
    drag.lastY = cy;
  }
  drag.distance = Math.max(drag.distance, Math.hypot(cx - drag.startX, cy - drag.startY));
}

canvas.addEventListener('pointerdown', event => {
  if (!section || drag || !event.isPrimary || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, kind: mode, startX: event.clientX, startY: event.clientY,
    lastX: event.clientX, lastY: event.clientY, distance: 0 };
  if (mode === 'pan') {
    drag.x = event.clientX - offsetX;
    drag.y = event.clientY - offsetY;
  } else {
    drag.vertices = [mapPosition(event)];
    render();
  }
});
canvas.addEventListener('pointermove', event => {
  if (drag?.id !== event.pointerId) return;
  updateGesture(event);
  render();
});
canvas.addEventListener('pointerup', event => {
  if (drag?.id !== event.pointerId) return;
  updateGesture(event, true);
  const completed = drag;
  cancelGesture();
  const { kind, distance, vertices } = completed;
  if (kind !== 'pan' && distance >= 4 && vertices.length >= (kind === 'box' ? 2 : 3)) {
    applySelection(kind, vertices);
  } else {
    render();
  }
});
canvas.addEventListener('pointercancel', event => {
  if (drag?.id === event.pointerId) { cancelGesture(); render(); }
});
canvas.addEventListener('lostpointercapture', event => {
  if (drag?.id === event.pointerId) { drag = undefined; render(); }
});
canvas.addEventListener('wheel', event => {
  event.preventDefault();
  if (!drag) changeZoom(event.deltaY < 0 ? 1.15 : 1 / 1.15);
}, { passive: false });
element('spatial-in').onclick = () => { if (!drag) changeZoom(1.25); };
element('spatial-out').onclick = () => { if (!drag) changeZoom(.8); };
element('spatial-reset').onclick = reset;
clearButton.onclick = () => { cancelGesture(); clearSelection(); };
for (const button of tools) button.onclick = () => setMode(button.dataset.mode);
select.onchange = () => {
  const url = new URL(location.href);
  url.searchParams.set('section', select.value);
  history.replaceState(null, '', url);
  load(select.value);
};
const requested = new URLSearchParams(location.search).get('section');
if (Array.from(select.options).some(option => option.value === requested)) select.value = requested;
new ResizeObserver(render).observe(canvas);
load(select.value);
