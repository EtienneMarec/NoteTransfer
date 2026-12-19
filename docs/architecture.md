# Architecture

Notes Transfert is a Manifest V3 extension built with [WXT](https://wxt.dev) (Vite), [Preact](https://preactjs.com) and TypeScript. One code base produces both the Chrome build (service worker) and the Firefox build (`background.scripts`).

## Overview

```
 App page (Preact UI)  ──messages──►  Background (orchestrator, persistent state)
                                          │
                          ┌───────────────┼────────────────┐
                          ▼               ▼                ▼
                 Site bridge        Rate-limited       File reader /
                 (request sent      HTTP client        generator
                 from a site tab)                      (IMDb, Letterboxd)
```

| Folder | Content |
|---|---|
| `src/core/` | Pure logic: pivot model (`pivot.ts`), adapter interface (`adapter.ts`), rating scales and conversion, matching (`match/`), rate-limited HTTP client and block detection (`http/`), persistent jobs (`job/`), JSON/CSV exports, logger, i18n |
| `src/adapters/` | One folder per platform, with its queries, parsers, anonymized fixtures and tests |
| `src/background/` | Orchestrator, message types, site bridge |
| `src/entrypoints/` | Background entry point and the app page (UI) |

## Site bridge

AlloCiné, SensCritique and IMDb (automatic writing) are reached through their own internal APIs. The background never sends those requests itself: it runs a small function with `scripting.executeScript` in the MAIN world of a tab of that site, which calls `fetch` with the page's own session.

- The extension never reads, stores or logs a cookie or token. When a site needs an authorization header built from a cookie (AlloCiné, SensCritique), the header is set inside the tab and never leaves it.
- The request looks like a normal request from the site, and the behaviour is the same in Chrome and Firefox, whose third-party cookie handling differs.
- If no tab of the site is open, the extension opens one in the background and closes it at the end.

## Persistence and resuming

- Each transfer is a **job** stored in IndexedDB (`idb`). Settings and the language choice are in `storage.local`.
- Each row has a status: `pending → in_flight → done | skipped | failed`. Before each write, the row is saved as `in_flight`; after the answer, as `done` or `failed`.
- A row found `in_flight` after a restart is **not** sent again blindly. The extension first reads the destination rating with `getExistingRating()`: if the expected rating is there, the row is `done`; otherwise it is retried. Transfers are therefore idempotent and never create duplicates.
- `alarms` restart the orchestrator after the service worker is suspended. A job moves forward in small units, one write at a time.

## Pivot model

Every source is read into the same format (`src/core/pivot.ts`): a `PivotEntry` holds a `PivotWork` (title, original title, year, directors, runtime, external IDs, one reference per known platform) and an optional `PivotRating` (original value and original scale, never modified). Only movies are supported in version 1; the model has room for series, seasons, episodes, watch dates and reviews.

## Adapters

An adapter implements `PlatformAdapter` (`src/core/adapter.ts`) and declares its **capabilities**: read method (`api`, `site`, `file` or none), write method, native rating scale, external IDs it provides or accepts, an optional terms-of-use warning and the side effects of a write. The UI only offers the transfers these capabilities allow. See [adding-a-platform.md](adding-a-platform.md).

| Platform | Read | Write | Scale | External IDs |
|---|---|---|---|---|
| AlloCiné | `site` | `site` (never on a film with a review), or manual | 0.5–5, step 0.5 | none |
| SensCritique | `site` | `site` | 1–10, integers | none |
| Letterboxd | `file` | `file` | 0.5–5, step 0.5 | the importer accepts IMDb and TMDB IDs |
| IMDb | `file` | `site` (with a warning), or manual | 1–10, integers | IMDb |

## Matching

1. **Shared external ID** (IMDb or TMDB) on both sides: "sure".
2. **Local cache** of matches already confirmed or corrected by the user: "sure".
3. **Search** on the destination with the title, then the original title. Each candidate gets a score from 0 to 1 (`src/core/match/score.ts`):
   - title similarity after normalization (case, accents, punctuation, moved articles), best of all title combinations: weight 0.45;
   - year: weight 0.25; 1 if equal, 0.5 at ±1 year, 0.2 at ±2 years; **a gap of more than 2 years removes the candidate**;
   - director: weight 0.2 if a normalized name is shared;
   - runtime: weight 0.1; full within 5 minutes, half within 10 (sites disagree by a few minutes).
   - Only signals known on both sides count, and the score is renormalized on their weights. Without a year, the score stays below "sure". A title similarity under 0.5 caps the score.
4. **Classification**: "sure" from 0.85 with no close second candidate (gap under 0.1 means "to check"); "to check" from 0.5; "not found" below 0.5 or with no candidate.

Rows marked "to check" are unticked in the preview until the user approves or fixes them.

## Rating conversion

`convert(value, from, to, rounding)` in `src/core/convert.ts` is a pure function:

1. proportional conversion: `value / from.max × to.max` (3.5/5 → 7/10);
2. alignment on the destination step, rounding to the nearest by default ("down" and "up" are options);
3. clamping to `[to.min, to.max]`;
4. `exact` tells whether the result equals the proportional value. An inexact conversion is shown in the preview with the rule used.

Between the 0.5–5 scales (AlloCiné, Letterboxd) and the 1–10 integer scales (SensCritique, IMDb), the conversion is always exact.

## Transfer flow

| Step | Detail |
|---|---|
| 1. Sessions | `checkSession()` on the platforms that are contacted. A signed-out site gets a link to its login page. No password is ever asked |
| 2. Reading | Paginated `readRatings`, or an export file read in the browser |
| 3. Matching | `searchFilm` + score, then `getExistingRating` for each film found |
| 4. Preview | Film, source rating, converted rating, existing rating, confidence, planned action |
| 5. Corrections | Pick another candidate, paste a destination URL, tick or untick rows |
| 6. Conflicts | Existing ratings are kept by default; overwrite per row or globally |
| 7. Backup | JSON and CSV of the source and of the destination ratings that would be overwritten. Required before writing to a site |
| 8. Test batch | 3 films by default (configurable). The transfer stops, the user checks the result on the site, then clicks "Continue" |
| 9. Report | Successes, skipped, failures and reasons, as JSON and CSV |

A user who only wants to see the result can stop after the preview: nothing is written before step 8.

## Robustness

- One queue **per host**, no parallel requests to the same site, and a random delay between requests (2 to 4 s by default, configurable).
- Backoff on 429, 5xx and network errors: `Retry-After` when given, otherwise 4 s doubling up to 64 s, with jitter; 5 attempts, then the job pauses with the reason.
- **Block detection**: HTML instead of JSON, `cf-mitigated` header, 403 challenge page, `challenge-platform` script. The job pauses and asks the user to open the site and solve the check. Nothing is ever bypassed.
- **Verification** after each write when the platform allows it: the rating is read back; a different value marks the row `failed`.
- A changed GraphQL schema (`GRAPHQL_VALIDATION_FAILED`) stops the job with an "adapter outdated" message.

## Security and privacy

- No password is requested or stored; no cookie or token is read, exported or logged by the extension.
- The logger removes `authorization`, `cookie`, `set-cookie` and any field whose name contains `token`, `secret` or `session` (tested).
- Permissions: `storage`, `alarms`, `scripting`. Site access is declared in `optional_host_permissions` and requested per platform, only when the user picks it (`src/core/permissions.ts`). Letterboxd needs none; IMDb only for automatic writing.
- "Delete everything" empties IndexedDB and `storage.local`, then removes the optional permissions.
- No server, no analytics, no telemetry. The Firefox manifest declares `data_collection_permissions: none`.
