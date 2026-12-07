import { insidePolygon } from './plot-selection.js';

const element = id => document.getElementById(id);
const plot = element('plot');
const overview = element('overview');
const featurePlot = element('feature-plot');
const feature = element('viewer-feature');
const status = element('status');
const detail = element('detail');
const age = element('age');
const cluster = element('cluster');
const gene = element('gene');
const color = element('color-mode');
const query = new URLSearchParams(location.search);
const compositionLink = element('open-composition');
const palette = ['#197f72', '#ac5e27', '#5956a4', '#b14373', '#3067a7', '#698037', '#854d36', '#027f96'];
const overviewPalette = ['#77e4c4', '#fdbe8d', '#a8a2f6', '#f69dc7', '#91c4ff', '#c4e27a', '#ef9780', '#6ee5ef'];
const initialView = { zoom: 1, x: 0, y: 0 };
let view = { ...initialView };
let data;
let catalog;
let catalogs;
let bounds;
let groups;
let groupIndex;
let visible = [];
const rendered = new Map();
let mode = "pan";
let pinned;
let hovered;
let drag;
let box;
let selection;

export function atlasState() {
  return { data, catalog, catalogs, cells: selection ? visible.filter(cell => selection.has(cell)) : visible };
}

function changed() {
  document.dispatchEvent(new Event('atlaschange'));
}

function options(select, values) {
  for (const value of values) select.add(new Option(value, value));
}

function viewport(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { context, width, height };
}

function draw(canvas, cells, position, decorative = false, featureGene = gene?.value) {
  const { context, width, height } = viewport(canvas);
  const scale = Math.min(width * .86 / bounds.width, height * .86 / bounds.height) * position.zoom;
  const index = data.genes.indexOf(featureGene);
  const geneIndex = decorative || index < 0 ? -1 : index + 4;
  const max = geneIndex < 0 ? 0 : data.maxima[geneIndex - 4];
  const colors = decorative ? overviewPalette : palette;
  const field = decorative ? 2 : Number(color.value);
  const midX = width / 2 + position.x;
  const midY = height / 2 + position.y;
  if (!decorative) {
    context.fillStyle = "#fcfdff";
    context.fillRect(0, 0, width, height);
    drawGrid(context, width, height, midX, midY, scale);
  }
  const radius = decorative ? 1.65 : Math.min(4, 2.3 * Math.sqrt(position.zoom));
  const points = [];
  const buckets = new Map();
  for (const cell of cells) {
    const x = midX + (cell[0] - bounds.x) * scale;
    const y = midY - (cell[1] - bounds.y) * scale;
    if (x < -radius || y < -radius || x > width + radius || y > height + radius) continue;
    const level = geneIndex < 0 || !max ? 0 : Math.log1p(cell[geneIndex]) / Math.log1p(max);
    const category = field === 2 ? groupIndex.get(cell[2]) : data.stages.indexOf(cell[3]);
    const fill = geneIndex < 0
      ? (field === 2 ? data.groupColors?.[cell[2]] : undefined) ?? colors[category % colors.length]
      : `hsl(165 64% ${92 - Math.round(63 * level)}%)`;
    const dim = !decorative && selection && !selection.has(cell) ? 1 : 0;
    const key = dim + fill;
    if (!buckets.has(key)) buckets.set(key, { fill, dim, points: [] });
    const point = { x, y, cell };
    buckets.get(key).points.push(point);
    if (!decorative) points.push(point);
  }
  for (const bucket of [...buckets.values()].sort((a, b) => b.dim - a.dim)) {
    context.globalAlpha = decorative ? .57 : bucket.dim ? .13 : .77;
    context.fillStyle = bucket.fill;
    context.beginPath();
    for (const { x, y } of bucket.points) {
      context.moveTo(x + radius, y);
      context.arc(x, y, radius, 0, 2 * Math.PI);
    }
    context.fill();
  }
  if (decorative) return;
  rendered.set(canvas, points);
  context.globalAlpha = 1;
  const active = points.find(point => point.cell === (pinned ?? hovered));
  if (active) {
    context.strokeStyle = '#152c52';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(active.x, active.y, radius + 3, 0, Math.PI * 2);
    context.stroke();
  }
  if (box?.canvas === canvas) {
    const [first, ...rest] = box.points;
    const last = box.points.at(-1);
    context.strokeStyle = '#365db7';
    context.fillStyle = '#365db71c';
    context.setLineDash([5, 4]);
    context.beginPath();
    if (mode === 'box') {
      context.rect(first.x, first.y, last.x - first.x, last.y - first.y);
    } else {
      context.moveTo(first.x, first.y);
      for (const point of rest) context.lineTo(point.x, point.y);
      context.closePath();
    }
    context.fill();
    context.stroke();
  }
}

