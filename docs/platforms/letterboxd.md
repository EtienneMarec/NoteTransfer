# Letterboxd

Legend: ✅ checked · 🔶 third-party source · ❓ not checked.

## Summary

| Topic | Status |
|---|---|
| Official API | Exists (`/api-beta/`), access on request only, not open to the public |
| Reading | **File**: the official account export (ZIP containing `ratings.csv`) ✅ |
| Writing | **File**: the official CSV importer at <https://letterboxd.com/import/> ✅ |
| Scale | 0.5 to 5, step 0.5 (`Rating`), or integers 1 to 10 (`Rating10`) |
| External IDs | The importer accepts `imdbID` and `tmdbID` |
| Terms of use | Robots and scrapers forbidden (§ 6.11): **the site is never automated** |

The extension sends no request to letterboxd.com and needs no host permission.

## Reading from the export ✅

- Settings > Data > Export. The ZIP contains `ratings.csv` with exactly `Date,Name,Year,Letterboxd URI,Rating`.
- `Name` is the title shown by Letterboxd, often in English. `Date` is the date the rating was added, not the viewing date.
- The extension opens the ZIP in the browser (`DecompressionStream`) and only reads `ratings.csv`; other files (including `profile.csv`) are never read. A bare `ratings.csv` also works.
- The export contains no IMDb or TMDB ID.

## Writing through the importer ✅

Source: <https://letterboxd.com/about/importing-data/>

- The extension generates `letterboxd-import.csv` with `imdbID` and `tmdbID` (only when at least one row has one), `Title` (original title when known), `Year`, `Directors` and `Rating` (0.5–5).
- Quotes are escaped with a **backslash**, as the documentation asks (unlike RFC 4180).
- Files are split under 1 MB and 1,900 titles, repeating the header.
- Letterboxd does the matching. A row with an IMDb or TMDB ID is "sure"; without one it is "to check" and unticked until the user approves it.

Checked on a test account:

- The generated file was imported: 7 films out of 7 matched correctly, including films without an ID (a French title was found under its English title thanks to the year and director) ✅
- The importer is normally reserved for Pro members, and announces 1,900 titles per file at most.
- The importer warns that titles will be marked as watched; this is shown in the preview.
- **A second import silently replaces an existing rating** ✅. In the preview, the user can add their current Letterboxd export: ratings already there are found by title and year ("sure" matches only), then treated as conflicts, so they are kept by default. A film whose Letterboxd title differs too much from the source title is not recognized.
- An import cannot be undone once confirmed.
- Letterboxd shows an anti-bot "Security check" to automated sessions. The extension never touches the site: the user uploads the file and confirms the import.

## Terms of use

Source: <https://letterboxd.com/legal/terms-of-use/>

- § 6.11: bots, spiders and scrapers are forbidden without explicit permission.
- § 6.8: exporting content is forbidden, except one's own posts.

Hence the extension only uses the official export and importer.

## Not checked

- A larger export (more than a few dozen films).
