// Finds out which report a file is, by its columns, and turns it into plain records. Amounts are cents.
import { FileProblem, column, moneyReader, readTable } from './table.mjs';

export function readFile(name, text) {
  try {
    const table = readTable(text);
    const has = (pattern) => table.names.some((column) => pattern.test(column));
    if (has(/^amount-description$/) && has(/^transaction-type$/)) return { name, kind: 'settlement', ...settlement(table) };
    if (has(/^price-type$/) && has(/^settlement-id$/)) {
      throw new FileProblem('This is the old settlement format. In Seller Central, download the settlement as "Flat File V2".');
    }
    if (has(/^customer-search-term$/)) return { name, kind: 'terms', terms: searchTerms(table) };
    if (has(/^advertised-sku$/)) return { name, kind: 'ads', spend: adSpend(table) };
    if (has(/^reimbursement-id$/)) return { name, kind: 'reimbursed', items: orderItems(table, /^amazon-order-id$/, 'amazon-order-id') };
    if (has(/^return-date$/) && has(/^detailed-disposition$/)) return { name, kind: 'returned', items: orderItems(table, /^(amazon-)?order-id$/, 'order-id') };
    if (has(/^(seller-)?sku$/) && has(/cost/)) return { name, kind: 'costs', costs: costs(table) };
    throw new FileProblem(`This report is not known here. Its columns: ${table.headers.slice(0, 8).join(', ') || 'none'}.`);
  } catch (error) {
    if (error instanceof FileProblem) error.message = `${name}: ${error.message}`;
    throw error;
  }
}

function settlement(table) {
  const get = {
    id: column(table, /^settlement-id$/, 'settlement-id'),
    start: column(table, /^settlement-start-date$/),
    end: column(table, /^settlement-end-date$/),
    total: column(table, /^total-amount$/, 'total-amount'),
    currency: column(table, /^currency$/, 'currency'),
    transaction: column(table, /^transaction-type$/, 'transaction-type'),
    order: column(table, /^order-id$/, 'order-id'),
    type: column(table, /^amount-type$/, 'amount-type'),
    description: column(table, /^amount-description$/, 'amount-description'),
    amount: column(table, /^amount$/, 'amount'),
    sku: column(table, /^sku$/, 'sku'),
    quantity: column(table, /^quantity-purchased$/, 'quantity-purchased'),
    marketplace: column(table, /^marketplace-name$/),
    fulfillment: column(table, /^fulfillment-id$/),
    date: column(table, /^posted-date$/),
  };
  // The first row holds the total of the settlement, every other row one amount.
  const isTotal = (row) => get.total(row) !== '' && get.transaction(row) === '';
  const head = table.rows.find(isTotal);
  if (!head) throw new FileProblem('The row with the total of the settlement is missing.');
  const lines = table.rows.filter((row) => !isTotal(row));
  const money = moneyReader(lines.map(get.amount), 'amount');
  return {
    id: get.id(head),
    from: day(get.start?.(head)),
    to: day(get.end?.(head)),
    currency: get.currency(head),
    total: moneyReader([get.total(head)], 'total-amount')(get.total(head)),
    lines: lines.map((row) => ({
      transaction: get.transaction(row),
      order: get.order(row),
      type: get.type(row),
      description: get.description(row),
      amount: money(get.amount(row)),
      sku: get.sku(row),
      quantity: Number(get.quantity(row)) || 0,
      marketplace: get.marketplace?.(row) ?? '',
      fulfillment: get.fulfillment?.(row) ?? '',
      date: isoDay(get.date?.(row)),
    })),
  };
}

const day = (text = '') => /^\S{8,10}(?=[T ]|$)/.exec(text)?.[0].replace(/T.*/, '') ?? text;

// 06.12.2026 becomes 2026-12-06, so that dates can be sorted. Any other style stays as it is.
const isoDay = (text) => day(text).replace(/^(\d{2})\.(\d{2})\.(\d{4})$/, '$3-$2-$1');

function orderItems(table, orderColumn, label) {
  const order = column(table, orderColumn, label);
  const sku = column(table, /^sku$/, 'sku');
  return table.rows.map((row) => ({ order: order(row), sku: sku(row) }));
}

function searchTerms(table) {
  const term = column(table, /^customer-search-term$/, 'Customer Search Term');
  const campaign = column(table, /^campaign-name$/, 'Campaign Name');
  const clicks = column(table, /^clicks$/, 'Clicks');
  const spend = column(table, /^(spend|cost)$/, 'Spend');
  const sales = column(table, /^\d+-day-total-sales/, '7 Day Total Sales');
  const orders = column(table, /^\d+-day-total-orders/, '7 Day Total Orders (#)');
  const spendOf = moneyReader(table.rows.map(spend), 'Spend');
  const salesOf = moneyReader(table.rows.map(sales), '7 Day Total Sales');
  const count = (value) => Number(value.replace(/[.,\s]/g, '')) || 0;

  // The report has one row per day or per match type. A seller blocks a word per campaign.
  const byWord = new Map();
  for (const row of table.rows) {
    const key = JSON.stringify([term(row), campaign(row)]);
    const sum = byWord.get(key) ?? { term: term(row), campaign: campaign(row), clicks: 0, spend: 0, sales: 0, orders: 0 };
    sum.clicks += count(clicks(row));
    sum.spend += spendOf(spend(row));
    sum.sales += salesOf(sales(row));
    sum.orders += count(orders(row));
    byWord.set(key, sum);
  }
  return [...byWord.values()];
}

function adSpend(table) {
  const sku = column(table, /^advertised-sku$/, 'Advertised SKU');
  const spend = column(table, /^(spend|cost)$/, 'Spend');
  const money = moneyReader(table.rows.map(spend), 'Spend');
  return table.rows.map((row) => ({ sku: sku(row), amount: money(spend(row)) }));
}

function costs(table) {
  const sku = column(table, /^(seller-)?sku$/, 'sku');
  const name = column(table, /^(name|product|title)/);
  const cost = column(table, /cost/, 'cost per unit');
  const money = moneyReader(table.rows.map(cost), 'cost per unit');
  return table.rows.map((row) => ({ sku: sku(row), name: name?.(row) ?? '', cost: cost(row) === '' ? null : money(cost(row)) }));
}
