/**
 * Shared pivot format. Adapters read into it and write from it:
 * there is never a direct conversion between two platforms.
 */
export const PIVOT_SCHEMA_VERSION = 1;

export type PlatformId = 'allocine' | 'senscritique' | 'letterboxd' | 'imdb';

/** Version 1: 'movie' only. The other values keep room for series. */
export type WorkKind = 'movie' | 'series' | 'season' | 'episode';

export interface RatingScale {
  min: number;
  max: number;
  step: number;
}

export interface PivotRating {
  /** Original value, never changed. */
  value: number;
  /** Original scale. */
  scale: RatingScale;
  /** ISO 8601, when the platform provides it. */
  ratedAt?: string;
}

export interface ExternalIds {
  imdb?: string;
  /** Accepted by the Letterboxd importer. */
  tmdb?: number;
  eidr?: string;
}

export interface PlatformRef {
  platform: PlatformId;
  /** The platform's native ID (e.g. '12551' on AlloCiné). */
  id: string;
  url?: string;
}

export interface PivotWork {
  kind: WorkKind;
  /** Title shown by the platform (often the French title). */
  title: string;
  originalTitle?: string;
  year?: number;
  directors?: string[];
  runtimeMinutes?: number;
  externalIds: ExternalIds;
  refs: PlatformRef[];
  /** Future: season → series, episode → season. */
  parent?: PlatformRef;
}

export interface PivotEntry {
  work: PivotWork;
  rating?: PivotRating;
  // Fields planned for later versions, ignored in version 1.
  watchedDates?: string[];
  review?: { text: string; format: 'text' | 'html'; spoiler?: boolean };
  inWatchlist?: boolean;
  source: { platform: PlatformId; fetchedAt: string };
}

export interface PivotExport {
  schemaVersion: typeof PIVOT_SCHEMA_VERSION;
  exportedAt: string;
  entries: PivotEntry[];
}

export function refFor(work: PivotWork, platform: PlatformId): PlatformRef | undefined {
  return work.refs.find((r) => r.platform === platform);
}
