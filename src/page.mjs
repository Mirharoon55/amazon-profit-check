// Turns a report into HTML and CSV. Only text goes in and only text comes out, so the tests can read it.
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export function reportHtml(r) {
  const format = new Intl.NumberFormat('en-US', { style: 'currency', currency: r.currency });
  const money = (cents) => format.format((cents || 0) / 100);
  const amount = (cents) => `<td class="number${cents < 0 ? ' minus' : ''}">${money(cents)}</td>`;
  const table = (caption, heads, rows, extra = '') => `<table${extra}><caption>${caption}</caption>
<thead><tr>${heads.map((h, i) => `<th scope="col"${i ? ' class="number"' : ''}>${h}</th>`).join('')}</tr></thead>
<tbody>${rows.join('\n')}</tbody></table>`;
  const row = (name, small, ...cells) => `<tr><th scope="row">${esc(name)}${small ? `<small>${small}</small>` : ''}</th>${cells.join('')}</tr>`;

  const sold = r.products.filter((p) => p.units > 0 || p.sales || p.returns);
  const losing = sold.filter((p) => p.left < 0);
  const dates = r.periods.flatMap((p) => [p.from.slice(0, 10), p.to.slice(0, 10)]).sort();
  const parts = [`<div class="result">
  <div><b>${money(r.paid)}</b> Amazon paid you</div>
  <div>${r.profit === null ? '<b class="wait">Not known yet</b> Add what your products cost' : `<b class="${r.profit < 0 ? 'bad' : 'good'}">${money(r.profit)}</b> is your real profit`}</div>
</div>
<p class="period">${count(r.periods.length, 'settlement')}, ${esc(dates[0])} to ${esc(dates.at(-1))}</p>`];

  if (r.notes.length) parts.push(`<ul class="notes">${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`);

  if (r.profit === null) {
    parts.push(`<h2>One thing is missing</h2>
<p>Amazon does not know what you paid for your products. Download this list of your ${count(sold.length, 'product')}, fill in the cost per unit (with shipping to Amazon), and add it above.</p>
<p><button type="button" data-download="costs">Download the cost list</button></p>`);
  }

  parts.push(`<h2>What each product leaves you</h2>
<p>${losing.length ? `${losing.length === 1 ? 'One product loses' : `${losing.length} products lose`} money: ${losing.map((p) => `<strong>${esc(p.name)}</strong>`).join(', ')}. ` : ''}The best seller comes first.
${r.adsPerProduct ? 'Fees, refunds, ads and the cost of the product are taken off.'
    : 'Fees, refunds and the cost of the product are taken off. <strong>Ads are not taken off here:</strong> add the "Advertised product" report to see them per product.'}</p>
${table('Profit per product', ['Product', 'Left over', 'Per unit'], sold.map((p) => row(p.name, `${count(p.units, 'unit')} sold for ${money(p.sales)}`,
    ...(p.left === null ? ['<td class="number" colspan="2">cost missing</td>'] : [amount(p.left), p.perUnit === null ? '<td></td>' : amount(p.perUnit)]))))}
<details><summary>Where the money of each product went</summary>
<div class="wide" tabindex="0" role="region" aria-label="Details per product">${table('Details per product', ['Product', 'Sales', 'Amazon fees', 'Refunds', 'Ads', 'Product cost', 'Left over'],
    r.products.map((p) => row(p.name, esc(p.sku === p.name ? '' : p.sku), amount(p.sales), amount(p.fees), amount(p.returns), r.adsPerProduct ? amount(p.ads) : '<td class="number">not known</td>', p.cost === null ? '<td class="number">missing</td>' : amount(p.cost), p.left === null ? '<td></td>' : amount(p.left))))}</div></details>
<p class="after"><button type="button" data-download="report">Download as CSV</button></p>`);

  if (r.shared.length) {
    parts.push(`<h2>Costs that belong to no single product</h2>
${table('Costs that belong to no single product', ['Cost', 'Amount'], r.shared.map((s) => row(s.label, s.unknown ? 'not known to this check' : '', amount(s.amount))))}`);
  }

  if (r.words.given) parts.push(words(r, money, table, row));

  if (r.bridge.length) {
    parts.push(`<h2>Why the payout is not the profit</h2>
${table('From the payout to the profit', ['Step', 'Amount'], [row('Amazon paid you', '', amount(r.paid)), ...r.bridge.map((s) => row(s.label, '', amount(s.amount))), `<tr class="sum"><th scope="row">Real profit</th>${amount(r.profit)}</tr>`])}`);
  }
  return parts.join('\n\n');
}

function words(r, money, table, row) {
  const { neverSold, costMoreThanSold } = r.words;
  const wasted = neverSold.reduce((sum, t) => sum + t.spend, 0);
  const cell = (cents) => `<td class="number">${money(cents)}</td>`;
  const out = ['<h2>Search words that cost money</h2>'];
  if (!neverSold.length && !costMoreThanSold.length) out.push('<p>Every search word with enough clicks sold more than it cost.</p>');
  if (neverSold.length) {
    out.push(`<p>These ${count(neverSold.length, 'word')} cost <strong>${money(wasted)}</strong> and sold nothing. Only words with ${r.minClicks} clicks or more are listed. Consider them as negative keywords.</p>
${table('Words that never sold', ['People typed', 'Clicks', 'Cost'], neverSold.map((t) => row(t.term, esc(t.campaign), `<td class="number">${t.clicks}</td>`, cell(t.spend))))}`);
  }
  if (costMoreThanSold.length) {
    out.push(`<p class="after">These sold something, but the clicks cost more than the whole sale brought in. A lower bid may help.</p>
${table('Words that cost more than they sold', ['People typed', 'Cost', 'Sales'], costMoreThanSold.map((t) => row(t.term, esc(t.campaign), cell(t.spend), cell(t.sales))))}`);
  }
  return out.join('\n');
}

// A cell that starts with = + - @ is run as a formula by a spreadsheet, so text like that gets a quote in front.
const text = (value) => `"${String(value).replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`;
const plain = (cents) => (cents === null ? '' : ((cents || 0) / 100).toFixed(2));

export function reportCsv(r) {
  const lines = ['sku,name,units,sales,amazon fees,refunds,ads,product cost,left over,per unit'];
  for (const p of r.products) lines.push([text(p.sku), text(p.name), p.units, ...[p.sales, p.fees, p.returns, p.ads, p.cost, p.left, p.perUnit].map(plain)].join(','));
  for (const s of r.shared) lines.push(['""', text(s.label), '', '', '', '', '', '', plain(s.amount), ''].join(','));
  if (r.profit !== null) lines.push(['""', '"Real profit"', '', '', '', '', '', '', plain(r.profit), ''].join(','));
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

export function costSheet(r) {
  return `\ufeff${['sku,name,cost per unit', ...r.products.map((p) => `${text(p.sku)},${text(p.name === p.sku ? '' : p.name)},${plain(p.unitCost)}`)].join('\r\n')}\r\n`;
}
