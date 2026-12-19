# IMDb

Legend: ✅ checked · 🔶 third-party source · ❓ not checked.

## Summary

| Topic | Status |
|---|---|
| Official API | No consumer API. IMDb's data offer is commercial (licensed) |
| Reading | **File**: the official CSV export of your ratings ✅ |
| Writing | No official method. Either the internal `rateTitle` API (with a warning) ✅ on a test account, or manual mode |
| Scale | Integers 1 to 10 |
| IDs | `tt…`, the reference external ID |
| Terms of use | Robots, data mining and screen scraping explicitly forbidden ✅ |

## Reading from the export file ✅

- Columns are recognized regardless of case and punctuation: `Const`, `Your Rating`, `Date Rated`, `Title`, `Original Title`, `Year`, `Runtime (mins)`, `Directors`, `Title Type`. Only `Const` and `Your Rating` are required.
- `Title Type` is translated into the account's language (`Film` in a French export), so the adapter drops the types that are not films (series, episodes, shows, games…) rather than listing the film types. Series are ignored in version 1.
- The `tt…` ID is kept in `externalIds.imdb`, so matching towards Letterboxd is exact.
- Tested on a real export from a test account and on a synthetic fixture.

## Writing: two modes

IMDb has neither a public write API nor an official importer. The user chooses.

### Automatic, through the internal API (blocking warning)

Checked on a test account:

- **Endpoint**: `POST https://api.graphql.imdb.com/`, plain GraphQL queries authenticated by the **site's cookies**: `fetch` with `credentials: 'include'` from a `www.imdb.com` tab, with no special header ✅
- **Write**: `mutation UpdateTitleRating($rating: Int!, $titleId: ID!) { rateTitle(input: {rating, titleId}) { rating { value } } }` ✅
  - `rating: 11` → `BAD_USER_INPUT` "Rating must be between 0 and 10" ✅
  - **`rating: 0` DELETES the rating** ✅: the adapter only sends integers from 1 to 10.
  - Rating a film twice replaces the rating, without a duplicate.
- **Existing rating**: `title(id) { userRating { value } }` ✅. Without a session: `FORBIDDEN` "Authentication required", reported as signed out.
- **Search**: `mainSearch(first, options: { searchTerm, type: TITLE, titleSearchOptions: { type: [MOVIE] } })` ✅. With a known IMDb ID (IMDb or Letterboxd export), the adapter reads `title(id)` directly.
- Every API response states that public, commercial and non-private use of the data is not allowed. Use stays personal, but it still automates the site, which the terms forbid: hence the warning, which also mentions that an IMDb account is often an Amazon account.

### Manual (no request to IMDb)

- The extension prepares the list: film, converted rating, and a link to the exact title page when the IMDb ID is known, otherwise to a film search (`/find/?q=<original title> <year>&s=tt&ttype=ft`).
- The user rates each film on IMDb and marks it "Done" or "Skip" (a mark can be undone).
- The current IMDb export can be added to filter out films already rated ("sure" matches only).
- Tested with fixtures only (no network request by design).

## Terms of use ✅

Source: <https://www.imdb.com/conditions>

- Data mining, robots, screen scraping and similar tools are forbidden without written consent.
- The licence is limited to personal, non-commercial use.
- Consequences in the extension:
  - access to `www.imdb.com` and `api.graphql.imdb.com` is requested **only** for automatic writing;
  - reading an export and manual mode send nothing to IMDb;
  - automatic mode shows a blocking warning.