function drawGrid(context, width, height, midX, midY, scale) {
  const ideal = 62 / scale;
  const magnitude = 10 ** Math.floor(Math.log10(ideal));
  const step = ([1, 2, 5, 10].find(value => value * magnitude >= ideal) ?? 10) * magnitude;
  if (!Number.isFinite(step)) return;
  context.font = '10px ui-monospace, monospace';
  context.fillStyle = '#64738b';
  context.strokeStyle = '#edf1f7';
  context.beginPath();
  const number = value => String(Number(value.toPrecision(4)));
  for (let value = Math.ceil((bounds.x - midX / scale) / step) * step; ; value += step) {
    const x = midX + (value - bounds.x) * scale;
    if (x > width) break;
    context.moveTo(x, 0);
    context.lineTo(x, height);
    if (x > 26 && x < width - 18) context.fillText(number(value), x + 3, height - 7);
  }
  for (let value = Math.ceil((bounds.y + (midY - height) / scale) / step) * step; ; value += step) {
    const y = midY - (value - bounds.y) * scale;
    if (y < 0) break;
    context.moveTo(0, y);
    context.lineTo(width, y);
    if (y > 12 && y < height - 24) context.fillText(number(value), 5, y - 4);
  }
  context.stroke();
}

function render() {
  if (!data || !plot) return;
  const name = data.genes.find(symbol => symbol.toLowerCase() === feature.value.trim().toLowerCase());
  draw(plot, visible, view);
  element('feature-download').disabled = !name;
  element('feature-status').textContent = name
    ? `${name} · ${catalog.expressionLabel} 0–${data.maxima[data.genes.indexOf(name)]} (log color scale)`
    : 'Enter a gene symbol to view its expression.';
  if (name) draw(featurePlot, visible, view, false, name);
  else { viewport(featurePlot); rendered.delete(featurePlot); }
  updateDetail(pinned ?? hovered);
}

function filter() {
  if (!data) return;
  visible = data.cells.filter(cell => (!age.value || cell[3] === age.value)
    && (!cluster.value || cell[2] === cluster.value));
  if (!plot) { changed(); return; }
  status.textContent = `${visible.length.toLocaleString()} / ${data.cells.length.toLocaleString()} points shown`
    + (data.sourceCellCount ? ` · ${data.sourceCellCount.toLocaleString()} ${catalog.observationUnit ?? 'nuclei'} in source data` : '');
  if (pinned && !visible.includes(pinned)) pinned = undefined;
  hovered = undefined;
  const selected = atlasState().cells;
  const counts = new Map();
  if (selection) for (const cell of selected) counts.set(cell[2], (counts.get(cell[2]) ?? 0) + 1);
  element('selection-summary').textContent = selection
    ? [`${selected.length.toLocaleString()} cells selected`, ...[...counts].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([label, count]) => `${label} · ${count}`)].join('  |  ')
    : 'Use Box Select or Lasso to select cells.';
  element('clear-box').disabled = !selection;
  const legend = element('legend');
  legend.replaceChildren();
  if (gene.value) {
    const name = document.createElement('span');
    name.textContent = `${gene.value} ${catalog.expressionLabel} (log color scale)`;
    const gradient = document.createElement('div');
    gradient.className = 'gradient';
    const range = document.createElement('span');
    range.textContent = `0 — ${data.maxima[data.genes.indexOf(gene.value)]}`;
    legend.append(name, gradient, range);
  } else {
    const field = Number(color.value);
    const categories = field === 2 ? groups : data.stages;
    const shown = new Set(visible.map(cell => cell[field]));
    for (const group of categories.filter(value => shown.has(value))) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'legend-item';
      const selector = field === 2 ? cluster : age;
      item.setAttribute('aria-pressed', String(selector.value === group && Boolean(group)));
      item.onclick = () => { selector.value = selector.value === group ? '' : group; filter(); };
      const swatch = document.createElement('i');
      swatch.style.backgroundColor = (field === 2 ? data.groupColors?.[group] : undefined)
        ?? palette[categories.indexOf(group) % palette.length];
      item.append(swatch, group);
      legend.append(item);
    }
  }
  const url = new URL(compositionLink.href);
  url.searchParams.delete('age');
  url.searchParams.delete('cluster');
  if (age.value) url.searchParams.set('age', age.value);
  if (cluster.value) url.searchParams.set('cluster', cluster.value);
  compositionLink.href = url.href;
  render();
  changed();
}

