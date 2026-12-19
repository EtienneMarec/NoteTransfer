/**
 * Origins requested per platform. They are declared as `optional_host_permissions`
 * and requested at runtime, only when the user picks the platform.
 * Letterboxd has none (files). IMDb only needs them for automatic writing:
 * reading an export and manual mode send nothing to the site.
 */
export const HOST_PERMISSIONS = {
  allocine: ['https://www.allocine.fr/*', 'https://mon.allocine.fr/*', 'https://graph.allocine.fr/*'],
  senscritique: ['https://www.senscritique.com/*', 'https://apollo.senscritique.com/*'],
  letterboxd: [],
  imdb: ['https://www.imdb.com/*', 'https://api.graphql.imdb.com/*'],
} as const satisfies Record<string, readonly string[]>;

export const OPTIONAL_HOST_PERMISSIONS: string[] = [...new Set(Object.values(HOST_PERMISSIONS).flat())];
