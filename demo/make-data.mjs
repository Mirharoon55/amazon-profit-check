// Writes the example reports of a made-up shop, in the columns of the real ones. The same numbers on every run.
import { writeFileSync } from 'node:fs';

// price, cost and FBA fee in cents; `returns` is the share of orders that come back
const products = [
  { sku: 'MUG-BAMBOO', name: 'Tea mug with bamboo lid', price: 1299, cost: 340, fba: 405, orders: 402, returns: 0.05 },
  { sku: 'TOWEL-LINEN-3', name: 'Linen tea towels, set of 3', price: 1850, cost: 510, fba: 390, orders: 161, returns: 0.03 },
  { sku: 'SPOON-OLIVE-5', name: 'Olive wood spoons, set of 5', price: 2100, cost: 560, fba: 430, orders: 138, returns: 0.02 },
  { sku: 'JAR-SPICE-6', name: 'Glass spice jars, set of 6', price: 2490, cost: 740, fba: 620, orders: 117, returns: 0.15 },
  { sku: 'BOARD-WALNUT', name: 'Walnut cutting board', price: 3490, cost: 980, fba: 690, orders: 92, returns: 0.03 },
  { sku: 'APRON-CANVAS', name: 'Canvas apron', price: 2750, cost: 890, fba: 510, orders: 34, returns: 0.09 },
];

// sku, what people typed, clicks, price per click in cents, orders
const terms = [
  ['MUG-BAMBOO', 'tea mug with lid', 612, 88, 52], ['MUG-BAMBOO', 'bamboo lid mug', 341, 71, 47],
  ['MUG-BAMBOO', 'travel mug', 268, 104, 0], ['MUG-BAMBOO', 'mug with infuser', 197, 92, 0],
  ['MUG-BAMBOO', 'coffee cup to go', 174, 97, 2], ['MUG-BAMBOO', 'tea gift', 143, 83, 9],
  ['TOWEL-LINEN-3', 'linen tea towels', 203, 58, 31], ['TOWEL-LINEN-3', 'kitchen towels bulk', 88, 66, 0],
  ['SPOON-OLIVE-5', 'olive wood spoons', 166, 54, 29], ['SPOON-OLIVE-5', 'wooden spoon', 121, 63, 8],
  ['JAR-SPICE-6', 'glass spice jars', 187, 69, 26], ['JAR-SPICE-6', 'spice rack', 94, 81, 0],
  ['BOARD-WALNUT', 'walnut cutting board', 178, 92, 19], ['BOARD-WALNUT', 'cutting board', 132, 118, 3],
  ['BOARD-WALNUT', 'plastic cutting board', 9, 95, 0],
  ['APRON-CANVAS', 'canvas apron', 96, 77, 7], ['APRON-CANVAS', 'chef uniform', 71, 86, 0], ['APRON-CANVAS', 'apron for kids', 48, 72, 0],
];

let seed = 20261226;
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const usd = (cents) => (cents / 100).toFixed(2);
const digits = (n) => Array.from({ length: n }, () => Math.floor(random() * 10)).join('');

const columns = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type',
  'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id',
  'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];

const settlements = [
  { id: '90000000001', from: '2026-11-22', to: '2026-12-06', lines: [], reserve: [41210, -58830] },
  { id: '90000000002', from: '2026-12-06', to: '2026-12-20', lines: [], reserve: [58830, -73440] },
];

// Four things for the checks to find. `extra` keeps the totals of the shop as they were: it is taken off the storage fee.
const remeasured = { sku: 'JAR-SPICE-6', from: 70, more: 125 };
const refunds = [];
let extra = 0;

for (const p of products) {
  for (let i = 0; i < p.orders; i++) {
    const half = i < p.orders * 0.44 ? 0 : 1;
    const lines = settlements[half].lines;
    const quantity = random() < 0.04 ? 2 : 1;
    const base = { 'order-id': `000-${digits(7)}-${digits(7)}`, 'order-item-code': digits(14), sku: p.sku, 'marketplace-name': 'Amazon.com', 'fulfillment-id': 'AFN' };
    const add = (transaction, type, description, amount, extra) => lines.push({ ...base, 'transaction-type': transaction, 'amount-type': type, 'amount-description': description, amount, ...extra });
    const price = p.price * quantity, tax = Math.round(price * 0.07), commission = Math.round(price * 0.15);
    add('Order', 'ItemPrice', 'Principal', price, { 'quantity-purchased': quantity });
    add('Order', 'ItemPrice', 'Tax', tax);
    add('Order', 'ItemWithheldTax', 'MarketplaceFacilitatorTax-Principal', -tax);
    add('Order', 'ItemFees', 'Commission', -commission);
    const more = p.sku === remeasured.sku && i >= remeasured.from ? remeasured.more * quantity : 0;
    extra += more;
    add('Order', 'ItemFees', 'FBAPerUnitFulfillmentFee', -p.fba * quantity - more);
    if (random() < 0.06) add('Order', 'Promotion', 'Principal', -Math.round(price * 0.1), { 'promotion-id': 'WINTER-10' });
    if (random() < p.returns) {
      add('Refund', 'ItemPrice', 'Principal', -price);
      add('Refund', 'ItemPrice', 'Tax', -tax);
      add('Refund', 'ItemWithheldTax', 'MarketplaceFacilitatorTax-Principal', tax);
      const nth = refunds.push({ order: base['order-id'], sku: p.sku, name: p.name, quantity, date: settlements[half].to });
      const fee = Math.round(commission * 0.2);
      if (nth === 24) { extra += commission - fee; continue; } // Amazon kept the commission
      const tooMuch = nth === 31 ? fee : 0;
      extra += tooMuch;
      add('Refund', 'ItemFees', 'Commission', commission);
      add('Refund', 'ItemFees', 'RefundCommission', -fee - tooMuch);
    }
  }
}

