# amazon-profit-check

Amazon tells a seller what it paid out. This shows what was earned: the real profit of every product after fees, refunds, ads and the cost of the product, the search words that only cost money, and the Amazon fees and refunds that deserve a second look.

**[Open the page](https://mirharoon55.github.io/amazon-profit-check/)**: it starts with an example shop, and you can drop in your own reports. They are read in your browser and are not uploaded.

| The example shop, four weeks | |
|---|---|
| Amazon paid out | $7,243.45 |
| Real profit | $2,345.65 |
| The best seller, a mug: 416 units, $5,366.14 sales | loses $0.70 on every unit |
| 6 search words that never sold anything | cost $689.80 |
| The spice jars: 48 of 123 units had a higher fulfilment fee | $60.00 more |

The shop and all its numbers are made up (`demo/make-data.mjs` writes them).

## Which files

| File | Where it comes from | Needed |
|---|---|---|
| Settlement report, "Flat File V2" | Seller Central, Payments | yes, one or more |
| What each product costs you | the page writes the list, you fill in one number per product | for the profit |
| "Advertised product" report | Amazon Ads, Reports | for ads per product |
| "Search term" report | Amazon Ads, Reports | for the search words |
| "FBA customer returns" and "Reimbursements", as CSV | Seller Central, Reports, Fulfillment | for refunds that never came back |

## How it counts

- Every line of the settlement is counted, in whole cents. A test checks that the way from the payout to the profit adds up.
- Ads are counted once, also when they are in the ads report and in the settlement. Ads that were paid by credit card are included when you add the ads report.
- Money that Amazon holds back is not a cost, and sales tax that passes through is not income.
- Storage and subscription fees belong to no product, so they are listed on their own.
- A line type it does not know is counted and named, never dropped.
- A returned unit still costs you the product. If you can sell it again, your profit is a little higher than shown.

## Fees and refunds to look at

| It lists | When |
|---|---|
| One product with different fulfilment fees | some units had a higher `FBAPerUnitFulfillmentFee` than the usual one. Amazon may have measured the product wrong |
| Refunds without the commission back | the customer got the money, but the settlement has no `Commission` for that refund |
| Refund fee too high | `RefundCommission` is more than 20% of the commission ([Amazon's fee schedule](https://sellercentral.amazon.com/gp/help/external/200336920)). Only for settlements in USD |
| Refunded, never returned | the order is in neither the returns nor the reimbursements report. Small goodwill refunds and orders you ship yourself are left out |

These are places to check, not proof that Amazon owes you money. A fee can change for a normal reason, such as the holiday season. The time to claim is short and differs per case, so look up the current limit in Seller Central. The button on the page downloads all order numbers for your message to support.

It does not check the commission rate itself, because that rate can change with the price of the product.

## Run it yourself

You need Node.js 22 or newer. There is nothing to install.

```bash
npm start        # the page, on http://localhost:8120
npm run check    # the example as a table in the terminal
npm test
node cli.mjs settlement.txt product-costs.csv advertised-products.csv --json
```

The last line gives the result as JSON. An assistant such as Claude Code can run it and answer questions like "Which product should I stop advertising?" from exact numbers.

## As a workbook

The same calculation for Excel and Google Sheets, with formulas you can follow: [Amazon Profit per Product](https://aiconcepts2.gumroad.com/l/amazon-profit-per-product) ($15). The page and this code stay free.

## What it does not do

- It has been tried with made-up files that follow Amazon's format, not yet with the files of a real seller. If your file is refused or a number looks wrong, please open an issue with the column names, without your data.
- It works with one currency at a time.
- It does not know your taxes, your own work or costs outside Amazon. It is no replacement for an accountant.
- Refunds often arrive weeks after the sale. Use a few settlements in a row for a fair picture.

MIT licence. Written with Claude Code.
