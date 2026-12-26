// Places where Amazon may have charged too much or forgotten a refund. Nothing here is proof: every finding is
// something the seller should look at, with the order numbers that support will ask for.

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const keyOf = (order, sku) => JSON.stringify([order, sku.toLowerCase()]);
const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);

export function check(files, settlements, nameOf) {
  const of = (kind) => files.filter((f) => f.kind === kind);
  const lines = settlements.flatMap((s) => s.lines).filter((l) => l.sku && l.order);
  const orders = perOrder(lines.filter((l) => same(l.transaction, 'Order')));
  const refunds = perOrder(lines.filter((l) => same(l.transaction, 'Refund'))).filter((r) => r.price < 0);
  const usd = settlements[0].currency === 'USD';
  const named = (item) => ({ ...item, name: nameOf(item.sku) });

  const averages = new Map(); // sku -> what one unit and its commission were on average
  for (const o of orders) {
    const a = averages.get(o.sku.toLowerCase()) ?? { price: 0, units: 0, commission: 0 };
    a.price += o.price; a.units += o.units; a.commission += o.commission;
    averages.set(o.sku.toLowerCase(), a);
  }
  const average = (sku) => averages.get(sku.toLowerCase());

  const given = of('returned').length > 0 && of('reimbursed').length > 0;
  const settled = new Set([...of('returned'), ...of('reimbursed')].flatMap((f) => f.items).map((i) => keyOf(i.order, i.sku)));
  // A small refund is a goodwill payment: the customer keeps the product, so no return is expected.
  const whole = (r) => { const a = average(r.sku); return !a?.units || -r.price >= a.price / a.units / 2; };

  return {
    sizeFees: sizeFees(orders).map(named),
    // Amazon gives the commission back when a customer gets a refund.
    keptCommission: refunds.filter((r) => r.commission <= 0).map((r) => {
      const a = average(r.sku);
      return named({ sku: r.sku, order: r.order, date: r.date, amount: a?.price ? Math.round((r.price * a.commission) / a.price) : null });
    }),
    // For amazon.com, Amazon may keep 20% of that commission, never more. One cent is left for rounding.
    refundFees: !usd ? [] : refunds.filter((r) => r.commission > 0 && -r.refundFee > r.commission * 0.2 + 1).map((r) =>
      named({ sku: r.sku, order: r.order, date: r.date, charged: -r.refundFee, amount: -r.refundFee - Math.round(r.commission * 0.2) })),
    returnsGiven: given,
    neverBack: !given ? [] : refunds.filter((r) => r.byAmazon && whole(r) && !settled.has(keyOf(r.order, r.sku)))
      .map((r) => named({ sku: r.sku, order: r.order, date: r.date, amount: -r.price })).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

function perOrder(lines) {
  const items = new Map();
  for (const l of lines) {
    const key = JSON.stringify([l.order, l.sku.toLowerCase(), l.marketplace]);
    if (!items.has(key)) {
      items.set(key, { sku: l.sku, order: l.order, marketplace: l.marketplace, date: l.date, byAmazon: !/^mfn$/i.test(l.fulfillment), units: 0, price: 0, commission: 0, refundFee: 0, sizeFee: 0 });
    }
    const item = items.get(key);
    if (same(l.type, 'ItemPrice') && same(l.description, 'Principal')) { item.price += l.amount; item.units += l.quantity; }
    if (!same(l.type, 'ItemFees')) continue;
    if (same(l.description, 'Commission')) item.commission += l.amount;
    if (same(l.description, 'RefundCommission')) item.refundFee += l.amount;
    if (same(l.description, 'FBAPerUnitFulfillmentFee')) item.sizeFee += l.amount;
  }
  return [...items.values()];
}

// The fulfilment fee depends on size and weight, so one product should have one fee. The fee to compare with is the
// lowest one that at least a tenth of the units had: a single odd order must not make all others look wrong.
function sizeFees(orders) {
  const products = new Map();
  for (const o of orders) {
    if (!o.units || o.sizeFee >= 0) continue;
    const key = JSON.stringify([o.sku.toLowerCase(), o.marketplace]);
    const p = products.get(key) ?? { sku: o.sku, marketplace: o.marketplace, orders: [] };
    p.orders.push({ order: o.order, date: o.date, units: o.units, fee: Math.round(-o.sizeFee / o.units) });
    products.set(key, p);
  }
  return [...products.values()].map((p) => {
    const units = new Map();
    for (const o of p.orders) units.set(o.fee, (units.get(o.fee) ?? 0) + o.units);
    const all = sum([...units.values()], (n) => n);
    const usual = Math.min(...[...units].filter(([, n]) => n >= all / 10).map(([fee]) => fee));
    const higher = p.orders.filter((o) => o.fee > usual + 1);
    return { sku: p.sku, marketplace: p.marketplace, usual, highest: Math.max(...higher.map((o) => o.fee)), units: sum(higher, (o) => o.units), of: all,
      amount: sum(higher, (o) => (o.fee - usual) * o.units), orders: higher };
  }).filter((p) => p.orders.length).sort((a, b) => b.amount - a.amount);
}
