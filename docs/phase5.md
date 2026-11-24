# Cravo Phase 5

Phase 4 is checkpointed at **84e0a6e**. The Phase 5 migration is **0004**. It preserves existing single-quantity pantry rows and adds separate product, purchase, batch, movement and preference records.

## Connected workflow

1. Open **Pantry → Add groceries**. Choose order screenshots, a printed receipt, grocery photos, a barcode or food search.
2. Review the detected or selected items. Correct names, matches, quantities, units, dates and prices. Leave household products and unconfirmed purchases excluded.
3. Confirm pantry stock, an eligible grocery expense, both, or link a previous grocery expense. Verify the preview before confirming.
4. Ask Dadi what you can cook for free, or open **Today** with the pantry request. The recommendation checks usable grams, equipment, exclusions, time and the daily allowance.
5. Open a recipe to compare ways to get it or cook. Confirm consumption to deduct usable stock in expiry order. Use **Pantry → Inventory history** to restore a meal’s deduction. Meal history and confirmed spending remain intact.
6. In **Plan**, preview a range of dates, confirm the draft, and adjust servings, move, replace or lock a meal. The shopping list totals remaining grams across meals.

## Food Graph

The local database contains **1,595 ingredient and food-form records** and **66 structured recipes**. The 1,554 supplemental records come from the USDA SR Legacy release. They are distinct source food forms, including preparations and variants. Their combinations, nutrition and prices carry separate confidence. The seed script deliberately adds neither regional prices nor verified allergen claims for supplemental USDA rows. Reproduce the dataset with the checked-in importer and the USDA SR Legacy CSV archive. [USDA FoodData Central downloads](https://fdc.nal.usda.gov/download-datasets/) · [USDA data documentation](https://fdc.nal.usda.gov/data-documentation/)

Ingredient keys, variant links, brand-level product records, GTIN-linked pack variants, regional retail observations, recipe ingredients and owned stock use separate relational records. Food search includes Hindi, Bengali and Hinglish aliases for selected common staples. Barcode results and explicitly requested Open Food Facts searches grow the product cache on demand. Discover combines the same searchable product, ingredient and recipe surfaces with TheMealDB and Wikibooks. The smaller internal recipe count reflects reviewed recipes with actual quantities and methods.

TheMealDB is used for on-demand discovery within its developer access. Its production and full-database access have separate terms. Wikibooks results keep their source attribution and links. Copying Wikibooks text into a bundled dataset requires applicable attribution and share-alike terms. Neither source is bundled into the structured recommendation catalogue. [TheMealDB API](https://www.themealdb.com/api.php) · [Wikibooks reuse terms](https://en.wikibooks.org/wiki/Wikibooks:Copyrights)

The app includes **32 ingredient photos** and **23 curated recipe photos** plus source-supplied images for external recipes and products. Original ingredient illustrations were checked against the stored food form. Category-specific stock silhouettes remain available for entries without verified imagery. Open Food Facts records link to the source label and its attribution. [Open Food Facts API and reuse rules](https://openfoodfacts.github.io/openfoodfacts-server/api/)

## Smart Pantry

- **Order screenshot and printed receipt** use same-origin Tesseract.js with lazy English and optional Hindi data. A user can upload several files, take pictures, drag them in or paste text. The browser normalizes image dimensions and contrast. Only extracted text and SHA-256 fingerprints reach the authenticated API. The app does not persist receipt images or extracted full text.
- **Grocery photos** can use a local TensorFlow.js produce detector. Its first run downloads public model weights. The image remains on the device in this mode. Common produce labels are suggestions and quantities remain blank. Confirmed quantities enter the same review as other methods. Optional Gemini Developer API photo recognition uses the free-only Gemma family and requires a separate checkbox. The server strips image metadata, bounds dimensions and size, and validates returned labels. [TensorFlow COCO-SSD](https://github.com/tensorflow/tfjs-models/blob/master/coco-ssd/README.md) · [Gemma pricing](https://ai.google.dev/gemini-api/docs/pricing#gemma-4)
- **Barcode** accepts typed UPC/EAN/GTIN digits and supports an explicit browser camera action using ZXing. It validates the check digit and looks up the exact pack. An unknown code can still be entered as a custom food by name. Camera hardware was outside the browser test environment.
- **Search** supports image-rich food picks, regional terms, product pack details and multiple selections. A custom pantry item belongs to the account. Only an explicit canonical ingredient match and a measured mass in grams can satisfy recipe grams automatically.
- **Review** shows recognized totals separately from selected food line totals. It allows expense-only, stock-only and combined confirmation. Users can allocate shared discounts or fees through reviewed amounts. A household line cannot become a Cravo food expense by accepting the displayed order total.
- **Persistence** holds an account write lock and saves stock, a reviewed expense, import metadata and movement rows in one transaction. Repeated request keys replay the original result. Image fingerprints and retailer/invoice combinations are keyed per account and reject repeat imports. The app asks for explicit separation when a new expense matches an existing purchase amount and date. An anonymous receipt with a different image and no invoice number requires human duplicate review.

## Commerce and planning

Discover can retrieve dated Rewalto shelf observations for the account pincode after a deliberate action. It shows pack price, unit price when known, stock reading, date and source. Rewalto records are independent of Open Food Facts product names. The app accounts for documented pack checkout, fees and minimums through existing quote comparisons. Direct ordering and verified Swiggy or Zomato checkout remain unavailable. Wholesale mandi data is a distinct market source with different units and coverage. It does not replace Cravo’s dated city samples or user-entered retail prices. [Agmarknet price reporting](https://www.agmarknet.gov.in/DailyDataEntry/Docs/SOP_DEO.pdf)

Plan previews reserve pantry grams chronologically and consume each amount once across the range. Confirming a changed draft causes a fresh review. Locked meals stay in place. Grocery costs in a draft are loose-quantity estimates. Whole packs and delivery fees are assessed in the acquisition workflow when enough quote information exists. Plans and cooking do not automatically generate purchases. Assistance uses explicit recipe and pantry evidence, and personal food preferences influence order after safety constraints.

## Dadi

Dadi uses a validated list of app destinations and explicit review actions. She can open the scanner, answer from owned stock, show meal decisions and recipes, and guide browser speech or cooking steps. Profile settings control the appearance, preferred speech language, suggestions, spoken replies and voice controls. Browser location is opt-in and only suggests a supported city. The user can confirm the city or continue with their chosen city and manual pincode. Coordinates are neither sent to an external geocoder nor stored.

The supplied Dadi 1.0.0 character is served from **apps/web/public/characters/dadi/**. Its editable source, previews and provenance stay in **cravo-character/**. The renderer loads when the versioned manifest and same-origin GLB are present, the user allows 3D, and the device is suitable. The supplied portrait serves as the fallback. Chromium WebGL 2 rendered the animated greeting and idle frames, then switched to the portrait when reduced motion was enabled. The Dadi dialog had zero axe violations in that check. No Blender dependency was added to this machine.

- **character-manifest.json** declares the asset version, relative filenames, 12 clips with loop settings, 12 morph targets, Y-up bounds, camera frames, scale and licensing. Update the three exported files together for a replacement.
- **dadi.glb** is a 2.15 MB glTF file with embedded materials and texture. The app uses the manifest’s portrait camera, maps interaction states to clips, and blends one-shot gestures back to idle. A hidden page does not maintain a renderer.
- **dadi-fallback.webp** is the supplied still. The renderer uses sampled facial expressions and mouth shapes from the clips. Speech-synchronized phoneme timing remains open.
- Caption, audio output and motion respect user controls, including reduced motion.

## Provider and assurance notes

Open Food Facts GTIN lookup and Indian paneer search, Rewalto pincode packs, YouTube tutorials and TheMealDB external recipes were verified through the application. The Rewalto check returned 10 observations and used one free credit, leaving 998 free and zero paid credits. Paid API spend was **₹0**. Use an appropriate Open Food Facts contact and applicable reuse permissions before public deployment. Existing credentials stay in the ignored server environment. The Gemini Developer API returned 503 for the grocery-photo check and for a text probe on each of the two free Gemma endpoints. The browser detector identified an apple on the photo fixture without transmitting it. A regular account obtained three eligible Dadi recommendations using validated template explanations during the outage.

Migration verification compared original records across 18 baseline tables and found zero foreign-key violations. The API passed 37 tests each on SQLite and PostgreSQL. All 11 Chromium tests passed on the final run, including real image OCR, quantity correction, food-only spending, duplicate rejection, Dadi navigation, denied permissions and pantry-only planning. A concurrent run had one settings reload timeout and passed on an isolated rerun. Web lint, type checking and the production build passed. Mobile, tablet and desktop browser checks covered the import review, pantry, planner, profile and Dadi. The final tablet planner check found zero axe violations and zero horizontal overflow.

The final local authenticated production-build Lighthouse run on Pantry scored 88 performance and 100 accessibility, with first contentful paint at 0.78 seconds and largest contentful paint at 3.33 seconds. Account, pantry and inventory requests returned 200. The background notice refresh rejected the preview port origin. The normal local app uses its configured origin.

Closed-tab push, physical camera and microphone use, cloud vision availability, additional multi-day checkout pricing, the larger structured-recipe target and sustained public-provider limits remain open. Existing in-app reminders respect settings and receive upcoming-expiry notices for tracked purchase batches.
