import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode, moneyReader, readTable } from '../src/table.mjs';
import { readFile } from '../src/files.mjs';
import { analyse } from '../src/profit.mjs';
import { checksCsv, costSheet, reportCsv, reportHtml } from '../src/page.mjs';

const demo = (name) => readFile(name, decode(readFileSync(new URL(`../demo/${name}`, import.meta.url))));
const settlements = () => [demo('settlement-1.txt'), demo('settlement-2.txt')];
const everything = () => [...settlements(), demo('product-costs.csv'), demo('advertised-products.csv'), demo('search-terms.csv'), demo('customer-returns.csv'), demo('reimbursements.csv')];
const sum = (list) => list.reduce((total, n) => total + n, 0);
const addsUp = (r) => assert.equal(r.paid + sum(r.bridge.map((s) => s.amount)), r.profit);

// lines: [transaction, type, description, amount, sku, quantity]
function settlement(lines, { id = '1', currency = 'USD', total } = {}) {
  const heads = 'settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tsku\tquantity-purchased';
  const all = total ?? sum(lines.map((l) => Math.round(l[3] * 100))) / 100;
  return readFile(`${id}.txt`, [heads, `${id}\t2026-12-01\t2026-12-14\t2026-12-14\t${all}\t${currency}`,
    ...lines.map(([t, type, d, amount, sku = '', q = ''], i) => `${id}\t\t\t\t\t\t${t}\torder-${i}\t${type}\t${d}\t${amount}\t${sku}\t${q}`)].join('\n'));
}
const costs = (text) => readFile('costs.csv', `sku,name,cost per unit\n${text}`);
const sale = (sku, amount, quantity = 1) => ['Order', 'ItemPrice', 'Principal', amount, sku, quantity];

test('the example shop: the best seller loses money', () => {
  const r = analyse(everything());
  assert.equal(r.paid, 724345);
  assert.equal(r.profit, 234565);
  assert.deepEqual([r.products[0].sku, r.products[0].units, r.products[0].left], ['MUG-BAMBOO', 416, -28953]);
  assert.deepEqual(r.words.neverSold.map((t) => t.term).slice(0, 2), ['travel mug', 'mug with infuser']);
  assert.ok(!r.words.neverSold.some((t) => t.term === 'plastic cutting board'), 'nine clicks are too few to judge a word');
  assert.deepEqual(r.notes, []);
  addsUp(r);
});

test('the way from payout to profit adds up with any set of files', () => {
  for (const files of [settlements().slice(0, 1), settlements()]) {
    addsUp(analyse([...files, demo('product-costs.csv')]));
    addsUp(analyse([...files, demo('product-costs.csv'), demo('advertised-products.csv')]));
    addsUp(analyse([...files, costs('MUG-BAMBOO,Mug,3.40\nJAR-SPICE-6,Jars,7.40'), demo('advertised-products.csv')]));
  }
});

test('ads are counted once, from the ads report or from the settlement', () => {
  const [withReport, without] = [analyse(everything()), analyse([...settlements(), demo('product-costs.csv')])];
  assert.equal(withReport.profit, without.profit);
  assert.ok(without.shared.some((s) => s.label === 'Ads'));
  assert.ok(!withReport.shared.some((s) => s.label === 'Ads'));
  assert.match(reportHtml(without), /Ads are not taken off here/);
  assert.doesNotMatch(reportHtml(withReport), /Ads are not taken off here/);
});

test('ads paid by credit card lower the profit although they are not in the payout', () => {
  const ads = readFile('ads.csv', 'Campaign Name,Advertised SKU,Clicks,Spend\nA,MUG,10,4.00');
  const r = analyse([settlement([sale('MUG', 20)]), costs('MUG,Mug,5'), ads]);
  assert.deepEqual([r.paid, r.profit], [2000, 1100]);
  addsUp(r);
});

