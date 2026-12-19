import type { ExternalIds, PivotEntry, PivotRating, PivotWork, PlatformId, PlatformRef, RatingScale, WorkKind } from './pivot';
import type { HttpClient } from './http/client';
import type { Localized, Msg } from './i18n';
import type { Logger } from './log';

export type ReadMethod = 'api' | 'site' | 'file';
export type WriteMethod = 'api' | 'site' | 'file';

export interface Capabilities {
  read: ReadMethod | null;
  write: WriteMethod | null;
  scale: RatingScale;
  kinds: WorkKind[];
  /** External IDs present in what readRatings / parseExport return. */
  providesExternalIds: (keyof ExternalIds)[];
  /** External IDs that searchFilm (or the import file) can use. */
  lookupByExternalId: (keyof ExternalIds)[];
  requiresUserCredentials?: 'apiKey' | 'oauth';
  /** Warning to accept before first use (e.g. AlloCiné's terms of use). */
  termsWarning?: Localized;
  /** Side effects of a write, shown in the preview. */
  writeSideEffects?: Localized;
  notes?: Localized;
}

export type SessionStatus =
  | { state: 'ok'; displayName?: string }
  | { state: 'signed_out'; loginUrl: string }
  | { state: 'blocked'; reason: BlockReason; url?: string }
  | { state: 'needs_setup'; what: 'apiKey' | 'oauth' | 'file' | 'permission' };

export type BlockReason = 'captcha' | 'challenge' | 'forbidden';

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
  total?: number;
}

export interface WorkQuery {
  title: string;
  originalTitle?: string;
  year?: number;
  directors?: string[];
  runtimeMinutes?: number;
  externalIds: ExternalIds;
}

export interface Candidate {
  ref: PlatformRef;
  work: PivotWork;
}

export type WriteResult = { ok: true } | { ok: false; retryable: boolean; reason: Msg };

/**
 * For `site` adapters: requests run from a tab of the site, which adds the
 * authentication header read from a cookie itself. The token never leaves the tab.
 */
export interface SiteConfig {
  /** Page opened in the background when no tab of the site is available. */
  homeUrl: string;
  /** URL patterns of usable tabs (same origin as homeUrl). */
  tabPatterns: string[];
  /** Header built from a readable cookie; absent when the site's cookies are enough. */
  auth?: { cookie: string; header: string; prefix: string };
  /** `include` when the API is on another domain than the page and authenticates with cookies (IMDb). */
  credentials?: 'same-origin' | 'include';
  loginUrl: string;
}

/**
 * Manual mode: the extension prepares the list and the user rates each film on the site.
 * No request is sent to the destination.
 */
export interface ManualWrite {
  /** Link to the title page when the ID is known, otherwise to a search on the site. */
  linkFor(work: PivotWork): { url: string; exact: boolean };
  instructions: Localized;
}

export interface AdapterContext {
  /** Rate-limited client; for a `site` adapter, its transport goes through a tab of the site. */
  http: HttpClient;
  settings: Readonly<Record<string, string | undefined>>;
  signal: AbortSignal;
  log: Logger;
}

export interface ImportFile {
  name: string;
  mimeType: string;
  content: string;
}

export interface PlatformAdapter {
  id: PlatformId;
  displayName: string;
  capabilities: Capabilities;
  /** Origins to request with permissions.request() before use. */
  hostPermissions: readonly string[];
  site?: SiteConfig;
  manualWrite?: ManualWrite;

  checkSession(ctx: AdapterContext): Promise<SessionStatus>;

  /** Cursor-paginated reading, to resume after a suspension. */
  readRatings?(ctx: AdapterContext, cursor: string | null): Promise<Page<PivotEntry>>;
  /** Reads an official export file chosen by the user. */
  parseExport?(file: { name: string; bytes: Uint8Array }): Promise<PivotEntry[]>;
  /** Files accepted by the file picker (`accept` attribute). */
  exportFileTypes?: string;
  exportInstructions?: Localized;

  searchFilm?(ctx: AdapterContext, query: WorkQuery): Promise<Candidate[]>;
  /** Recognizes a title-page URL pasted by the user to fix a match. */
  parseUrl?(url: string): PlatformRef | null;
  getFilm?(ctx: AdapterContext, ref: PlatformRef): Promise<Candidate | null>;
  getExistingRating?(ctx: AdapterContext, ref: PlatformRef): Promise<PivotRating | null>;
  /** `value` is already in the platform's scale. */
  writeRating?(ctx: AdapterContext, ref: PlatformRef, value: number): Promise<WriteResult>;

  buildImportFiles?(rows: Array<{ work: PivotWork; value: number }>): ImportFile[];
  importInstructions?: Localized;
}

export function canBeSource(a: PlatformAdapter): boolean {
  return a.capabilities.read !== null;
}

export function canBeDestination(a: PlatformAdapter): boolean {
  return a.capabilities.write !== null || !!a.manualWrite;
}
