# Adding a platform

A platform is **one adapter**, plus its registration and its permissions. The core (conversion, matching, request queue, resuming, preview, report) does not change.

## 1. Explore and document first

Create `docs/platforms/<name>.md` following the existing pages:

- read and write methods (official API, the site's internal API, export or import file);
- authentication, pagination, rating scale, available external IDs (IMDb, TMDB);
- observed limits and fragile points;
- **terms of use**: any restriction on automation must be raised before writing code.

Never assume an endpoint or a field exists: check it on the real site.

## 2. Declare the origins

In `src/core/permissions.ts`, add the platform to `HOST_PERMISSIONS` with the strictly necessary origins. They automatically become `optional_host_permissions`, requested only when the user picks this platform. A platform that only works with files has no origin.

## 3. Write the adapter

Create `src/adapters/<name>/`:

```
index.ts         the PlatformAdapter object
queries.ts       requests (GraphQL, API URLs), with the date they were checked
parse.ts         conversion of responses to the pivot format (pure functions)
__fixtures__/    real, anonymized responses
<name>.test.ts   tests on the fixtures
```

The full interface is in `src/core/adapter.ts`. The main members:

| Member | Role |
|---|---|
| `capabilities.read` / `.write` | `'api'`, `'site'`, `'file'` or `null`. The UI only offers possible transfers. |
| `capabilities.scale` | Native scale (`min`, `max`, `step`). The core does the conversion. |
| `capabilities.termsWarning` | Blocking warning to accept before first use. |
| `capabilities.writeSideEffects` | Side effects of a write, shown in the preview. |
| Displayed texts (`notes`, `termsWarning`, `writeSideEffects`, instructions) | Type `Localized`: `{ fr, en }`. Errors and reasons go through `msg(key, params)` from `core/i18n.ts`. A test fails if a language is missing. |
| `site` | For `'site'`: home page, tab patterns, authentication cookie and header. Requests run from a tab of the site; the token never leaves the tab. |
| `site.credentials` | `'include'` when the API is on another domain than the page and authenticates with the site's cookies (IMDb). `site.auth` is then absent. |
| `checkSession` | `ok`, `signed_out` (with a login link), `blocked` or `needs_setup`. |
| `readRatings(ctx, cursor)` | One page at a time, with a serializable cursor, so a suspended service worker can resume. |
| `searchFilm(ctx, query)` | Candidates with as many clues as possible (original title, year, directors, runtime, external IDs). The core computes the score. |
| `getExistingRating` | The user's current rating, or `null`. Used for conflicts, idempotence and verification after writing: it must be reliable. |
| `writeRating(ctx, ref, value)` | `value` is already in the platform's scale. A write must be idempotent. |
| `parseUrl` / `getFilm` | Let the user fix a match by pasting the URL of a title page. |
| `parseExport` / `buildImportFiles` | For file-based platforms (`read: 'file'` / `write: 'file'`), with `importInstructions`. |
| `manualWrite` | Manual mode: `linkFor(work)` returns the exact title page or a search, plus instructions. No request is sent. If the adapter also has `write: 'site'`, the UI offers both modes. |

Rules:

- **Never call `fetch` yourself**: use `ctx.http.request` or `gql(ctx, …)`. The core handles the per-host queue, the random delay, backoff, `Retry-After`, CAPTCHA detection and pausing.
- Throw `PauseError` for what must stop the whole transfer (`signed_out`, `adapter_outdated`, `blocked`). An ordinary error only fails the current row.
- Never put an identifier that reveals the user in the pivot format.
- Keep requests minimal: a field removed on the site should only break what uses it.

## 4. Register

Add the adapter to `ADAPTERS` in `src/adapters/registry.ts`.

## 5. Test

- **Fixtures**: real responses, anonymized (no username, e-mail, user ID or token). State their origin and date in a `_comment` field.
- **Adapter tests**: requests sent (URL, variables), parsing, pagination, missing session, errors.
- **End to end**: add a case to `src/core/job/pipeline.test.ts` if the platform brings new behaviour.
- **On the real site**: reading first, then a test batch of one or a few films, **only with the explicit consent of the account owner**.

Document whether each feature was tested on the real site or only with fixtures.