const adSpend = terms.reduce((sum, [, , clicks, cpc]) => sum + clicks * cpc, 0);
const adParts = [Math.round(adSpend * 0.46)];
adParts.push(adSpend - adParts[0]);

settlements.forEach((s, i) => {
  const add = (transaction, type, description, amount) => s.lines.push({ 'transaction-type': transaction, 'amount-type': type, 'amount-description': description, amount });
  add('ServiceFee', 'Cost of Advertising', 'TransactionTotalAmount', -adParts[i]);
  if (i === 0) add('other-transaction', 'other-transaction', 'Subscription Fee', -3999);
  if (i === 1) add('other-transaction', 'other-transaction', 'Storage Fee', -18764 + extra);
  add('other-transaction', 'other-transaction', 'Previous Reserve Amount Balance', s.reserve[0]);
  add('other-transaction', 'other-transaction', 'Current Reserve Amount', s.reserve[1]);

  const total = s.lines.reduce((sum, line) => sum + line.amount, 0);
  const head = { 'settlement-id': s.id, 'settlement-start-date': `${s.from} 08:00:00 UTC`, 'settlement-end-date': `${s.to} 08:00:00 UTC`,
    'deposit-date': `${s.to} 08:00:00 UTC`, 'total-amount': usd(total), currency: 'USD' };
  const row = (record) => columns.map((c) => record[c] ?? '').join('\t');
  const body = s.lines.map((line) => row({ 'settlement-id': s.id, ...line, amount: usd(line.amount), 'posted-date': s.to }));
  write(`settlement-${i + 1}.txt`, [columns.join('\t'), row(head), ...body]);
});

write('product-costs.csv', ['sku,name,cost per unit', ...products.map((p) => `${p.sku},"${p.name}",${usd(p.cost)}`)]);
write('advertised-products.csv', ['Campaign Name,Advertised SKU,Impressions,Clicks,Spend', ...products.map((p) => {
  const own = terms.filter(([sku]) => sku === p.sku);
  const clicks = own.reduce((sum, t) => sum + t[2], 0);
  return `${p.name},${p.sku},${clicks * 210},${clicks},${usd(own.reduce((sum, t) => sum + t[2] * t[3], 0))}`;
}).map((line) => line.replace(/^([^"]*), (set of \d),/, '"$1, $2",'))]);
write('search-terms.csv', ['Campaign Name,Customer Search Term,Impressions,Clicks,Spend,7 Day Total Sales,7 Day Total Orders (#)',
  ...terms.map(([sku, term, clicks, cpc, orders]) => {
    const p = products.find((product) => product.sku === sku);
    return `"${p.name}",${term},${clicks * 210},${clicks},${usd(clicks * cpc)},${usd(orders * p.price)},${orders}`;
  })]);

// All refunded products came back, except three. Amazon paid for one of these.
const lost = [4, 15, 29], paidFor = 15;
write('customer-returns.csv', ['return-date,order-id,sku,asin,fnsku,product-name,quantity,fulfillment-center-id,detailed-disposition,reason,status,license-plate-number,customer-comments',
  ...refunds.filter((_, i) => !lost.includes(i + 1)).map((r) => `${r.date}T10:00:00+00:00,${r.order},${r.sku},,,"${r.name}",${r.quantity},XXX1,SELLABLE,UNWANTED_ITEM,Unit returned to inventory,,`)]);
const paid = refunds[paidFor - 1];
write('reimbursements.csv', ['approval-date,reimbursement-id,case-id,amazon-order-id,reason,sku,fnsku,asin,product-name,condition,currency-unit,amount-per-unit,amount-total,quantity-reimbursed-cash,quantity-reimbursed-inventory,quantity-reimbursed-total,original-reimbursement-id,original-reimbursement-type',
  `2026-12-19T10:00:00+00:00,80000000001,,${paid.order},CustomerReturn,${paid.sku},,,"${paid.name}",Sellable,USD,5.10,${usd(510 * paid.quantity)},${paid.quantity},0,${paid.quantity},,`]);

function write(name, lines) {
  writeFileSync(new URL(name, import.meta.url), `${lines.join('\n')}\n`);
}
