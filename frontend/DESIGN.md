# ORP Staff Frontend Design System (`DESIGN.md`)

Operational visual identity for the **Operations Research Platform (ORP)** Stage 1 staff-facing dispatch and route optimization console.

## 1. Visual Direction

ORP is a **high-density B2B logistics and dispatch workstation**, not a marketing site or consumer dashboard:

- **Canvas & Surfaces:** Cool slate-mist neutral canvas (`#F4F6F7`), crisp white operational surfaces (`#FFFFFF`), muted header/toolbar strips (`#F8FAFB`), and a dark slate-spruce navigation rail (`#111C22`) that anchors hierarchy without neon glows or gradients.
- **Lines over Shadows:** Separation relies on sharp `1px` hairline borders (`#D8E0E4`). Subtle elevation is reserved exclusively for floating drawers, dialogs, and popovers.
- **Single Primary Accent:** Deep dispatch teal (`#0F6B6E`) for primary actions, active links, and selected rows—no generic indigo/purple gradients or decorative pastel cards.
- **Discipline Over Ornament:** No emoji-stuffed titles, no oversized pill boxes, no fabricated percent-complete bars, and no decorative KPI fluff.

## 2. Color Tokens

| Token | Hex | Purpose |
| :--- | :--- | :--- |
| `--color-canvas` | `#F4F6F7` | Main application background |
| `--color-surface` | `#FFFFFF` | Tables, cards, drawers, forms |
| `--color-surface-subtle` | `#F8FAFB` | Table headers, toolbars, inset panels |
| `--color-surface-hover` | `#EEF2F4` | Row & control hover |
| `--color-rail` | `#111C22` | Persistent navigation sidebar |
| `--color-rail-active` | `#1C3039` | Active sidebar item background |
| `--color-rail-text` | `#C7D3D9` | Inactive sidebar text |
| `--color-text` | `#142026` | Primary ink |
| `--color-text-secondary` | `#475861` | Secondary labels & descriptions |
| `--color-text-muted` | `#63757E` | Metadata, hints, empty copy |
| `--color-border` | `#D8E0E4` | Primary 1px hairline border |
| `--color-border-strong` | `#B5C3CA` | Inputs, dividers, focused containers |
| `--color-accent` | `#0F6B6E` | Primary action & active selection |
| `--color-accent-hover` | `#0B5457` | Primary hover |
| `--color-accent-soft` | `#E6F2F2` | Selected row/banner tint |

### Semantic Status Colors (Reserved Strictly for State Dimensions)

| Family | Text | Background | Border | Used For |
| :--- | :--- | :--- | :--- | :--- |
| `ok` | `#0E5A36` | `#E6F5EC` | `#A5D8BC` | `PASSED`, `APPROVED`, `READY`, `CONFIRMED`, `OPTIMAL` *(only when proven)*, `COMPLETED` |
| `warn` | `#8A4B08` | `#FDF3E3` | `#ECC98B` | `NEEDS_REVIEW`, `PENDING_REVIEW`, `FEASIBLE`, `PARTIAL`, `SOFT` lateness warnings |
| `info` | `#1B4D7A` | `#E8F1FA` | `#A6C5E6` | Active job stages (`VALIDATING`, `MATRIX`, `SOLVING`, `VERIFYING`, `EXPLAINING`), `TIMEOUT_WITH_CANDIDATE` |
| `danger` | `#991B1B` | `#FDECEC` | `#EAB1B1` | `FAILED`, `BLOCKED`, `REJECTED`, `INFEASIBLE`, `INVALID`, `TIMEOUT_NO_CANDIDATE`, `NO_SOLUTION` |
| `neutral` | `#475569` | `#EFF2F5` | `#CBD5E1` | `NOT_RUN`, `NOT_REQUIRED`, `SUPERSEDED`, `CANCELLED`, `QUEUED`, `DRAFT` |

## 3. Typography & Tabular Numerals

Fonts are bundled locally via `@fontsource` so offline and sandboxed builds render identically:

- **English (`dir="ltr"`):** `'IBM Plex Sans', 'IBM Plex Sans Arabic', system-ui, sans-serif`
- **Arabic (`dir="rtl"`):** `'IBM Plex Sans Arabic', 'IBM Plex Sans', system-ui, sans-serif`
- **Identifiers, Hashes, Coordinates, Units (`<bdi dir="ltr">`):** `'IBM Plex Mono', ui-monospace, SFMono-Regular, monospace`
- **Scale:**
  - Page title: `1.25rem` (`20px`) / `600`
  - Section heading: `0.9375rem` (`15px`) / `600`
  - Body / table default: `0.8125rem` (`13px`) / `400–500`
  - Compact metadata / headers / badges: `0.75rem` (`12px`) / `500–600`
  - Micro hash / provenance: `0.6875rem` (`11px`) / `500`
- All numeric cells, durations, loads, distances, costs, and coordinates apply `font-variant-numeric: tabular-nums`.

## 4. Spacing, Density & Geometry

- **4px base scale:** `--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-5: 20px`, `--space-6: 24px`.
- **Radii:** `--radius-sm: 4px` (badges, inputs), `--radius-md: 6px` (buttons, cards), `--radius-lg: 8px` (dialogs, drawers).
- **Table Density:** Compact `36–40px` rows, sticky `thead`, crisp horizontal dividers, horizontal scroll container on narrow viewports to avoid page overflow.
- **Layout:** Fixed `232px` dark navigation rail (collapses to slide-over drawer below `960px`), `52px` top utility bar with breadcrumb/role/locale/timezone context.

## 5. Native RTL / LTR & Bidi Engineering

1. **CSS Logical Properties Only:** Use `margin-inline`, `padding-inline`, `inset-inline-start/end`, `border-inline-start/end`, and `text-align: start/end` everywhere.
2. **Direction Switching:** Toggle sets `document.documentElement.dir` (`rtl` / `ltr`) and `lang` (`ar` / `en`).
3. **Directional Icons:** Navigation chevrons and arrows carry `.flip-rtl` (`transform: scaleX(-1)` under `[dir="rtl"]`).
4. **Isolated Bidi Tokens:** Wrap order IDs (`ORD-1001`), vehicle IDs (`V-01`), depot IDs (`DEP-CAI-N`), coordinates (`30.0444, 31.2357`), units (`42.5 kg`, `0.38 m³`, `14,250 m`, `1,800 s`), hashes (`sha256:...`), references, and phone numbers in `<bdi dir="ltr">` via `<BidiText>` and `<NumericCell>`.

## 6. Map Layer Conventions (Leaflet + OpenStreetMap)

- **Provider:** Free open-source `Leaflet` with OpenStreetMap tile layer (`https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`). **OSM attribution (`© OpenStreetMap contributors`) is always visible** in the bottom corner.
- **Offline Tile Resilience:** If external map tiles cannot be reached (offline/sandboxed environments), the map container renders a clean neutral coordinate grid background while still plotting interactive routes, depots, stops, and unassigned pins with full coordinate accuracy.
- **Colorblind-Safe Route Palette:** `#0F6B6E`, `#C2590A`, `#1D4ED8`, `#7A3E65`, `#4D7C0F`, `#8F2D2D`.
- **Markers:**
  - Depot: square slate-teal pin with warehouse letter (`D`).
  - Assigned Stop: numbered circle in route color, highlighted ring when selected in table.
  - Unassigned Order: crisp dashed red ring (`#991B1B`) with `!` glyph.
- **Sync:** Clicking a route or stop in the table pans/highlights the map; clicking a map marker selects/scrolls to the corresponding stop or unassigned card.