function zoom(factor) {
  const nextZoom = Math.max(.5, Math.min(10, view.zoom * factor));
  const ratio = nextZoom / view.zoom;
  view = { zoom: nextZoom, x: view.x * ratio, y: view.y * ratio };
  render();
}

function updateDetail(cell) {
  if (!cell) {
    detail.textContent = visible.length ? 'Hover to inspect a point. Click to pin its details.' : 'No cells match the current filters.';
    return;
  }
  const symbols = [...new Set([gene.value, feature.value].filter(Boolean).map(value =>
    data.genes.find(symbol => symbol.toLowerCase() === value.trim().toLowerCase())).filter(Boolean))];
  const values = symbols.map(symbol => `${symbol} ${cell[data.genes.indexOf(symbol) + 4]}`);
  detail.textContent = [pinned ? 'Pinned' : 'Current cell', cell[2], cell[3],
    `UMAP (${cell[0].toFixed(2)}, ${cell[1].toFixed(2)})`, ...values].filter(Boolean).join(' · ');
}

function nearest(canvas, event) {
  let minimum = 64;
  let cell;
  for (const point of rendered.get(canvas) ?? []) {
    const distance = (point.x - event.offsetX) ** 2 + (point.y - event.offsetY) ** 2;
    if (distance < minimum) { minimum = distance; cell = point.cell; }
  }
  return cell;
}

function bindPlot(canvas) {
  canvas.addEventListener('wheel', event => {
    if (!data || box || drag) return;
    event.preventDefault();
    zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15);
  }, { passive: false });
  canvas.addEventListener('pointerdown', event => {
    if (!data || !event.isPrimary || event.button !== 0 || !rendered.has(canvas)) return;
    canvas.setPointerCapture(event.pointerId);
    pinned = hovered = undefined;
    if (mode === 'pan') {
      drag = { startX: event.clientX, startY: event.clientY, x: view.x, y: view.y };
    } else {
      const first = { x: event.offsetX, y: event.offsetY };
      box = { canvas, points: [first, first] };
    }
  });
  canvas.addEventListener('pointermove', event => {
    if (box?.canvas === canvas && event.isPrimary) {
      const last = { x: event.offsetX, y: event.offsetY };
      box.points[box.points.length - 1] = last;
      if (mode === 'lasso' && Math.hypot(last.x - box.points.at(-2).x, last.y - box.points.at(-2).y) >= 3) box.points.push(last);
      render();
    } else if (drag && event.isPrimary) {
      view.x = drag.x + event.clientX - drag.startX;
      view.y = drag.y + event.clientY - drag.startY;
      render();
    } else if (!pinned) {
      const cell = nearest(canvas, event);
      if (cell !== hovered) { hovered = cell; render(); }
    }
  });
  canvas.addEventListener('pointerup', event => {
    if (!event.isPrimary) return;
    if (box?.canvas === canvas) {
      const first = box.points[0];
      const last = { x: event.offsetX, y: event.offsetY };
      box.points[box.points.length - 1] = last;
      if (mode === 'box' && Math.hypot(first.x - last.x, first.y - last.y) >= 4) {
        selection = new Set(rendered.get(canvas).filter(({ x, y }) =>
          x >= Math.min(first.x, last.x) && x <= Math.max(first.x, last.x)
          && y >= Math.min(first.y, last.y) && y <= Math.max(first.y, last.y)).map(point => point.cell));
      } else if (mode === 'lasso' && box.points.length >= 4) {
        selection = new Set(rendered.get(canvas).filter(({ x, y }) => insidePolygon(x, y, box.points)).map(point => point.cell));
      }
      box = undefined;
      filter();
    } else if (drag && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) {
      pinned = nearest(canvas, event);
      render();
    }
  });
  canvas.addEventListener('lostpointercapture', () => {
    drag = undefined;
    if (box) { box = undefined; render(); }
  });
  canvas.addEventListener('pointerleave', () => {
    if (hovered) { hovered = undefined; render(); }
  });
}

