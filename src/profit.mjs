// From the lines of the settlement to the profit per product. Every line is counted exactly once, so the way from
// the bank payout to the profit adds up to the cent (see `bridge`).
import { FileProblem } from './table.mjs';
import { check } from './checks.mjs';

const RETURNS = /refund|chargeback|a-to-z|guarantee/i;
const ACCOUNT_FEES = /storage|subscription|removal|disposal|inbound|placement|prep|label|coupon|deal|transport|service ?fee/i;

export function kindOf(line) {
  const text = `${line.type} ${line.description}`;
  if (/reserve/i.test(text)) return 'reserve';
  if (/tax/i.test(text)) return 'tax';
  if (/advertis/i.test(text)) return 'ads';
  if (/reimburse|warehouse_(lost|damage)/i.test(text)) return 'reimbursement';
  if (RETURNS.test(line.transaction)) return 'returns';
  if (/^(item ?price|promotion)$/i.test(line.type)) return 'sales';
  if (/^item ?fees$/i.test(line.type)) return 'fees';
  if (ACCOUNT_FEES.test(`${line.transaction} ${text}`)) return 'account';
  return 'unknown';
}

export function analyse(files, { minClicks = 10 } = {}) {
  const notes = [];
  const settlements = uniqueSettlements(files, notes);
  const costs = new Map(of(files, 'costs').flatMap((f) => f.costs).map((c) => [c.sku.toLowerCase(), c]));
  const adFiles = of(files, 'ads');

  const products = new Map();
  const product = (sku) => {
    const key = sku.toLowerCase();
    if (!products.has(key)) {
      const known = costs.get(key);
      products.set(key, { sku, name: known?.name || sku, unitCost: known?.cost ?? null, units: 0, returned: new Set(), sales: 0, fees: 0, returns: 0, ads: 0 });
    }
    return products.get(key);
  };

  const totals = { reserve: 0, tax: 0, settlementAds: 0 };
  const shared = new Map(); // costs that belong to no product
  const share = (label, amount, unknown = false) => {
    const row = shared.get(label) ?? { label, amount: 0, unknown };
    row.amount += amount;
    shared.set(label, row);
  };

  for (const line of settlements.flatMap((s) => s.lines)) {
    const kind = kindOf(line);
    if (kind === 'reserve' || kind === 'tax') totals[kind] += line.amount;
    else if (kind === 'ads') totals.settlementAds += line.amount;
    else if (line.sku && kind !== 'unknown') {
      const p = product(line.sku);
      p[{ sales: 'sales', returns: 'returns' }[kind] ?? 'fees'] += line.amount;
      if (/^principal$/i.test(line.description)) {
        if (kind === 'sales' && /^item ?price$/i.test(line.type)) p.units += line.quantity;
        if (kind === 'returns') p.returned.add(line.order);
      }
    } else share(line.description || line.type || line.transaction, line.amount, kind === 'unknown');
  }

  const reportAds = -adFiles.flatMap((f) => f.spend).reduce((sum, row) => {
    product(row.sku).ads -= row.amount;
    return sum + row.amount;
  }, 0);
  if (!adFiles.length && totals.settlementAds) share('Ads', totals.settlementAds);
  const countedAds = adFiles.length ? reportAds : totals.settlementAds;
  adNotes(notes, adFiles.length > 0, reportAds, totals.settlementAds);

  const rows = [...products.values()].map((p) => {
    const before = p.sales + p.fees + p.returns + p.ads;
    const cost = p.unitCost === null && p.units > 0 ? null : -(p.unitCost ?? 0) * p.units;
    const left = cost === null ? null : before + cost;
    return { ...p, returned: p.returned.size, before, cost, left, perUnit: left !== null && p.units ? Math.round(left / p.units) : null };
  }).sort((a, b) => b.units - a.units || a.sku.localeCompare(b.sku));

  const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);
  const known = rows.filter((r) => r.left !== null);
  const missing = rows.filter((r) => r.left === null);
  const sharedRows = [...shared.values()].sort((a, b) => a.amount - b.amount);
  const profit = known.length ? sum(known, (r) => r.left) + sum(sharedRows, (s) => s.amount) : null;
  const paid = sum(settlements.flatMap((s) => s.lines), (l) => l.amount);

  const unknown = sharedRows.filter((s) => s.unknown);
  if (unknown.length) notes.push(`Not known to this check, but counted: ${unknown.map((s) => s.label).join(', ')}. Please look at these lines yourself.`);
  if (missing.length && known.length) notes.push(`No cost was given for ${missing.map((r) => r.sku).join(', ')}. The profit leaves ${missing.length === 1 ? 'it' : 'them'} out.`);

  return {
    currency: settlements[0].currency,
    periods: settlements.map(({ from, to }) => ({ from, to })),
    products: rows,
    adsPerProduct: adFiles.length > 0,
    shared: sharedRows,
    paid,
    profit,
    sales: sum(rows, (r) => r.sales),
    bridge: profit === null ? [] : [
      { label: 'What you paid for the products', amount: sum(known, (r) => r.cost) },
      { label: 'Ads in the ads report, compared with the ads Amazon took from the payout', amount: countedAds - totals.settlementAds },
      { label: 'Money Amazon holds back or paid back from last time', amount: -totals.reserve },
      { label: 'Sales tax that is only passing through', amount: -totals.tax },
      { label: 'Products without a cost', amount: -sum(missing, (r) => r.before) },
    ].filter((step) => step.amount !== 0),
    words: words(of(files, 'terms').flatMap((f) => f.terms), minClicks),
    minClicks,
    checks: check(files, settlements, (sku) => costs.get(sku.toLowerCase())?.name || sku),
    notes,
  };
}

const of = (files, kind) => files.filter((f) => f.kind === kind);

function uniqueSettlements(files, notes) {
  const byId = new Map();
  for (const file of of(files, 'settlement')) {
    if (byId.has(file.id)) { notes.push(`${file.name} is the same settlement as ${byId.get(file.id).name}. It was counted once.`); continue; }
    byId.set(file.id, file);
    const sum = file.lines.reduce((total, line) => total + line.amount, 0);
    if (sum !== file.total) {
      notes.push(`${file.name}: the lines add up to ${(sum / 100).toFixed(2)}, but Amazon's total is ${(file.total / 100).toFixed(2)}. The file may be incomplete.`);
    }
  }
  const settlements = [...byId.values()];
  if (!settlements.length) throw new FileProblem('A settlement report is needed. In Seller Central: Payments, then the settlement as "Flat File V2".');
  const currencies = [...new Set(settlements.map((s) => s.currency))];
  if (currencies.length > 1) throw new FileProblem(`These settlements are in ${currencies.join(' and ')}. Please check one currency at a time.`);
  return settlements;
}

function adNotes(notes, hasReport, reportAds, settlementAds) {
  if (!hasReport && !settlementAds) {
    notes.push('No ad costs were found. If you pay for ads by credit card, the real profit is lower: add the "Advertised product" report.');
  } else if (hasReport && settlementAds && Math.abs(reportAds - settlementAds) > Math.abs(settlementAds) * 0.05) {
    notes.push('The ads report and the settlement show different ad costs. Please check that both cover the same days.');
  }
}

function words(terms, minClicks) {
  const bySpend = (a, b) => b.spend - a.spend;
  return {
    given: terms.length > 0,
    neverSold: terms.filter((t) => t.orders === 0 && t.clicks >= minClicks).sort(bySpend),
    costMoreThanSold: terms.filter((t) => t.orders > 0 && t.spend > t.sales).sort(bySpend),
  };
}
