# AlloCiné

Legend: ✅ checked on the real site · 🔶 third-party source, not checked again · ❓ not checked.

## Summary

| Topic | Status |
|---|---|
| Official API | No documented public API |
| Endpoint | `POST https://graph.allocine.fr/v1/public` (internal GraphQL) ✅ |
| Reading ratings | `me.user.social.relatedEntities.movies(action: [OPINION])`, cursor pagination ✅ |
| Writing ratings | `addUserOpinion` (creates or replaces) ✅ on a test account |
| Search | `search(text, types: [Movie], first)` ✅ |
| Authentication | `Authorization: Bearer <value of the GraphToken cookie>` header ✅ |
| Scale | 0.5 to 5, step 0.5 ✅ |
| External IDs | No IMDb or TMDB ID. Internal ID `Movie:<cfilm>`; EIDR in the page's JSON-LD ✅ |
| Terms of use | Automated extraction is forbidden (see below) |

## Identifiers

- Title page: `https://www.allocine.fr/film/fichefilm_gen_cfilm=<id>.html` ✅
- Relay-style GraphQL ID: `base64("Movie:<id>")`, also found in the page's `data-entity-id` attribute ✅
- The title page's JSON-LD contains `name`, `alternateName`, `titleEIDR`, `duration` (ISO 8601), `director` and `genre` ✅

## Reading ✅

- `POST https://graph.allocine.fr/v1/public` with `{query, variables}`, the same operation family the site uses on `mon.allocine.fr/mes-films/vus/`.
- The adapter's minimal query (`src/adapters/allocine/queries.ts`) reads, per film: `title` (French title), `originalTitle`, `data.productionYear`, `runtime` (ISO 8601), directors, and `opinion.content.rating(base: 5)`.
- Pagination: `endCursor` is a base64 offset. Pages of 30, like the site.
- **No rating date**: `content.updatedAt` and `createdAt` are `null` ✅
- Node IDs contain the user's internal ID in base64: they never appear in an export or a fixture.

## Writing ✅ (test account)

- Before any mutation, the site calls `GET https://mon.allocine.fr/_/maintenance/social` (`{"socialApiMaintenance": false}`); the adapter does the same.
- `addUserOpinion(input: {id_entity, rating})` creates the rating; on a film already rated, it **replaces** it without a duplicate, so it is idempotent ✅
- `updateUserOpinion` and `deleteUserOpinion` exist and work ✅ (not used by the adapter).
- **An invalid rating (3.3) is silently rounded by AlloCiné** ✅: the adapter refuses locally any value that is not a multiple of 0.5.
- **Reviews**: the effect of a mutation without `review` on an existing review was not tested (it would require publishing a review). The adapter therefore **never changes a film that has a review**, and says so in the report.
- Existing rating: `me.user.social.entities(entity: [...], action: [OPINION])` → `opinion.content { rating(base: 5) review }` ✅
- Search: `search(text, types: [Movie], first: 10)`. The right film is not always first (Men in Black II comes 4th for its own title), hence 10 candidates ✅
- Fixing a match from a pasted URL: `movie(internalId: Int)` ✅

## Manual mode

For users who do not want to automate AlloCiné as a destination:

- the extension prepares the list: film, converted rating, and a link to the title page when the film comes from AlloCiné, otherwise to `https://www.allocine.fr/rechercher/movie/?q=<title>` ✅;
- the user rates each film and marks it "Done" or "Skip". No request is sent to AlloCiné, no permission is asked and the terms warning is not shown;
- AlloCiné has no export, so films already rated cannot be filtered out beforehand: the instructions ask to check the rating shown on the page first.

## Authentication ✅

- The site's GraphQL client adds `Authorization: Bearer <token>`, read from the `GraphToken` cookie present once signed in.
- No cookie: `checkSession()` returns `signed_out`. Without a token the API answers 401 `JWT Token not found` ✅
- The header is built inside an AlloCiné tab; the token never leaves the tab.

## Limits and protections

- No rate-limit headers seen; no CAPTCHA met during development. The extension keeps 2 to 4 s between requests.
- The internal API is undocumented and may change without notice. A schema change pauses the transfer with an "adapter outdated" message.
- Runtimes differ between sites (95 min on AlloCiné, 98 on SensCritique for the same film): runtime is a weak signal.

## Terms of use ⚠️

Source: <https://www.allocine.fr/service/conditions.html> (version of 16/05/2025).

- **Art. 7.5**: site data may only be used for private consultation; any extraction, "substantial or not", is forbidden.
- **Art. 8.1**: automated systems (robots, spiders, offline readers) sending more requests than a human with a standard browser are forbidden.
- **Art. 9**: the account may be suspended or closed without notice.

Reading one's own ratings automatically is still automated extraction under art. 7.5. A human-like pace lowers the risk under art. 8.1, not under art. 7.5. The concrete risk is the suspension of the AlloCiné account. The extension shows these articles in a blocking warning before first use, and offers the manual mode as a destination.

## Not checked

- Maximum page size on a large account.
- Behaviour with an expired (rather than missing) token.
