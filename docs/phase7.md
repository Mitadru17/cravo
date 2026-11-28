# Cravo Phase 7

## Commerce

Compare opens directly to grocery search. Prepared food and Cook or order have their own views, with a link to Local Markets. The existing meal comparison still works from Today and recipe details. Grocery results require an authenticated account and the selected delivery pincode.

Earlier phases exposed Rewalto through recipe-driven comparisons and the ingredient detail panel. Lookups depended on a saved pincode and a known missing ingredient. Those requirements made genuine shelf observations hard to reach for people who already knew what they wanted. The new search calls Rewalto on submission with `include=latest` and the exact pincode. It filters known nonfood matches and misleading derivatives of bare ingredient searches, handles gram, millilitre and count packs, and shows valid shelf prices with their observed stock, date, source and available listing links. Unknown checkout charges stay visible as unknown. The server keeps up to ten source rows per request and can fall back to matching saved observations for the same pincode during an outage. [Rewalto listings API](https://rewalto.com/developers/docs/data) · [Rewalto coverage](https://rewalto.com/data/coverage)

The final regular-account Chromium replay on 25 November 2026 rendered the following observations at **560034** after relevance filtering. Most readings were older than 24 hours. One retained oats reading was within 24 hours. Stock is the state at the observation time.

| Search | Shown | Retailers |
| --- | ---: | --- |
| Paneer 200 g | 1 | Swiggy Instamart |
| Atta | 5 | Blinkit, Zepto |
| Curd | 2 | Swiggy Instamart |
| Milk | 9 | BigBasket, Swiggy Instamart |
| Tomato | 0 | |
| Rice | 2 | Blinkit |
| Eggs | 1 | Swiggy Instamart |
| Onion | 1 | Zepto |
| Potato | 0 | |
| Banana | 0 | |
| Bread | 2 | Swiggy Instamart |
| Oats | 10 | DMart, Flipkart Minutes, Zepto |
| Cooking oil, oat milk, soya chunks | 0 each | |

The exact-size paneer search returned an Amul **2 × 200 g** pack dated 29 October at **₹188**. The grocery card disclosed that it had no exact 200 g offer. The wider audit also checked Basmati rice, Chana dal and Cumin with no records, and Peanuts with one source listing. At **560095** and **560102**, milk returned zero offers. Curd at **560102** and atta at **110092** also returned zero. The app showed the empty result for each selected pincode.

The tested basket used the paneer multipack and a 5 kg Patanjali atta pack at ₹244. It showed one incomplete basket from Swiggy Instamart and one from Zepto, then a complete split subtotal of **₹432** based on older readings. The API also verifies complete single-store baskets, split baskets, pack rounding, leftover quantities and consumed value. Grocery baskets use equivalent product identities and units, and apply the last observed stock flag. Recipe and weekly-plan shortages link into search with the required grams. Charges and store availability still need confirmation at checkout. Browsing and basket calculation leave spending untouched.

Rewalto balance moved from **996 to 983 free credits**. Paid balance and holds were zero before and after testing, for **₹0 spent**. Public Rewalto use remains gated behind confirmed reuse rights.

Prepared-food search reads private menu observations and user-reviewed checkout quotes at the selected location. It handles plain search terms and requests such as “Punjabi thali under ₹400.” A restaurant menu can be saved without a catalogue recipe. In the browser, a regular account recorded and retrieved Sikori’s **₹349 Punjabi Thali** from its published Kalyan Nagar menu. The result disclosed unknown fees and asked the user to confirm availability. The existing OCR flow still requires review before saving a checkout screenshot. Live Swiggy Food, Zomato and ONDC checkout feeds require approved access for Cravo’s comparison use case. [Sikori menu](https://sikorifoods.com/menu.html) · [Sikori locations](https://sikorifoods.com/) · [Swiggy production access](https://mcp.swiggy.com/builders/access/) · [Zomato integration manifest](https://github.com/Zomato/mcp-server-manifest) · [ONDC retail specifications](https://github.com/ONDC-Official/ONDC-RET-Specifications)

## Location and maps

Onboarding and the shared toolbar support one-time browser location, with a description before requesting access and a manual path if permission is denied. Opening shopping setup with existing browser permission and no saved pincode resolves the area automatically. The API rounds coordinates to three decimals before sending them to Nominatim. It accepts a postcode only when the provider returns a six-digit Indian code and device accuracy meets the threshold. The location is editable, has source and selection date, and can be saved with the pincode alone. The previous area and pincode can be reused. Compare, embedded acquisition and Local Markets share the same account location.

A Chromium context set to a simulated Bengaluru coordinate resolved and saved **A Adugodi, Bengaluru 560095** using the actual Nominatim service. A browser denial test exercised manual entry. Localhost permission behavior was verified. Production HTTPS and physical device-location acquisition were outside this run. The six supported profile cities are Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune. [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/)

Local Markets uses Leaflet and attributed OpenStreetMap tiles. It supports 1, 2.5 and 5 km searches, a shop-type filter, keyboard-accessible list selection, selected place details and outbound directions. Overpass returned no usable result during the audited search. Cravo displayed **30 relevant mapped places** from a dated, attributed OpenStreetMap extract around the detected point. The fallback extract covers the audited Bengaluru area. Distances measure straight lines and opening hours appear only where mapped. [Leaflet](https://leafletjs.com/) · [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/)

The included official AGMARKNET export contains **12 wholesale observations** across six commodities, dated 25 November 2026. The browser displayed Binny Mill Bengaluru APMC tomatoes at **₹28/kg modal**, with a reported **₹27–29/kg** range. This is a regional wholesale reading. Open Prices is queried for applicable proof-backed retail readings. The audited tomato search yielded no retail match. Other cities and products may have limited geographic coverage. [AGMARKNET official export](https://data.gov.in/resource/current-daily-price-various-commodities-various-markets-mandi) · [Open Prices API](https://prices.openfoodfacts.org/api/docs)

## Catalogue and images

Cravo grew from **163 to 204 structured recipes** and **1,631 to 1,635 ingredient and food-form records**. The 41 additions use the existing quantity, timing, equipment, diet and instruction validation. The largest tagged cuisines are Bengali (18), Karnataka (13), Tamil Nadu (13), Kerala (13), North Indian (12), Maharashtrian (12), Punjabi (11), Gujarati (9) and Rajasthan (6). Other additions include Sikkim, Mizoram, Meghalaya, Bihar, Uttarakhand, Himachal Pradesh, Goa and Kashmir. Forty-eight legacy recipes have no cuisine tag.

The live 143-dish benchmark found **135 exact structured matches**, up from 93. No additional exact external match was returned on this run. The eight unresolved names were Shorshe ilish, Kori rotti, Gongura pachadi, Chole bhature, Undhiyu, Dal baati churma, Ker sangri and Berma chutney. External discovery remains available when the local catalogue has limited coverage. [TheMealDB](https://www.themealdb.com/api.php) · [Wikibooks reuse](https://en.wikibooks.org/wiki/Wikibooks:Copyrights)

Discover loads 12 records at a time and includes numbered previous and next navigation. The URL restores search, page, cuisine, diet, equipment and time. Recipe sources and the ingredient picker also use paginated retrieval. The browser verified the first 36 catalogue records were distinct across pages 1–3, filter changes reset paging, and back navigation and reload restore the selected state.

The reusable photo pipeline retains source and license metadata and checks proposed matches before installation. Phase 7 added **21 licensed Commons photos** and **zero generated images**. **76 of 204 recipes** and **57 of 1,635 ingredient forms** have an exact local image. The remaining 128 recipes and 1,578 ingredient forms use the existing food or category fallback. All **133** referenced local images decoded successfully and had distinct file hashes. The browser also loaded the photo assets for the tested Pantry stock and Banana kettle oats recipe. Branded pack images use provider-supplied sources with a fallback for failed loads. The 500-recipe and 95% visual coverage targets remain open. [Wikimedia Commons reuse](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia)

## Dadi

Dadi’s conversation panel, launcher and chat history interface were removed from the frontend. The backend assistant and its validated navigation and expense-review actions remain available through Today’s request field. Requests accept typed input and explicitly activated dictation. Consequential actions still take the user through the appropriate form and confirmation.

The character button only toggles speech. Muting cancels active and queued speech. Unmuting affects future guidance. Local preferences retain the mute state, voice locale, optional installed voice, appearance and captions. Dadi uses the existing 12 animation clips, including greeting, listening, thinking, speaking, pointing, approval, concern, celebration and cooking guidance. Ambient gestures pause for active guidance or when the page is hidden. Today, price lookup, scanning, inventory updates, meal planning and cooking emit short cues grounded in current app state.

Browser SpeechSynthesis uses Indian English or Hindi voices if available, with browser-selected fallback and tuned rate and pitch. The Linux Chromium test host exposed zero installed voices. A controlled speech-engine test verified voice selection, start, mute cancellation, no replay, and no microphone access from the character button. Actual voice quality, Hindi/Hinglish fluency and microphone hardware remain unverified. Reduced motion shows the available portrait. The GLB starts after an idle delay on desktop or user interaction on phones, and is paused when the app is hidden.

## Design and screenshots

Anthropic frontend-design, webapp-testing and theme-factory were installed as compatible Codex skills. UI UX Pro Max CLI 2.15.0 generated the initial master and ten screen overrides. The committed design system keeps Cravo’s warm cream, teal, sage and yellow rather than the generator’s unrelated starting category. Impeccable and the frontend-design guidance informed hierarchy and action wording. Emil’s motion guidance informed the dock, reduced motion and feedback timing. React Bits’ Stepper was evaluated and the existing accessible step indicator was preserved. The React review informed route splitting, abortable requests and browser verification. [Design master](../design-system/cravo/MASTER.md) · [React Bits Stepper](https://reactbits.dev/components/stepper)

The screenshots are from the running application. Prepared food uses a privately recorded source-backed menu and grocery search uses the actual Rewalto API.

| Screen | Screenshot |
| --- | --- |
| Grocery comparison | [Grocery offers](/home/mitadru/.codex/visualizations/2026/11/23/01a20ab9-49cc-7b62-87ff-d5ac6016b292/cravo-phase7-groceries.png) |
| Prepared food | [Prepared food](/home/mitadru/.codex/visualizations/2026/11/23/01a20ab9-49cc-7b62-87ff-d5ac6016b292/cravo-phase7-prepared.png) |
| Local markets | [Desktop map and prices](/home/mitadru/.codex/visualizations/2026/11/23/01a20ab9-49cc-7b62-87ff-d5ac6016b292/cravo-phase7-markets.png) · [Mobile map](/home/mitadru/.codex/visualizations/2026/11/23/01a20ab9-49cc-7b62-87ff-d5ac6016b292/cravo-phase7-markets-mobile.png) |
| Automatic location | [Detected area and pincode](/home/mitadru/.codex/visualizations/2026/11/23/01a20ab9-49cc-7b62-87ff-d5ac6016b292/cravo-phase7-location.png) |
| Paginated Discover | [Page 2](/home/mitadru/.codex/visualizations/2026/11/23/01a20ab9-49cc-7b62-87ff-d5ac6016b292/cravo-phase7-discover.png) |
| Pantry | [Pantry stock](/home/mitadru/.codex/visualizations/2026/11/23/01a20ab9-49cc-7b62-87ff-d5ac6016b292/cravo-phase7-pantry.png) |
| Standalone Dadi | [Dadi companion](/home/mitadru/.codex/visualizations/2026/11/23/01a20ab9-49cc-7b62-87ff-d5ac6016b292/cravo-phase7-dadi-3d.png) |
| Today | [Today workspace](/home/mitadru/.codex/visualizations/2026/11/23/01a20ab9-49cc-7b62-87ff-d5ac6016b292/cravo-phase7-today.png) |

## Verification

The Phase 6 checkpoint is `29944f9`. The existing SQLite database was backed up and migrated from `0005` to `0006`. A row-by-row check confirmed the original account, profile, budget, expense, pantry, meal plan, log, quote and assistant records remained present with the same values. The migrated database returned no foreign-key violations. Configured provider credentials stayed on the API server.

The browser journey registered a normal account, resolved its shopping location, imported four pantry foods, received a feasible recommendation, cooked through the guided steps and logged Banana kettle oats. The four pantry quantities changed from 350 g each to 250, 290, 350 and 349 g. Activity showed the meal, and the expense list remained empty. The legacy demo regression confirmed ₹0 pantry checkout, ₹17.93 consumed value and the ₹42 canteen alternative.

The signed-in mobile Lighthouse 13.6 run used the optimized Next.js build and a separate loopback FastAPI instance with an explicitly configured web origin. All four audits observed a successful authenticated `/api/me` and no failed app API requests. The first run exposed mobile 3D initialization work, a location button name mismatch and Today’s layout shift. Deferring phone 3D until interaction, getting the meal form in the first render and including the visible location in its accessible name resolved those findings.

| Screen | Performance | Accessibility | LCP | CLS | Total Blocking Time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Compare | 100 | 100 | 1.09 s | 0.001 | 34 ms |
| Pantry | 100 | 100 | 1.24 s | 0.001 | 73 ms |
| Discover | 99 | 100 | 1.97 s | 0.001 | 90 ms |
| Today | 99 | 100 | 1.31 s | 0.001 | 113 ms |

These are local mobile-emulation laboratory scores from a regular signed-in account. In addition, Chromium verified the 390 px map and navigation for horizontal overflow and checked that the desktop GLB stays inside Dadi’s button. Sequential desktop captures showed changes to the rendered pose.

The two existing free Gemma models were checked with synthetic inputs. The 26B endpoint returned HTTP 503 and the 31B endpoint produced no usable response within the bounded attempt. The regular-account food journey succeeded with the deterministic services. Groq and OpenRouter publish free access with quotas and require their own credentials. The Ollama adapter remains an option when a suitable model is installed locally. Phase 7 retained these practical fallbacks and kept datastore actions and arithmetic deterministic. [Gemma pricing](https://ai.google.dev/gemini-api/docs/pricing#gemma-4) · [Groq limits](https://console.groq.com/docs/rate-limits) · [OpenRouter free-model limits](https://openrouter.ai/collections/free-models)

**Final automated checks** passed on SQLite and PostgreSQL with 46 API tests each, and Chromium with 15 browser tests. The optimized Next.js build, TypeScript, ESLint, Ruff and Git whitespace checks passed. The screenshot and database inspection confirmed that discovery preserved pagination state, filtered irrelevant products, rendered the map and source prices, and kept Dadi’s canvas inside its button.
