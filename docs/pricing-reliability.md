# Price comparison and source boundaries

The existing indexed public menu and pack snapshots expired on 10 December 2026. They are now returned as `historical`, retaining their original expiry; no observation date is invented. Historical menu references are shown separately and excluded from current budget counts. Current web-check or source-indexed observations keep their source link and any known check date. Published menu prices are never checkout totals.

The dated grocery reference averages from the Department of Consumer Affairs remain available for up to 60 days and are explicitly historical after 14 days. Local mandi observations are wholesale, not delivery prices. The app keeps the exact delivery pincode separate from public shelf prices and nearest-area observations.

Zomato's first-party [MCP manifest](https://github.com/Zomato/mcp-server-manifest) explicitly says third-party apps are not permitted at present. OAuth alone would not grant permission to embed a Zomato comparison service. Cravo therefore retains direct provider links and user-reviewed private quotes or checkout screenshots. It does not reverse-engineer protected APIs or simulate user credentials. The [Sikori published menu](https://sikorifoods.com/menu.html), checked 28 December 2026 via its public source, is a separate restaurant website reference (Punjabi thali ₹349 and Rajasthani thali ₹399); outlet-specific fees, stock, and delivery remain unknown.

[Rewalto's data contract](https://rewalto.com/developers/docs/data) explains that readings are sparse, dated and location-specific. Its [terms](https://rewalto.com/terms) restrict external redistribution without permission. Cravo retains the explicit `REWALTO_PUBLIC_USE_CONFIRMED` gate in production for live and cached results, plus existing free-only credit checks. The app never enables this flag automatically. Public storefront reads fail closed if authorization is refused; no CAPTCHA or authentication is circumvented.

Current results are not guaranteed across every pin/dish/retailer. Users may follow provider URLs or save their own reviewed observations. An empty search or failed lookup means the price is unknown, not that there is no stock.

## General search and prepared-food coverage (29 December 2026)

Grocery searches use exact catalogue aliases, normalized canonical names and IDs,
and the same dated planning data as recipe comparisons. New reference records are
tagged by ingredient ID, not hard-coded query phrases. If the exact requested
weight has no published price, the results expose separately labeled alternative
pack sizes. Unknown terms never receive invented prices. Retailer links still
allow users to check location-specific price and availability themselves.

Source constraints:
- Swiggy's [official terms](https://www.swiggy.com/terms-and-conditions?is_app=true)
  prohibit automated extraction and unauthorized acquisition. Its
  [Builders Club production access](https://mcp.swiggy.com/builders/access/)
  and [developer quickstart](https://mcp.swiggy.com/builders/docs/start/developer/)
  document the approved OAuth route for restaurant discovery, real menus and
  prices. Production access is reviewed; staging data cannot be represented as live.
- The [official Zomato MCP manifest](https://github.com/Zomato/mcp-server-manifest)
  requires an allowlisted OAuth redirect and currently disallows third-party
  app use without discussing an approved integration. Its consumer terms page
  was blocked by robots in our research, so we cannot infer authorization to scrape.
- Cravo never reverse-engineers private endpoints, emulates an authenticated
  mobile client, or bypasses access controls or rate limits. Existing sourced
  dated restaurant menu snapshots are references, not live delivery/checkout
  totals. For arbitrary dishes without a permitted source, the UI uses direct
  provider links and user-reviewed private quotes, with fees/availability unknown.
- Rewalto's public product catalogue discovery, as well as its authenticated
  price feed, now fails closed on public deployments unless explicit
  redistribution authorization has been obtained and configured
  (`REWALTO_PUBLIC_USE_CONFIRMED=1`). Public visibility alone is not permission.

Verification covers multiple unrelated canonical ingredient IDs, an unknown
query, alternate pack sizes and both complete and partial recipe cost totals.
