import { atlasState } from './atlas.js';

const el = id => document.getElementById(id);
const format = new Intl.NumberFormat('en', { maximumSignificantDigits: 4 });
const colors = ['#197f72', '#ac5e27', '#5956a4', '#b14373', '#3067a7'];
const modes = el('gene-analysis');
const contrast = el('contrast');
let resultTable;
let current;

function node(tag, label) {
  const result = document.createElement(tag);
  if (label !== undefined) result.textContent = label;
  return result;
}

function table(target, headers, rows) {
  const grid = node('table');
  const head = grid.createTHead().insertRow();
  for (const header of headers) {
    const cell = node('th');
    cell.scope = 'col';
    cell.append(header);
    head.append(cell);
  }
  const body = grid.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    row.forEach(value => tr.insertCell().append(value ?? '—'));
  }
  target.replaceChildren(grid);
}

function csv(filename, headers, rows) {
  const escape = value => {
    const str = String(value ?? '');
    const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const content = [headers, ...rows].map(row => row.map(escape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff', content], { type: 'text/csv;charset=utf-8' }));
  const a = node('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function grouped(cells, column = 2) {
  const bins = new Map();
  for (const cell of cells) {
    if (!bins.has(cell[column])) bins.set(cell[column], []);
    bins.get(cell[column]).push(cell);
  }
  return [...bins].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
}

function viewerUrl(item, stage) {
  const url = new URL('./viewer.html', location.href);
  if (item.id) url.searchParams.set('atlas', item.id);
  if (stage) url.searchParams.set('age', stage);
  return url.href;
}

function datasetLink(item) {
  const a = node('a', item.name);
  a.href = viewerUrl(item);
  return a;
}

function directory() {
  const { catalogs } = atlasState();
  const fields = ['species', 'name', 'tissue', 'status', 'platform', 'seqType', 'year', 'accession'];
  const headers = ['Species', 'Atlas', 'Tissue', 'Status', 'Platform', 'Sequencing', 'Year', 'Accession'];
  const values = fields.map(() => '');
  const inputs = fields.map((_, index) => {
    const input = node('input');
    input.type = 'search';
    input.placeholder = headers[index];
    input.setAttribute('aria-label', 'Filter ' + headers[index]);
    input.oninput = () => { values[index] = input.value.toLowerCase().trim(); render(); };
    return input;
  });
  const filters = node('div');
  filters.className = 'table-filters';
  filters.append(...inputs);
  el('dataset-table').before(filters);
  function render() {
    const query = el('dataset-search').value.toLowerCase().trim();
    const rows = catalogs.filter(item => {
      const all = fields.map(field => String(item[field] ?? '').toLowerCase());
      return all.join(' ').includes(query) && all.every((value, i) => value.includes(values[i]));
    }).map(item => {
      const source = item.links?.[0];
      const link = node('a', 'Source');
      if (source) link.href = source.url;
      const share = node('a', 'Share Link');
      share.href = viewerUrl(item);
      return [item.species, datasetLink(item), ...fields.slice(2).map(key => item[key]), source ? link : '—', share];
    });
    table(el('dataset-table'), [...headers, 'Source', 'Share'], rows);
    if (!rows.length) el('dataset-table').append(node('p', 'No matching datasets.'));
  }
  el('dataset-search').oninput = render;
  render();
}

function anatomy() {
  const { catalog } = atlasState();
  const regions = catalog.regions ?? [];
  const target = el('anatomy');
  if (!regions.length) {
    target.append(node('p', 'No brain regions have been configured for this atlas.'));
    return;
  }
  function branch(items) {
    const list = node('ul');
    for (const item of items) {
      const entry = node('li');
      if (item.children?.length) {
        const drawer = node('details');
        drawer.open = true;
        drawer.append(node('summary', item.name), branch(item.children));
        entry.append(drawer);
      } else {
        const button = node('button', item.name);
        button.onclick = () => location.assign(viewerUrl(catalog, item.stage));
        entry.append(button);
      }
      list.append(entry);
    }
    return list;
  }
  target.append(branch(regions));
}

function violinBins(values, maximum) {
  const bins = Array(24).fill(0);
  for (const value of values) bins[Math.min(23, Math.floor(value / (maximum || 1) * 24))] += 1;
  return bins.map((n, i) => (bins[i - 1] ?? 0) * .25 + n * .5 + (bins[i + 1] ?? 0) * .25);
}

function violins(target, cells, gene, field = 2) {
  const { data } = atlasState();
  const index = data.genes.indexOf(gene);
  if (index < 0 || !cells.length) { target.replaceChildren(); return; }
  const maximum = data.maxima[index];
  const svgNS = 'http://www.w3.org/2000/svg';
  const rows = grouped(cells, field).map(([name, members]) => {
    const values = members.map(cell => cell[index + 4]);
    const bins = violinBins(values, maximum);
    const peak = Math.max(...bins, 1);
    const x = i => 7 + i * 10;
    const y = n => 17 * n / peak;
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 246 40');
    svg.setAttribute('width', '246');
    svg.setAttribute('height', '40');
    svg.setAttribute('aria-hidden', 'true');
    const shape = document.createElementNS(svgNS, 'polygon');
    shape.setAttribute('points', [
      ...bins.map((n, i) => `${x(i)},${20 - y(n)}`),
      ...bins.map((n, i) => `${x(i)},${20 + y(n)}`).reverse(),
    ].join(' '));
    shape.setAttribute('fill', '#14806a');
    svg.append(shape);
    return [name || 'Unannotated', svg, format.format(values.reduce((a, b) => a + b, 0) / values.length),
      (100 * values.filter(v => v > 0).length / values.length).toFixed(1) + '%'];
  });
  table(target, ['Group', `${gene} (0–${format.format(maximum)})`, 'Mean expression', 'Expression > 0'], rows);
}

function composition() {
  const { cells, data } = atlasState();
  const groups = grouped(cells);
  const pie = el('pie');
  pie.setAttribute('aria-label', cells.length ? 'Cell cluster proportions for the current selection' : 'No matching cells');
  let start = 0;
  const slices = groups.map(([, members], index) => {
    const previous = start;
    start += 100 * members.length / cells.length;
    return `${colors[index % colors.length]} ${previous}% ${start}%`;
  });
  pie.style.background = slices.length ? `conic-gradient(${slices.join(',')})` : '#e5ece8';
  table(el('composition-table'), ['Cluster', 'Cell count', 'Proportion'], groups.map(([name, members], index) => {
    const bar = node('meter');
    bar.min = 0; bar.max = cells.length; bar.value = members.length;
    bar.setAttribute('aria-label', 'Cell count for ' + name);
    const key = node('span', name);
    key.style.borderInlineStart = '5px solid ' + colors[index % colors.length];
    key.style.paddingInlineStart = '.4em';
    const count = node('div');
    count.append(format.format(members.length), ' ', bar);
    return [key, count, (100 * members.length / cells.length).toFixed(1) + '%'];
  }));
  const query = el('feature-search').value.trim().toLowerCase();
  const gene = data.genes.find(name => name.toLowerCase() === query);
  violins(el('violins'), cells, gene);
  if (!cells.length || !gene) el('violins').append(node('p', cells.length ? 'Select a gene included in the atlas.' : 'The current selection contains no cells.'));
}

function markerRows(cells, label, genes) {
  const inside = cells.filter(cell => cell[2] === label);
  const outside = cells.filter(cell => cell[2] !== label);
  if (!inside.length || !outside.length) return [];
  const mean = (rows, col) => rows.reduce((sum, cell) => sum + cell[col], 0) / rows.length;
  return genes.map((gene, index) => {
    const tested = mean(inside, index + 4);
    const reference = mean(outside, index + 4);
    return [gene, tested, reference, tested - reference];
  }).sort((a, b) => b[3] - a[3] || a[0].localeCompare(b[0]));
}

function comparisons() {
  const { catalog, data } = atlasState();
  const supplied = (catalog.comparisons ?? []).filter(item => item.mode === modes.value);
  current = supplied.length || modes.value !== 'marker' ? supplied
    : grouped(data.cells).map(([label]) => ({ label, descriptive: true }));
  contrast.replaceChildren(...current.map(({ label }, index) => new Option(label, index)));
  geneResults();
}

function geneResults() {
  const { data } = atlasState();
  const item = current[Number(contrast.value)];
  const note = el('gene-note');
  const target = el('gene-results');
  const charts = el('deg-violins');
  charts.replaceChildren();
  resultTable = undefined;
  if (!item) {
    note.textContent = 'This comparison is unavailable for the current dataset.';
    target.replaceChildren();
  } else {
    note.textContent = item.descriptive ? 'This descriptive ranking compares mean expression inside and outside the selected cluster. It does not include significance tests.' : (item.method ?? 'Differential expression results supplied with the dataset.');
    const headers = item.descriptive ? ['Gene', 'Mean inside cluster', 'Mean outside cluster', 'Mean difference']
      : ['Gene', 'Effect size', 'Adjusted p-value'];
    const rows = item.descriptive ? markerRows(data.cells, item.label, data.genes)
      : item.rows.map(row => [row.gene, row.effect, row.adjustedP]);
    resultTable = { headers, rows };
    table(target, headers, rows.map(row => row.map(value => typeof value === 'number' ? format.format(value) : value)));
    if (!rows.length) target.append(node('p', 'No results for this comparison.'));
    const matching = data.cells.filter(cell => (!item.group || cell[2] === item.group) && (!item.stage || cell[3] === item.stage));
    for (const [gene] of rows.filter(([name]) => data.genes.includes(name)).slice(0, 3)) {
      const figure = node('div');
      charts.append(figure);
      violins(figure, matching, gene, modes.value === 'celltype' ? 3 : 2);
    }
  }
  el('gene-csv').disabled = el('gene-pdf').disabled = !resultTable?.rows.length;
}

const { data, catalog } = atlasState();
if (data) {
  if (el('dataset-table')) directory();
  if (el('anatomy')) anatomy();
  if (el('gene-options')) for (const gene of data.genes) el('gene-options').append(new Option(gene));
  if (el('feature-search')) {
    el('feature-search').value = data.genes[0];
    el('feature-search').oninput = composition;
    document.addEventListener('atlaschange', composition);
    composition();
  }
  if (modes) {
    modes.onchange = comparisons;
    contrast.onchange = geneResults;
    comparisons();
    el('gene-csv').onclick = () => csv('atlas-gene-results.csv', resultTable.headers, resultTable.rows);
    el('gene-pdf').onclick = () => window.print();
  }
  if (el('cell-download')) el('cell-download').onclick = () => {
    const { cells } = atlasState();
    csv('atlas-cells.csv', ['UMAP1', 'UMAP2', catalog.groupLabel, catalog.stageLabel, ...data.genes], cells);
  };
  if (el('contact-content')) renderContact(catalog);
}

function renderContact(catalog) {
  const contact = el('contact-content');
  contact.append(node('p', catalog.acknowledgements ?? 'See Data and Citation for data sources and references.'));
  if (catalog.contactEmail) {
    const email = node('a', catalog.contactName || catalog.contactEmail);
    email.href = 'mailto:' + catalog.contactEmail;
    contact.append(email);
  } else {
    contact.append(node('p', 'Project contact details are unavailable.'));
  }
}

const plate = document.querySelector('.svz-plate');
if (plate) {
  const descriptions = {
    svz: 'The subventricular zone lies next to the wall of the lateral ventricle. Cyan highlights its approximate position along the lateral wall.',
    ventricle: 'The lateral ventricles are cavities filled with cerebrospinal fluid. Blue highlights the left and right ventricles in this section.',
  };
  const buttons = [...document.querySelectorAll('[data-anatomy]')];
  for (const button of buttons) button.onclick = () => {
    const region = button.dataset.anatomy;
    plate.dataset.region = region;
    for (const option of buttons) option.setAttribute('aria-pressed', String(option === button));
    el('anatomy-detail').textContent = descriptions[region];
  };
}