test('reserve and sales tax are not profit, refunds and account fees are losses', () => {
  const r = analyse([settlement([
    sale('MUG', 20, 2), ['Order', 'ItemPrice', 'Tax', 1.4, 'MUG'], ['Order', 'ItemFees', 'Commission', -3, 'MUG'],
    ['Refund', 'ItemPrice', 'Principal', -10, 'MUG'], ['Refund', 'ItemFees', 'RefundCommission', -0.3, 'MUG'],
    ['other-transaction', 'other-transaction', 'Current Reserve Amount', -5], ['other-transaction', 'other-transaction', 'Storage Fee', -2],
  ]), costs('MUG,Mug,1.50')]);
  assert.equal(r.products[0].left, 2000 - 300 - 1000 - 30 - 300);
  assert.equal(r.products[0].returned, 1);
  assert.equal(r.profit, 370 - 200);
  addsUp(r);
});

test('a line nobody knows is counted and named', () => {
  const r = analyse([settlement([sale('MUG', 20), ['Other', 'Mystery', 'Brand new charge', -7]]), costs('MUG,Mug,5')]);
  assert.equal(r.profit, 800);
  assert.match(r.notes.join(' '), /Brand new charge/);
});

test('without costs there is no profit, only the question for the costs', () => {
  const r = analyse(settlements());
  assert.equal(r.profit, null);
  assert.match(reportHtml(r), /Not known yet/);
  assert.match(costSheet(r), /"MUG-BAMBOO","",\r\n/);
});

test('a product without a cost is left out and named', () => {
  const r = analyse([settlement([sale('MUG', 20), sale('POT', 30)]), costs('MUG,Mug,5')]);
  assert.equal(r.profit, 1500);
  assert.match(r.notes.join(' '), /POT/);
  addsUp(r);
});

test('the filled-in cost list can be read back, also from a German Excel', () => {
  const filled = costSheet(analyse(settlements())).replace('"MUG-BAMBOO","",', '"MUG-BAMBOO","Mug",3.40');
  assert.equal(readFile('c.csv', filled).costs.find((c) => c.sku === 'MUG-BAMBOO').cost, 340);
  assert.equal(readFile('c.csv', 'sku;name;cost per unit\nMUG;Becher;3,40').costs[0].cost, 340);
});

test('a cost left empty is missing, not zero', () => {
  const r = analyse([settlement([sale('MUG', 20), sale('POT', 30)]), costs('MUG,Mug,5\nPOT,Pot,')]);
  assert.equal(r.products.find((p) => p.sku === 'POT').left, null);
});

test('the same settlement twice is counted once', () => {
  const r = analyse([demo('settlement-1.txt'), demo('settlement-1.txt'), demo('product-costs.csv')]);
  assert.equal(r.paid, analyse([demo('settlement-1.txt')]).paid);
  assert.match(r.notes.join(' '), /counted once/);
});

test('an incomplete file and mixed currencies are noticed', () => {
  assert.match(analyse([settlement([sale('MUG', 20)], { total: 25 })]).notes.join(' '), /may be incomplete/);
  assert.throws(() => analyse([settlement([sale('MUG', 20)]), settlement([sale('MUG', 20)], { id: '2', currency: 'EUR' })]), /USD and EUR/);
});

test('amounts in both number styles', () => {
  const read = (...values) => values.map(moneyReader(values, 'Spend'));
  assert.deepEqual(read('1,234.56', '-3', '$0.99'), [123456, -300, 99]);
  assert.deepEqual(read('1.234,56', '-3', '0,99 €'), [123456, -300, 99]);
  assert.throws(() => read('1.5', '1,5'), /mixes/);
  assert.throws(() => read('n/a'), /not an amount/);
});

test('files that cannot be used say what to do', () => {
  assert.throws(() => decode(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])), /Save as/);
  assert.throws(() => readFile('x.csv', 'a,b\n1,2'), /not known here/);
  assert.throws(() => analyse([demo('product-costs.csv')]), /settlement report is needed/);
  assert.deepEqual(readTable('a,b\n"x, ""y""",2').rows[0].slice(0, 2), ['x, "y"', '2']);
});