if (plot) {
  for (const select of [age, cluster, gene, color]) select.addEventListener('change', filter);
  feature.addEventListener('input', render);
  element('in').onclick = () => zoom(1.25);
  element('out').onclick = () => zoom(.8);
  element('fit-view').onclick = () => { view = { ...initialView }; render(); };
  const tools = [...document.querySelectorAll('[data-mode]')];
  function setMode(value) {
    mode = value;
    for (const button of tools) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    element('explore').dataset.mode = mode;
  }
  for (const button of tools) button.onclick = () => setMode(button.dataset.mode);
  element('reset').onclick = () => {
    for (const select of [age, cluster, gene]) select.value = '';
    color.value = '2';
    feature.value = data?.genes[0] ?? '';
    selection = pinned = undefined;
    view = { ...initialView };
    setMode('pan');
    filter();
  };
  element('clear-box').onclick = () => { selection = undefined; filter(); };
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    selection = pinned = undefined;
    filter();
  });
  for (const [canvas, button, filename] of [
    [plot, 'plot-download', 'atlas-annotation-umap.png'],
    [featurePlot, 'feature-download', 'atlas-expression-umap.png'],
  ]) {
    bindPlot(canvas);
    element(button).onclick = () => {
      if (!data || !rendered.has(canvas)) return;
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = filename;
      link.click();
    };
  }
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

