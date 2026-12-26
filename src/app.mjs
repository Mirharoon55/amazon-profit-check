// The page: shows the example first, then the visitor's own files. The files are read here in the browser and never sent.
import { decode, FileProblem } from './table.mjs';
import { readFile } from './files.mjs';
import { analyse } from './profit.mjs';
import { checksCsv, costSheet, reportCsv, reportHtml } from './page.mjs';

const KINDS = { settlement: 'settlement', costs: 'product costs', ads: 'ads per product', terms: 'search words', returned: 'customer returns', reimbursed: 'reimbursements' };
const EXAMPLE = ['settlement-1.txt', 'settlement-2.txt', 'product-costs.csv', 'advertised-products.csv', 'search-terms.csv', 'customer-returns.csv', 'reimbursements.csv'];

const $ = (id) => document.getElementById(id);
const own = new Map(); // file name -> what was read
let report;

// One step at a time: files chosen while the example still loads must not be mixed up with it.
let last = Promise.resolve();
const inTurn = (step) => { last = last.then(step); };

function show(files) {
  report = analyse(files);
  $('report').innerHTML = reportHtml(report);
}

function say(problem) {
  $('problem').textContent = problem;
  $('problem').hidden = !problem;
}

async function add(list) {
  const problems = [];
  for (const file of list) {
    try {
      own.set(file.name, readFile(file.name, decode(new Uint8Array(await file.arrayBuffer()))));
    } catch (error) {
      if (!(error instanceof FileProblem)) console.error(error);
      problems.push(`${file.name}: ${error instanceof FileProblem ? error.message : 'This file could not be read.'}`);
    }
  }
  $('files').replaceChildren(...[...own].map(([name, file]) => Object.assign(document.createElement('li'), { textContent: `${name} (${KINDS[file.kind]})` })));
  $('again').hidden = own.size === 0;
  if (own.size) {
    try {
      show([...own.values()]);
      $('whose').textContent = 'Your numbers';
    } catch (error) {
      if (!(error instanceof FileProblem)) console.error(error);
      problems.push(error instanceof FileProblem ? error.message : 'These files could not be compared.');
      $('report').replaceChildren();
      $('whose').textContent = 'Your numbers will appear here';
    }
  }
  say(problems.join(' '));
}

async function example() {
  own.clear();
  $('files').replaceChildren();
  $('again').hidden = true;
  say('');
  try {
    show(await Promise.all(EXAMPLE.map(async (name) => {
      const answer = await fetch(`demo/${name}`);
      if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
      return readFile(name, decode(new Uint8Array(await answer.arrayBuffer())));
    })));
    $('whose').textContent = 'Example: a made-up shop called Pine & Kettle';
  } catch (error) {
    console.error(error);
    say('The example could not be loaded. Your own files still work.');
  }
}

$('choose').addEventListener('change', (event) => {
  const files = [...event.target.files]; // taken now, because the next line empties the list
  inTurn(() => add(files));
  event.target.value = ''; // so the same file can be chosen again after a correction
});
$('again').addEventListener('click', () => inTurn(example));

const zone = $('zone');
for (const name of ['dragover', 'dragleave', 'drop']) {
  zone.addEventListener(name, (event) => {
    event.preventDefault();
    zone.classList.toggle('over', name === 'dragover');
    if (name !== 'drop') return;
    const files = [...event.dataTransfer.files];
    inTurn(() => add(files));
  });
}

document.addEventListener('click', (event) => {
  const what = event.target.closest('[data-download]')?.dataset.download;
  if (!what) return;
  const [name, content] = {
    costs: () => ['product-costs.csv', costSheet(report)],
    checks: () => ['fees-to-check.csv', checksCsv(report)],
    report: () => ['profit-per-product.csv', reportCsv(report)],
  }[what]();
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

inTurn(example);
