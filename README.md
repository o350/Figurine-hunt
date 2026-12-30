# Calne Ca Tracker — Price & PL Landed Cost Suite

Aftermarket price tracker, Poland/EU import landed cost calculator, reissue-aware forecast, and anti-bootleg inspector for Union Creative / Deino **Calne Ca** figures.

## Features

- **Live Poland/EU Import Calculator**: Converts JPY / EUR / USD / GBP / CNY using live **NBP (National Bank of Poland) Table A** mid-rates (with optional card FX spread), calculates CIF customs value, HS Code duty (`9503 00 49` at 0% or `9503 00 21` at 4.7% above €150), EU 2026 fee toggles (€3 flat duty ≤ €150, €2 EU KAS handling fee), 23% PL VAT, proxy fees, and Poczta Polska / DHL / FedEx brokerage.
- **Shipping Method Comparator & Reverse Max Bid**: Compare total landed cost in PLN across Air Small Packet, Surface, EMS, DHL Express, and FedEx side by side — or enter your maximum budget in PLN to solve for the highest safe item bid.
- **Live Store Price Feeds (No API Key Required)**: Queries 5 real public JSON figurine storefronts (**Solaris Japan** with variant expansion and Union Creative JAN barcodes, **Ninoma**, **Animota**, **Kappa Hobby**, and **ExFigure**) with direct **Buy / View**, **Auth**, **Calc**, and **Log** actions. Trackers protected by Cloudflare or unavailable upstream (**AmiAmi**, **FigureMemo**, **Mandarake**, **MyFigureCollection / Tenji**) are listed honestly as inactive alongside direct JAN search links.
- **Price Tracker & Local Persistence**: Log listings manually or automatically via the built-in **daily auto-snapshot scheduler**, which captures the lowest in-stock price per figure from the 5 connected live JSON stores once per UTC day while the server runs (checked hourly, deduplicated, and fail-closed if `data/snapshots.json` is unreadable). Snapshots are persisted atomically to `data/snapshots.json` with safe CSV export (spreadsheet formula prefixes neutralized), filtering, and delete support.
- **Reissue-Aware Forecast**: Projects future aftermarket prices using recorded snapshots and upcoming reissue events (such as the scheduled July 2027 Ca Calra reissue), with custom scenario overrides.
- **Anti-Bootleg Inspector**: Structured Union Creative verification checklist, JAN barcode cross-check against linked findings, price-anomaly warnings against the tracked median, and direct links to MyFigureCollection / AmiAmi / Mandarake / HobbySearch. Optionally supports server-side Gemini web summary and listing photo review when `GEMINI_API_KEY` is configured.

## Tracked Catalog & Verified JAN Codes

| Figure | Union Creative JAN | MyFigureCollection |
| --- | --- | --- |
| Hdge No. 12 Calne Ca (Ca Calra) | `4589642718512` | https://myfigurecollection.net/item/549488 |
| 15th Memorial Edition | `4589642718543` | https://myfigurecollection.net/item/2204813 |
| Hdge No. 1 Calne Ca (Nurse) | `4562192554502` | https://myfigurecollection.net/item/162402 |
| Hdge No. 7 Calne Ca (Crab Form) | `4562192556407` | https://myfigurecollection.net/item/205515 |

## Requirements

- **Node.js 20.19+ or 22.12+** (required by Vite 8 and `@google/genai`).

## Quick Start (Local)

### Windows One-Click Launcher
Double-click `launch_app.bat` in the project root. It verifies Node.js 20+, installs dependencies only when `package.json` changes, starts the server on port `3000`, and opens `http://localhost:3000` automatically.

### Command Line (Windows / macOS / Linux)
1. Install dependencies:
   ```bash
   npm install
   ```
2. (Optional) Copy `.env.example` to `.env` or `.env.local` and set `GEMINI_API_KEY` to enable the optional **AI Web Summary** and **Listing Photo Review** features. All calculators, live NBP FX rates, live store feeds, tracking, forecasting, and the manual checklist work without an API key. Never commit `.env` or `.env.local`.
3. Run in development mode:
   ```bash
   npm run dev
   ```
4. Build and run the production bundle:
   ```bash
   npm run build
   npm start
   ```
5. Run unit tests and type-check:
   ```bash
   npm test
   npm run lint
   ```

## Server API Endpoints

- `GET /api/health` — server health check and optional Gemini availability flag
- `GET /api/fx-rates` — live NBP Table A rates (`?refresh=1` bypasses the 30-min cache)
- `GET /api/live-sources` — connected public JSON store feeds and inactive tracker status
- `GET /api/live-listings?figureId=<id>` — live storefront search results (`?refresh=1` bypasses the 10-min cache)
- `GET /api/snapshots` / `POST /api/snapshots` / `DELETE /api/snapshots/:id` / `POST /api/snapshots/reset` — atomic JSON persistence in `data/snapshots.json`
- `GET /api/auto-snapshots/status` — daily auto-snapshot scheduler status (last UTC run, count added, errors)
- `POST /api/auto-snapshots/run` — manually trigger a deduplicated daily snapshot capture across the 5 live store feeds
- `POST /api/market-lookup` — optional Gemini Search-grounded summary (requires `GEMINI_API_KEY`)
- `POST /api/inspect-photo` — optional Gemini listing photo check (requires `GEMINI_API_KEY`)
