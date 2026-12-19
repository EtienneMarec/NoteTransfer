# SensCritique

Legend: ✅ checked on the real site · 🔶 third-party source, not checked again · ❓ not checked.

## Summary

| Topic | Status |
|---|---|
| Official API | No documented public API |
| Transport | Internal GraphQL at `https://apollo.senscritique.com/` ✅ |
| Search | `searchAutocomplete` ✅ |
| Reading ratings | `user(username).collection(universe: "movie", limit, offset)` → `otherUserInfos(username).rating` ✅ by direct request |
| Existing rating | `product(id).currentUserInfos.rating` ✅ (`null` without a session) |
| Writing | `productRate(productId, rating, formatId)` ✅ real write, verified on the site |
| Authentication | `authorization: <value of the SC_AUTH cookie>` header, **without** a `Bearer` prefix ✅ |
| Scale | Integers 1 to 10 ✅ |
| External IDs | **None**: `imdbId`, `tmdbId` and `externalIds` are rejected by the schema ✅ |
| Protection | Cloudflare (`challenge-platform` script on the pages) ✅ |

## Identifiers

- URL: `https://www.senscritique.com/film/<slug>/<id>` ✅
- `product.universe` is `1` for films ✅

## Search ✅

```graphql
query SearchAutocomplete($keywords: String!, $universe: String, $limit: Int) {
  searchAutocomplete(keywords: $keywords, universe: $universe, limit: $limit) {
    total
    items { product { id title originalTitle dateRelease dateReleaseOriginal universe url } }
  }
}
```

`originalTitle` is `null` when it equals the title. Product details (`yearOfProduction`, `duration` **in seconds**, `directors { name }`) come from `product(id)`.

## Existing rating ✅

```graphql
query ($id: Int!) { product(id: $id) { id currentUserInfos { rating isDone isWished } } }
```

Signed in: `{"rating": 8, "isDone": true, ...}`. Without the `authorization` header: `currentUserInfos: null`.

## Reading ✅

- `query { me { username } }` gives the session's username.
- `user(username) { collection(universe: "movie", limit, offset) { total products { ... otherUserInfos(username) { rating dateDone } } } }` returns the films with a **date** (`dateDone`), unlike AlloCiné.
- The collection also contains films watched without a rating or on the wishlist: the adapter ignores entries without a rating.

## Writing ✅

- Exact mutation used by the site: `mutation ProductRate($productId: Int!, $rating: Int!, $formatId: Int) { productRate(productId: $productId, rating: $rating, formatId: $formatId) { id currentUserInfos { ... } } }`
- **Rating a film marks it as watched and removes it from the wishlist** (`isDone: true`, `isWished: false`). The preview says so.
- Verification after writing: `product(id).currentUserInfos.rating` is read back.
- Tested in Firefox on a real account: dry run of a full transfer, then one real write, verified on the site.

## Authentication ✅

- The site's Apollo client adds `authorization: <SC_AUTH cookie>` when a user is signed in. The cookie is readable from JavaScript on `www.senscritique.com`.
- `UNAUTHENTICATED` / `auth/unauthenticated-user` errors are reported as `signed_out`.
- The header is built inside a SensCritique tab; the token never leaves the tab.

## Limits

- No rate-limit headers in `apollo` responses ✅. The extension keeps 2 to 4 s between requests, 5 attempts and a 4 s base backoff on 429/5xx, in line with other tools 🔶.
- Cloudflare may show a challenge: it is detected (HTML instead of JSON, 403 or 503, `cf-mitigated` header), the transfer pauses and the user is told.

## Fragile points

- Undocumented internal API; operation names have changed in the past.
- The server strictly validates queries: one removed field fails the whole query, so queries stay minimal.
- No external ID: matching relies on title, original title, year, director and runtime.

## Terms of use

Source: <https://senscritique.notion.site/Conditions-G-n-rales-d-Utilisation-7299753eb9a7458dacf185bc2aecc16a> (linked from `senscritique.com/cgu`).

- No explicit clause about robots, scraping or automation ✅
- **Art. 8**: "any use of all or part of this Site" is forbidden without express permission.
- `robots.txt` disallows `/recherche`, `*.json` and `?page=` for robots ✅

Rating one's own films through the API the site uses is neither explicitly forbidden nor allowed. The risk is lower than with AlloCiné, provided the pace stays moderate.