test('text from a file can neither add HTML to the page nor a formula to the spreadsheet', () => {
  const terms = readFile('t.csv', 'Campaign Name,Customer Search Term,Clicks,Spend,7 Day Total Sales,7 Day Total Orders (#)\n<img src=x>,<script>x</script>,50,9.00,0,0');
  const r = analyse([settlement([sale('=1+1', 20)]), costs('=1+1,<b>Mug</b>,5'), terms]);
  assert.doesNotMatch(reportHtml(r), /<script|<img|<b>Mug/);
  assert.match(reportCsv(r), /"'=1\+1"/);
});

test('the example files are the ones the script writes', () => {
  assert.equal(sum(demo('advertised-products.csv').spend.map((s) => s.amount)), sum(demo('search-terms.csv').terms.map((t) => t.spend)));
});

// rows: [transaction, order, type, description, amount, quantity, sku, shipped by, marketplace]
function shop(rows, { currency = 'USD', date = '2026-12-01' } = {}) {
  const heads = 'settlement-id\tsettlement-start-date\tsettlement-end-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tmarketplace-name\tamount-type\tamount-description\tamount\tfulfillment-id\tposted-date\tsku\tquantity-purchased';
  const total = sum(rows.map((r) => Math.round(r[4] * 100))) / 100;
  return readFile('s.txt', [heads, `1\t2026-12-01\t2026-12-14\t${total}\t${currency}`,
    ...rows.map(([t, order, type, d, amount, q = '', sku = 'MUG', by = 'AFN', place = 'Amazon.com']) => `1\t\t\t\t\t${t}\t${order}\t${place}\t${type}\t${d}\t${amount}\t${by}\t${date}\t${sku}\t${q}`)].join('\n'));
}
const sold = (order, fee, quantity = 1, ...more) => [['Order', order, 'ItemPrice', 'Principal', 20 * quantity, quantity, ...more],
  ['Order', order, 'ItemFees', 'Commission', -3 * quantity, '', ...more], ['Order', order, 'ItemFees', 'FBAPerUnitFulfillmentFee', -fee * quantity, '', ...more]];
const refund = (order, { price = 20, commission = 3, fee = 0.6 } = {}, ...more) => [['Refund', order, 'ItemPrice', 'Principal', -price, '', ...more],
  ...(commission ? [['Refund', order, 'ItemFees', 'Commission', commission, '', ...more], ['Refund', order, 'ItemFees', 'RefundCommission', -fee, '', ...more]] : [])];
const returned = (...orders) => readFile('returns.csv', ['return-date,order-id,sku,quantity,detailed-disposition', ...orders.map((o) => `2026-12-05,${o},mug,1,SELLABLE`)].join('\n'));
const reimbursed = (...orders) => readFile('reimbursements.csv', ['approval-date,reimbursement-id,amazon-order-id,reason,sku', ...orders.map((o) => `2026-12-05,9,${o},CustomerReturn,MUG`)].join('\n'));
const checked = (rows, ...files) => analyse([shop(rows), ...files]).checks;

test('the example shop: what was planted is found, and nothing else', () => {
  const { sizeFees, keptCommission, refundFees, neverBack } = analyse(everything()).checks;
  assert.deepEqual(sizeFees.map((f) => [f.sku, f.usual, f.highest]), [['JAR-SPICE-6', 620, 745]]);
  assert.equal(sizeFees[0].amount, sizeFees[0].units * 125);
  assert.deepEqual([keptCommission.length, refundFees.length, neverBack.length], [1, 1, 2]);
});

