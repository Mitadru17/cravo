# Cravo design system

Cravo brings meal decisions, grocery shopping and food spending into an Indian home-kitchen interface. Use the page notes in this directory alongside the implemented tokens in the application stylesheet.

## Colour and type

| Usage | Value |
| --- | --- |
| Paper | `#f8f5ee` |
| Surface | `#fffdf8` |
| Ink | `#192e27` |
| Muted copy | `#52655c` |
| Primary | `#174139` |
| Selected surface | `#e6eee4` |
| Accent | `#edc66d` |
| Warning | `#9b3e32` |

Use Fraunces for page and section headings and DM Sans for everything else. Give currency, quantities, times and page numbers tabular figures. Use natural food photography with accurate subject attribution, and category icons for records without a matching photograph.

## Structure and interaction

- Desktop uses a persistent sidebar and a shared shopping-location selector. Mobile shows Today, Discover, Compare, Plan and Pantry in the bottom navigation. Activity, Profile and location remain in the header.
- Place the principal task first and keep explanatory text close to the affected control or value. Use two-column layouts only where a relationship benefits from side-by-side reading.
- Prefer short state changes and local feedback. Preserve support for reduced motion and keyboard navigation. Controls have visible focus, specific names and sufficient touch space.
- Use explicit source, date and geographic scope for observed prices. Label menu prices, shelf totals, purchase estimates and confirmed spending at the point of use.
- Keep Dadi’s body as a mute button with separate contextual captions. Lazy-load her renderer, the interactive map and file recognition.
- Preserve filters and selected views in shareable URLs. Use deterministic ordering and a visible page range for large lists.
