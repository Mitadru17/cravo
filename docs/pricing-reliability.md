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

## Provider and time-estimate update (29 December 2026)
- [Rewalto pricing](https://rewalto.com/pricing?tab=data) advertises 1,000 free
  API credits monthly, typically one credit per ten returned records. It does
  not promise a live reading for every location/ingredient. [Its terms](https://rewalto.com/terms)
  displayed a notice that readings have been paused since 4 December 2026.
  Section 6 restricts external redistribution of account data without written
  permission. Per-user API-key collection/processing through Cravo is not
  specifically authorized; we do not collect keys or use a third party's key.
- Swiggy exposes documented, read-only `search_menu` through its official
  [OAuth flow](https://mcp.swiggy.com/builders/docs/start/authenticate/) and
  [tool contract](https://mcp.swiggy.com/builders/docs/reference/food/search_menu/).
  Users can eventually authorize individual sessions, but the developer must
  first obtain reviewed access for the exact callback. On the current Vercel
  deployment, process-local OAuth state/token storage is insufficient across
  serverless invocations. The interface now reports this prerequisite rather
  than offering a connection that would fail. No production connector has
  been enabled, and no passwords, OTPs or provider tokens are collected.
- Cooking time is a known minimum when shopping duration isn't supplied.
  It is not a complete trip estimate until the person enters an acquisition
  duration (0 means no trip). Recommendations still exclude options lacking a
  full time and cost.
- Added individually reviewed public grocery pack snapshots for spinach/palak,
  tomato, onion, cucumber, banana, garlic, ginger, carrot, coriander and eggs.
  Source page links and pack quantities are shown; the reviewed date is not a
  guarantee of location-specific stock, delivery, or the currently charged price.

## Restaurant-owned menu references (29 December 2026)

Reviewed a limited set of factual menu item names and indicative prices from
[Shastry's Cafe](https://www.shastryscafe.com/menu/north-indian/palak-paneer)
(Sahakar Nagar, Bengaluru 560097), including Palak Paneer ₹180 and selected
curries, breakfast, rice and Indo-Chinese items. Links go to the relevant
restaurant pages; no menu photography, descriptions, artwork or customer data
have been copied. The cafe's website warns its published prices may vary.
Reviewed 29 December is the observation/review date, not a guarantee of when
the restaurant last changed prices.

The [Paradise BEL Road published PDF](https://www.paradisefoodcourt.in/images/menu/bengaluru/bel/bel-Express-Menu.pdf#page=2)
has an unknown original date and references older delivery services, so its
selected factual prices are shown as historical references only, never counted
as current budget or delivery options. No invented postal code or publication
date. The official Empire RR Nagar / Rajathagiri Kengeri sites did not expose
an address-free reliably priced menu during review; their pricing is left
unknown rather than invented. There is no expanded unauthorised Zomato or
Swiggy integration. Every direct restaurant result is labeled citywide,
and stock/delivery/fees/checkout are unverified.

## Local offline mode

When `CRAVO_OFFLINE=1` starts a local server, price lookup uses bundled
snapshots and the same ingredient-cost model without fetching retailer pages,
catalogues, Open Prices, or Swiggy. Stored menu and pack snapshots remain
historical reference prices even if their original review date was recent.
Review dates are displayed when recorded; legacy unknown dates stay unknown.
These prices are not evidence of today's checkout, local availability or fees.

The bundled index contains 61 grocery pack references (54 with recorded review
dates; 49 tagged ingredient IDs) and 71 menu price rows (40 with recorded review
dates). The numbers include previously bundled references and are not coverage
of every retailer, dish, or pincode. No extra prices are synthesized for
unmatched products. Where available, regional/national cost estimates remain
planning-only, with their source and date shown separately.

## Unified restaurant price view (29 December 2026)

Added 44 factual published menu references from four RR Nagar restaurants:
[The Ullal Cafe](https://theullalcafe.food/menu), [Board 4 Bored](https://board4bored.in/menu/rr-nagar),
[The Rock's Bar & Kitchen](https://rockspub.in/) and [Salad Days](https://www.saladdays.co/458899/menu).
Examples include masala dosa ₹80, mushroom biryani ₹80, and Board 4 Bored fried
rice ₹178.50 (specifically its dine-in price including GST). Each has the
outlet locality, reviewed date and original source; none is a confirmed
delivery quote. No menu descriptions, artwork, or user/cart data are copied.

The prepared food view groups actual published/reviewed restaurant prices
rather than presenting empty provider tiles. Provider/source/date remain
available in source details. Falthu Dhaba is excluded from discovery/display,
but its source record is retained in the archive. Ownly's promotional examples
are not treated as checkout evidence; previously recorded menu reference rows
from its marketing page are retained but hidden from default comparisons.
