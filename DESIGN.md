# Cravo design system — editorial food tickets

## Source and visual evidence

Reference: **https://ownly.food/** (public homepage, accessed December 29, 2026 UTC).
Independent live Firecrawl capture returned HTTP 200, scrape ID `01a2c2e1-e949-7714-ad0a-078f2e6a5239`; requested branding, markdown and full-page screenshot, viewport 1440×900. Actual screenshot pixels were downloaded and inspected: 1440×7229 image, including the first-screen crop and full page. The screenshot is research evidence, not an app asset or bundled branding item. Desktop image shows a lightly dotted cream canvas, huge uppercase dark/pink sans-serif headline, two tilted receipt-like food photo cards with dark borders and offset shadows, a lime action, pink editorial sections, and a lime section band. Lower section text is partly blurred in the captured scroll-animation state; do not reproduce that artifact or the large scroll-puzzle whitespace. Reference text documents bill comparisons, transparent cost breakdowns, city selection and photo cards with reveal actions; these are observed patterns, **not** Cravo claims. Reference site/mobile interactions were not independently rendered at a mobile viewport; responsive Cravo layouts below are original implementation choices.

### Extracted reference values (Firecrawl branding)

| Role | Observed reference |
| --- | --- |
| Primary / accent | `#FF287D` / `#EE126C` |
| Secondary | `#CAF768` |
| Background / card / text | `#FAF1E4` / `#FFFAF0` / `#321724` |
| Typography | Figtree body and headings; extracted marketing H1 80px, body 19px, H3 34px |
| Card | 15px radius, 2px dark outline, 3px 4px solid dark offset shadow |
| Primary action | Pink pill with 99px radius |
| Inputs | White, dark border, 12px radius |

The desktop screenshot independently supports the high-contrast poster/ticket treatment, not every exact extracted value.

## Original Cravo adaptation

Keep Cravo’s brand name, fork-and-knife symbol, Indian meal photographs, existing feature taxonomy, accessible controls and actual data. No Ownly logo, product picture, wording, promotions, sample burger receipt/discount or proprietary animation is used. The design is inspired, not a pixel clone or partnership claim.

| Semantic role | Cravo token | Usage |
| --- | --- | --- |
| Paper | `#FAF1E6` | Page field and warm contrast |
| Surface | `#FFFBF3` | Content, dialog and ticket surfaces |
| Ink | `#321B29` | Main body and bold headings |
| Muted | `#654C58` | Secondary text; source/confidence disclosures |
| Deep plum | `#51273E` | Dark surfaces and stable semantic foreground |
| Primary berry | `#B91858` | Accessible white-on-berry actions, focus and highlights |
| Primary hover | `#961245` | Press/hover feedback |
| Pink display accent | `#ED2875` | Decorative highlight only, avoid white small text |
| Rose | `#FBD9E6` | Intent hero, selected cards and editorial section |
| Lime | `#D3F58A` | Positive/action accent with dark text |
| Soft lime | `#EEF7CE` | Budget summary, recommended option |
| Outline | `#583344` | Tactile major/interactive ticket borders |
| Ruled separator | `#D9BDC7` | Quiet informational boundaries |
| Ticket shadow | 2px 3px solid plum | Selected key surfaces and food cards, not every panel |

Legacy `--teal` and `--sage` CSS names map to deep plum/rose so existing components stay consistent without altering their logic. Semantic warning, success, unavailable and actual provider brand marks retain their meanings. Macro colors differ by nutrient: berry protein, ochre carbs, indigo fat, green fibre; fibre remains a subset of carbs.

## Typography and hierarchy

Use locally bundled **DM Sans Variable** (existing dependency): rounded clean sans to achieve the reference's bold rhythm without a new font download or network dependency. Landing headline uppercase, tight tracking, 800–900 weight, 3–6.65rem responsive; application headings sentence case, weight 800–850, smaller dense navigation and card labels. Keep readable body copy at existing 15–16px, numeric values tabular, and smaller provenance text readable against surfaces. Existing content/labels unchanged.

## Components and application

- **Landing**: the same hero/three-step/menu/footer structure; bold original copy, dotted cream field, two original Cravo photo tickets (thali and chana chaat). Gentle static tilt on desktop; no forced scroll or imported photography. Tickets collapse to responsive mobile cards. Pastel rose workflow band, lime labels, primary CTA still points to the real registration/dashboard route.
- **Navigation**: existing hamburger drawer and mobile bottom tabs. Original brand mark recolored berry/lime; clear active selection and keyboard focus. Keep current location/profile controls.
- **Today**: compact rose food-intent hero with prominent action; quick actions tactile but compact; lime budget card and cream nutrition card. Real confirmed expenses and meal logs drive ring values. Budget ring switches used/remaining; macro selection highlights the corresponding measured arc, fibre counted only within total carbs. Calorie number centered separately from icon. No new analytics or fake data.
- **Discover/Compare**: photos still come from existing local assets/verified providers; outlined food and receipt cards, berry pricing text, selected recommendation soft lime. Keep availability, dates, estimates, source metadata and actual cost comparison; not a copy of Ownly’s pricing or order system.
- **Onboarding/profile/pantry/plan/reminders**: existing native inputs, visual choices, pill buttons and focus/selected states; use quiet surfaces for dense data and tactile highlights on actions. Dadi retains its original character and behavior with a compatible berry/rose chat theme.
- **Motion**: existing Motion/transition behavior preserved, subtle 140–220ms press/hover effects only, no scroll-jacking or gratuitous animation. Respect reduced-motion preference, native dialog focus/keyboard behavior, labels and state semantics.
- **Responsive**: preserve existing dashboard density, responsive cards, 44px primary controls and 320px+ layouts. No fixed-height text containers. Larger calorie ring center uses two-line value/unit layout, reducing overflow risk. Original offline mode and all public/private data flows preserved; no third-party fonts, photos or scripts added by the redesign.

Implementation: `apps/web/app/globals.css` final editorial system block, original homepage markup in `app/page.tsx`, existing scoped CSS for chart and chat surfaces. Responsive behavior remains the existing Next.js/React/CSS component architecture.
