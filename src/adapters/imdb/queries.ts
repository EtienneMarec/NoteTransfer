// The site's internal GraphQL API, checked on a test account on 2026-11-04 (see docs/platforms/imdb.md).
// Authentication uses the site's cookies: requests are sent from an imdb.com tab.
export const GRAPHQL_ENDPOINT = 'https://api.graphql.imdb.com/';

const TITLE_FIELDS = /* GraphQL */ `
  id titleText { text } originalTitleText { text } releaseYear { year } runtime { seconds }
  directors: credits(first: 3, filter: { categories: ["director"] }) { edges { node { name { nameText { text } } } } }
`;

export const SEARCH = /* GraphQL */ `
  query NotesTransfertSearch($text: String!, $first: Int!) {
    mainSearch(first: $first, options: { searchTerm: $text, type: TITLE, titleSearchOptions: { type: [MOVIE] } }) {
      edges { node { entity { ... on Title { ${TITLE_FIELDS} } } } }
    }
  }
`;

export const TITLE = /* GraphQL */ `
  query NotesTransfertTitle($id: ID!) {
    title(id: $id) { ${TITLE_FIELDS} }
  }
`;

/** Without a session: FORBIDDEN error "Authentication required". */
export const USER_RATING = /* GraphQL */ `
  query NotesTransfertRating($id: ID!) {
    title(id: $id) { userRating { value } }
  }
`;

/** Warning: rating = 0 DELETES the rating (checked). Never send it. */
export const RATE = /* GraphQL */ `
  mutation NotesTransfertRate($rating: Int!, $titleId: ID!) {
    rateTitle(input: { rating: $rating, titleId: $titleId }) { rating { value } }
  }
`;

/** Public title used to check the session (reads the user's rating). */
export const SESSION_PROBE_ID = 'tt0111161';
export const SEARCH_SIZE = 8;