try {
  const config = await loadJson('./data/catalog.json');
  catalogs = Array.isArray(config.datasets) ? config.datasets : [config];
  const requested = query.get('atlas');
  const defaultId = overview ? 'fm-svz' : (config.defaultDataset ?? 'fm-svz');
  catalog = catalogs.find(item => item.id === (overview ? defaultId : requested))
    || catalogs.find(item => item.id === defaultId) || catalogs[0];
  const atlas = await loadJson(catalog.dataFile);
  if (!atlas.cells?.length || !atlas.genes?.length) throw new Error('Empty atlas');
  const extents = atlas.cells.reduce(([minX, maxX, minY, maxY], [x, y]) =>
    [Math.min(minX, x), Math.max(maxX, x), Math.min(minY, y), Math.max(maxY, y)],
  [Infinity, -Infinity, Infinity, -Infinity]);
  const [minX, maxX, minY, maxY] = extents;
  bounds = { width: maxX - minX || 1, height: maxY - minY || 1,
    x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  groups = [...new Set(atlas.cells.map(cell => cell[2]))].sort();
  groupIndex = new Map(groups.map((group, i) => [group, i]));
  const ages = [...new Set(atlas.cells.map(cell => cell[3]))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }));
  atlas.stages = ages;
  atlas.maxima = atlas.genes.map((_, i) => atlas.cells.reduce((max, cell) => Math.max(max, cell[i + 4]), 0));
  data = atlas;
  visible = atlas.cells;
  if (age) {
    options(age, ages.filter(Boolean));
    options(cluster, groups);
    age.hidden = !ages.some(Boolean);
    element('stage-label').hidden = age.hidden;
    element('stage-label').textContent = catalog.stageLabel;
    element('group-label').textContent = catalog.groupLabel;
    if (ages.includes(query.get('age'))) age.value = query.get('age');
    if (groups.includes(query.get('cluster'))) cluster.value = query.get('cluster');
    if (!plot) {
      for (const select of [age, cluster]) select.addEventListener('change', filter);
      const stored = sessionStorage.getItem('atlas-composition-box');
      sessionStorage.removeItem('atlas-composition-box');
      if (stored) {
        const payload = JSON.parse(stored);
        if (payload.path === location.pathname + location.search && payload.file === catalog.dataFile) {
          selection = new Set(payload.indices.map(index => data.cells[index]).filter(Boolean));
          const clear = element('clear-composition-box');
          clear.hidden = false;
          clear.onclick = () => { selection = undefined; clear.hidden = true; filter(); };
        }
      }
    }
  }
  if (plot) {
    const atlasPicker = element('viewer-atlas');
    for (const item of catalogs) atlasPicker.add(new Option(item.name, item.id));
    atlasPicker.value = catalog.id;
    atlasPicker.onchange = () => {
      const url = new URL(location.pathname, location.href);
      url.searchParams.set('atlas', atlasPicker.value);
      location.assign(url);
    };
    options(gene, atlas.genes);
    color.options[0].textContent = catalog.groupLabel;
    color.options[1].textContent = catalog.stageLabel;
    color.options[1].disabled = !ages.some(Boolean);
    gene.options[0].textContent = catalog.groupLabel;
    feature.value = data.genes[0];
    compositionLink.onclick = event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !selection) return;
      const url = new URL(compositionLink.href);
      const indices = data.cells.flatMap((cell, index) => selection.has(cell) ? [index] : []);
      sessionStorage.setItem('atlas-composition-box', JSON.stringify({
        path: url.pathname + url.search, file: catalog.dataFile, indices,
      }));
    };
  }
  const texts = {
    project: catalog.project, 'dataset-name': catalog.name, 'citation-name': catalog.name,
    'viewer-dataset': (catalog.demo ? 'Demo data · ' : '') + catalog.name + ' · ' + catalog.summary,
    'viewer-count': atlas.cells.length.toLocaleString(),
    'viewer-count-label': `Plotted ${catalog.observationUnit ?? 'nuclei'}`,
    summary: catalog.summary, 'method-text': catalog.methods, total: atlas.cells.length.toLocaleString(),
    'home-preview-name': catalog.name, 'home-project': catalog.project, 'home-dataset-title': catalog.name,
    'home-summary': catalog.summary, 'home-tissue': [catalog.species, catalog.tissue, catalog.platform].filter(Boolean).join(' · '),
    'home-cells': (atlas.sourceCellCount ?? atlas.cells.length).toLocaleString(), 'home-groups': groups.length.toLocaleString(),
    'home-cell-label': `Source ${catalog.observationUnit ?? (atlas.sourceCellCount ? 'nuclei' : 'cells')}`,
    'home-stage-label': catalog.stageLabel, 'home-stages': ages.filter(Boolean).length.toLocaleString(),
    'home-genes': atlas.genes.length.toLocaleString(),
    'home-preview-caption': `Static UMAP · ${atlas.cells.length.toLocaleString()} ${atlas.sourceCellCount > atlas.cells.length ? 'sampled ' : ''}${catalog.observationUnit ?? 'nuclei'}`,
    'home-data-status': catalog.demo
      ? 'This preview shows the Allen developing mouse visual cortex demo.'
      : `This preview shows the ${catalog.name} atlas.`,
  };
  for (const [id, value] of Object.entries(texts)) if (element(id)) element(id).textContent = value;
  if (element('home-stage-stat')) element('home-stage-stat').hidden = !ages.some(Boolean);
  if (requested) {
    for (const anchor of document.querySelectorAll('header a, #open-composition, .hero a, .home-dataset a, .home-grid a, .dataset .button[href="./viewer.html"]')) {
      const url = new URL(anchor.href);
      url.searchParams.set('atlas', catalog.id ?? requested);
      anchor.href = url.href;
    }
  }
  if (element('citations')) for (const { label, url } of catalog.links ?? []) {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = `${label} ↗`;
    element('citations').append(link, ' ');
  }
  if (element('download')) {
    element('download').href = catalog.dataFile;
    element('download').hidden = false;
  }
  if (age) filter();
  if (overview) draw(overview, data.cells, initialView, true);
  const resize = new ResizeObserver(entries => {
    for (const { target } of entries) {
      if (target === plot || target === featurePlot) render();
      else draw(overview, data.cells, initialView, true);
    }
  });
  if (plot) { resize.observe(plot); resize.observe(featurePlot); }
  if (overview) resize.observe(overview);
} catch (error) {
  const target = status || element('dataset-name') || document.querySelector('main').appendChild(document.createElement('p'));
  target.textContent = 'Unable to load the atlas data. Check your connection and try again.';
  console.error(error);
}
