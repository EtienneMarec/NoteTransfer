import type { Candidate } from '../adapter';
import type { ConversionResult, RoundingMode } from '../convert';
import type { PauseError } from '../errors';
import type { Msg } from '../i18n';
import type { Confidence } from '../match/score';
import type { PivotEntry, PivotRating, PlatformId, PlatformRef } from '../pivot';

export type JobPhase =
  | 'reading' // reading source ratings (resumed by cursor)
  | 'matching' // looking up matches and existing ratings
  | 'review' // preview, corrections and selection by the user
  | 'running' // writing
  | 'awaiting_confirmation' // test batch finished, waiting for "Continue"
  | 'manual' // manual mode: the user rates each film and ticks each row
  | 'paused' // persistent error, block, or user request
  | 'done'
  | 'cancelled';

export type ConflictPolicy = 'keep' | 'overwrite';

export interface TransferJob {
  id: string;
  createdAt: string;
  updatedAt: string;
  source: PlatformId;
  destination: PlatformId;
  /**
   * Legacy: dry-run transfers created before the public release. The mode was removed,
   * but such a job must never write if it is resumed.
   */
  dryRun?: boolean;
  /** `manual`: no request to the destination; the user rates the films. */
  writeMode?: 'auto' | 'manual';
  phase: JobPhase;
  readCursor: string | null;
  /** Total announced by the source, for the progress bar. */
  readTotal?: number;
  rounding: RoundingMode;
  conflictPolicy: ConflictPolicy;
  testBatchSize: number;
  testBatchConfirmed: boolean;
  backupSavedAt?: string;
  /** File destination: the destination's current export was applied (existing ratings). */
  destinationExportAppliedAt?: string;
  pause?: {
    kind: PauseError['kind'] | 'user';
    message: Msg;
    at: string;
    url?: string;
    /** Phase to resume. */
    resumePhase: 'reading' | 'matching' | 'running';
  };
}

export type PlannedAction =
  | 'create' // no existing rating
  | 'overwrite' // different rating, overwrite requested
  | 'skip_identical' // the destination already has this rating
  | 'skip_conflict' // different rating, kept (default)
  | 'skip_review' // match to check, not approved
  | 'skip_unmatched' // not found
  | 'skip_unrated'; // no source rating

export type RowStatus = 'pending' | 'in_flight' | 'done' | 'skipped' | 'failed';

export interface RowMatch {
  confidence: Confidence;
  ref?: PlatformRef;
  score?: number;
  reason: Msg;
  candidates: Array<{ candidate: Candidate; score: number }>;
  /** True when the user chose or approved the match. */
  confirmedByUser: boolean;
}

export interface JobRow {
  jobId: string;
  /** The source's native ID: a stable key that prevents duplicates. */
  rowId: string;
  order: number;
  entry: PivotEntry;
  match?: RowMatch;
  existing?: PivotRating | null;
  conversion?: ConversionResult;
  action?: PlannedAction;
  selected: boolean;
  status: RowStatus;
  attempts: number;
  outcome?: { at: string; message: Msg; verified?: boolean; simulated?: boolean };
}
