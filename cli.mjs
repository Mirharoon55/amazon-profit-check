#!/usr/bin/env node
// node cli.mjs <report files...> [--json]   The same check as the web page, for scripts and for Claude Code.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { decode } from './src/table.mjs';
import { readFile } from './src/files.mjs';
import { analyse } from './src/profit.mjs';

const args = process.argv.slice(2);
const paths = args.filter((arg) => arg !== '--json');
if (!paths.length) {
  console.error('Usage: node cli.mjs <settlement.txt> <product-costs.csv> [advertised-products.csv] [search-terms.csv] [customer-returns.csv reimbursements.csv] [--json]');
  process.exit(2);
}

try {
  const report = analyse(paths.map((path) => readFile(basename(path), decode(readFileSync(path)))));
  if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else print(report);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

function print(r) {
  const money = (cents) => (cents === null ? 'cost?' : (cents / 100).toFixed(2));
  const line = (...cells) => console.log(cells.map((cell, i) => (i ? String(cell).padStart(10) : String(cell).padEnd(30).slice(0, 30))).join(' '));
  line(`Product (${r.currency})`, 'Units', 'Sales', 'Fees', 'Returns', 'Ads', 'Cost', 'Left', 'Per unit');
  for (const p of r.products) line(p.name, p.units, money(p.sales), money(p.fees), money(p.returns), money(p.ads), money(p.cost), money(p.left), money(p.perUnit));
  for (const s of r.shared) line(s.label, '', '', '', '', '', '', money(s.amount));
  console.log(`\nPaid to the bank: ${money(r.paid)}\nReal profit:      ${r.profit === null ? 'needs the product costs' : money(r.profit)}`);
  for (const w of r.words.neverSold) console.log(`Never sold: "${w.term}" ${w.clicks} clicks, ${money(w.spend)}`);
  for (const w of r.words.costMoreThanSold) console.log(`Cost more than it sold: "${w.term}" ${money(w.spend)} for sales of ${money(w.sales)}`);
  const { sizeFees, keptCommission, refundFees, neverBack } = r.checks;
  for (const f of sizeFees) console.log(`Check the fulfilment fee: ${f.name}, ${money(f.usual)} to ${money(f.highest)} per unit, ${money(f.amount)} more on ${f.units} of ${f.of} units`);
  for (const [what, list] of [['No commission back', keptCommission], ['Refund fee too high', refundFees], ['Refunded, never returned', neverBack]]) {
    for (const f of list) console.log(`${what}: order ${f.order}, ${f.name}, ${f.amount === null ? 'amount not known' : money(f.amount)}`);
  }
  for (const note of r.notes) console.log(`Note: ${note}`);
}