test('a higher fulfilment fee is found per unit, not per order', () => {
  const normal = Array.from({ length: 8 }, (_, i) => sold(`n${i}`, 4)).flat();
  assert.deepEqual(checked([...normal, ...sold('two', 4, 2)]).sizeFees, []);
  const [found] = checked([...normal, ...sold('two', 5.5, 2)]).sizeFees;
  assert.deepEqual([found.usual, found.highest, found.units, found.of, found.amount], [400, 550, 2, 10, 300]);
  assert.deepEqual(found.orders.map((o) => o.order), ['two']);
});

test('one odd low fee does not make all others look wrong, and countries are not compared', () => {
  const normal = Array.from({ length: 20 }, (_, i) => sold(`n${i}`, 4)).flat();
  assert.deepEqual(checked([...normal, ...sold('odd', 1)]).sizeFees, []);
  assert.deepEqual(checked([...normal, ...Array.from({ length: 20 }, (_, i) => sold(`c${i}`, 6, 1, 'MUG', 'AFN', 'Amazon.ca')).flat()]).sizeFees, []);
});

test('a refund without the commission back is found, with what is missing', () => {
  assert.deepEqual(checked([...sold('a', 4), ...refund('a')]).keptCommission, []);
  const [found] = checked([...sold('a', 4), ...refund('a', { commission: 0 })]).keptCommission;
  assert.deepEqual([found.order, found.amount, found.date], ['a', 300, '2026-12-01']);
  assert.equal(checked(refund('older', { commission: 0 })).keptCommission[0].amount, null, 'the sale is not in the files');
});

test('a refund fee above 20% of the commission is found, only in USD', () => {
  const rows = [...sold('a', 4), ...refund('a', { fee: 0.61 }), ...sold('b', 4), ...refund('b', { fee: 1.5 })];
  assert.deepEqual(checked(rows).refundFees.map((f) => [f.order, f.amount]), [['b', 90]]);
  assert.deepEqual(analyse([shop(rows, { currency: 'EUR' })]).checks.refundFees, []);
});

test('refunded and never returned needs both reports', () => {
  const rows = ['back', 'paid', 'gone', 'goodwill', 'own'].flatMap((o) => sold(o, 4));
  rows.push(...refund('back'), ...refund('paid'), ...refund('gone'), ...refund('goodwill', { price: 5, commission: 0.75, fee: 0.15 }), ...refund('own', {}, 'MUG', 'MFN'));
  assert.deepEqual(checked(rows, returned('back'), reimbursed('paid')).neverBack.map((f) => [f.order, f.amount]), [['gone', 2000]]);
  for (const files of [[], [returned('back')], [reimbursed('paid')]]) {
    const r = analyse([shop(rows), ...files]);
    assert.deepEqual(r.checks.neverBack, []);
    assert.match(reportHtml(r), /add both the/);
  }
});

test('the oldest refund comes first, also with German dates', () => {
  const file = (date, order) => { const f = shop([...sold(order, 4), ...refund(order)], { date }); return { ...f, id: order }; };
  const r = analyse([file('02.12.2026', 'late'), file('30.11.2026', 'early'), returned('x'), reimbursed('y')]);
  assert.deepEqual(r.checks.neverBack.map((f) => f.order), ['early', 'late']);
});

test('the list for support has every order, and no text from a file runs as a formula or HTML', () => {
  const r = analyse(everything());
  const { sizeFees, keptCommission, refundFees, neverBack } = r.checks;
  assert.equal(checksCsv(r).trim().split('\r\n').length, 1 + sizeFees[0].orders.length + keptCommission.length + refundFees.length + neverBack.length);
  const bad = analyse([shop([...sold('<img src=x>', 4), ...refund('<img src=x>', { commission: 0 }), ...sold('=1+1', 4), ...refund('=1+1', { commission: 0 })])]);
  assert.doesNotMatch(reportHtml(bad), /<img/);
  assert.match(checksCsv(bad), /"'=1\+1"/);
});

test('without findings the page says so', () => {
  assert.match(reportHtml(analyse([shop(sold('a', 4))])), /Nothing stands out in the fees and refunds of the settlement/);
});
