import type { AdapterContext, Candidate, PlatformAdapter, WorkQuery } from '../adapter';
import { isAbortError, PauseError } from '../errors';
import { LocalizedError, msg } from '../i18n';
import { decideMatch } from '../match/score';
import type { PivotEntry, PivotWork, PlatformRef } from '../pivot';
import { isWriteAction, planRow } from './plan';
import { pauseInfo } from './runner';
import { matchCacheKey, type JobStore } from './store';
import type { JobRow, RowMatch, TransferJob } from './types';

export interface PipelineDeps {
  store: JobStore;
  source: PlatformAdapter;
  destination: PlatformAdapter;
  sourceCtx: AdapterContext;
  destinationCtx: AdapterContext;
  now?: () => Date;
}

export type PipelineOutcome = 'progressed' | 'idle' | 'paused';

const stamp = (deps: PipelineDeps) => (deps.now ?? (() => new Date()))().toISOString();

export function newJob(
  init: Pick<TransferJob, 'source' | 'destination' | 'rounding' | 'conflictPolicy' | 'testBatchSize'> &
    Partial<Pick<TransferJob, 'writeMode'>>,
  now = new Date(),
): TransferJob {
  return {
    ...init,
    id: `job-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    phase: 'reading',
    readCursor: null,
    testBatchConfirmed: false,
  };
}

/** Stable row ID: reading a page again does not create a duplicate. */
export function rowIdOf(entry: PivotEntry): string {
  const ref = entry.work.refs.find((r) => r.platform === entry.source.platform);
  if (!ref) throw new Error(`Entry without a ${entry.source.platform} reference`);
  return `${ref.platform}:${ref.id}`;
}

export function queryOf(work: PivotWork): WorkQuery {
  return {
    title: work.title,
    ...(work.originalTitle && { originalTitle: work.originalTitle }),
    ...(work.year && { year: work.year }),
    ...(work.directors && { directors: work.directors }),
    ...(work.runtimeMinutes && { runtimeMinutes: work.runtimeMinutes }),
    externalIds: work.externalIds,
  };
}

async function onPause<T>(deps: PipelineDeps, job: TransferJob, resumePhase: 'reading' | 'matching', run: () => Promise<T>) {
  try {
    return await run();
  } catch (e) {
    if (isAbortError(e)) throw e;
    if (e instanceof PauseError) {
      await deps.store.putJob({ ...job, phase: 'paused', updatedAt: stamp(deps), pause: pauseInfo(e, stamp(deps), resumePhase) });
      return 'paused' as const;
    }
    throw e;
  }
}

/** Reads one page of source ratings and stores it. Resumes from the saved cursor. */
export async function runReadStep(jobId: string, deps: PipelineDeps): Promise<PipelineOutcome> {
  const job = await deps.store.getJob(jobId);
  if (!job || job.phase !== 'reading' || !deps.source.readRatings) return 'idle';

  return onPause(deps, job, 'reading', async () => {
    const page = await deps.source.readRatings!(deps.sourceCtx, job.readCursor);
    const known = await deps.store.getRows(jobId);
    const knownIds = new Map(known.map((r) => [r.rowId, r]));
    let order = known.length;
    const rows: JobRow[] = page.items
      .filter((e) => e.work.kind === 'movie')
      .map((entry) => {
        const rowId = rowIdOf(entry);
        const existing = knownIds.get(rowId);
        return existing
          ? { ...existing, entry }
          : { jobId, rowId, order: order++, entry, selected: false, status: 'pending' as const, attempts: 0 };
      });
    await deps.store.putRows(rows);
    await deps.store.putJob({
      ...job,
      readCursor: page.nextCursor,
      ...(page.total !== undefined && { readTotal: page.total }),
      phase: page.nextCursor ? 'reading' : 'matching',
      updatedAt: stamp(deps),
    });
    return 'progressed' as const;
  });
}

/** File source: the entries already read replace the reading phase. */
export async function importEntries(store: JobStore, job: TransferJob, entries: PivotEntry[]): Promise<void> {
  const seen = new Set<string>();
  const rows: JobRow[] = [];
  for (const entry of entries) {
    if (entry.work.kind !== 'movie') continue;
    const rowId = rowIdOf(entry);
    if (seen.has(rowId)) continue; // one row per film, even if the file repeats it
    seen.add(rowId);
    rows.push({ jobId: job.id, rowId, order: rows.length, entry, selected: false, status: 'pending', attempts: 0 });
  }
  await store.putRows(rows);
  await store.putJob({ ...job, phase: 'matching', readCursor: null, readTotal: rows.length, updatedAt: new Date().toISOString() });
}

/**
 * File destination: the platform's importer will match the films.
 * With an external ID it can read, the match is exact; otherwise it uses title and year,
 * and the user must approve the row.
 */
function fileMatch(destination: PlatformAdapter, row: JobRow): RowMatch {
  const ids = destination.capabilities.lookupByExternalId.filter((k) => row.entry.work.externalIds[k] !== undefined);
  const ref: PlatformRef = { platform: destination.id, id: 'fichier-import' };
  return ids.length
    ? { confidence: 'sure', ref, reason: msg('match.fileById', { platform: destination.displayName, ids: ids.join('/').toUpperCase() }), candidates: [], confirmedByUser: false }
    : {
        confidence: 'review',
        ref,
        reason: msg('match.fileByTitle', { platform: destination.displayName }),
        candidates: [],
        confirmedByUser: false,
      };
}

/**
 * Manual mode: no request to the destination. The link goes to the exact title page when the ID is known,
 * otherwise to a search, where the user picks the film on the site.
 */
function manualMatch(destination: PlatformAdapter, row: JobRow): RowMatch {
  const link = destination.manualWrite!.linkFor(row.entry.work);
  const ref: PlatformRef = { platform: destination.id, id: link.exact ? link.url : 'recherche', url: link.url };
  return link.exact
    ? { confidence: 'sure', ref, reason: msg('match.manualExact'), candidates: [], confirmedByUser: false }
    : { confidence: 'review', ref, reason: msg('match.manualSearch'), candidates: [], confirmedByUser: true };
}

export const isManual = (job: TransferJob) => job.writeMode === 'manual';

async function plan(deps: PipelineDeps, job: TransferJob, row: JobRow): Promise<JobRow> {
  const p = planRow({
    row,
    destinationScale: deps.destination.capabilities.scale,
    rounding: job.rounding,
    conflictPolicy: job.conflictPolicy,
  });
  return { ...row, ...p };
}

/** Looks up a row's match and existing rating, then computes the planned action. */
export async function runMatchStep(jobId: string, deps: PipelineDeps): Promise<PipelineOutcome> {
  const { store, destination, destinationCtx: ctx } = deps;
  const job = await store.getJob(jobId);
  if (!job || job.phase !== 'matching') return 'idle';

  const row = (await store.getRows(jobId)).find((r) => r.match === undefined);
  if (!row) {
    await store.putJob({ ...job, phase: 'review', updatedAt: stamp(deps) });
    return 'progressed';
  }

  return onPause(deps, job, 'matching', async () => {
    // No source rating: no need to query the destination.
    if (!row.entry.rating) {
      await store.putRows([await plan(deps, job, { ...row, match: { confidence: 'not_found', reason: msg('match.noSourceRating'), candidates: [], confirmedByUser: false } })]);
      return 'progressed' as const;
    }

    if (isManual(job)) {
      await store.putRows([await plan(deps, job, { ...row, match: manualMatch(destination, row), existing: null })]);
      return 'progressed' as const;
    }
    if (destination.capabilities.write === 'file') {
      await store.putRows([await plan(deps, job, { ...row, match: fileMatch(destination, row), existing: null })]);
      return 'progressed' as const;
    }

    const sourceRef = row.entry.work.refs.find((r) => r.platform === job.source)!;
    const cached = await store.getCachedMatch(matchCacheKey(sourceRef, job.destination));
    let match: RowMatch;
    if (cached) {
      const ref: PlatformRef = { platform: job.destination, id: cached.destinationId, ...(cached.destinationUrl && { url: cached.destinationUrl }) };
      match = {
        confidence: 'sure',
        ref,
        reason: msg(cached.confirmedByUser ? 'match.validatedByYou' : 'match.remembered'),
        candidates: [],
        confirmedByUser: cached.confirmedByUser,
      };
    } else {
      const query = queryOf(row.entry.work);
      const candidates = destination.searchFilm ? await destination.searchFilm(ctx, query) : [];
      const d = decideMatch(query, candidates);
      match = {
        confidence: d.confidence,
        ...(d.best && { ref: d.best.candidate.ref, score: d.best.score }),
        reason: d.reason,
        candidates: d.ranked.map((s) => ({ candidate: s.candidate, score: s.score })),
        confirmedByUser: false,
      };
      if (d.confidence === 'sure' && d.best) {
        await store.putCachedMatch({
          key: matchCacheKey(sourceRef, job.destination),
          destinationId: d.best.candidate.ref.id,
          ...(d.best.candidate.ref.url && { destinationUrl: d.best.candidate.ref.url }),
          confirmedByUser: false,
          savedAt: stamp(deps),
        });
      }
    }

    const existing = match.ref && destination.getExistingRating ? await destination.getExistingRating(ctx, match.ref) : null;
    await store.putRows([await plan(deps, job, { ...row, match, existing })]);
    return 'progressed' as const;
  });
}

// ---- Preview corrections ------------------------------------------------------------------

/**
 * The user chooses (or approves) a row's match.
 * A null `candidate` means "no film matches".
 */
export async function setRowMatch(
  jobId: string,
  rowId: string,
  candidate: Candidate | null,
  deps: Pick<PipelineDeps, 'store' | 'destination' | 'destinationCtx' | 'now'>,
): Promise<JobRow> {
  const { store, destination } = deps;
  const job = await store.getJob(jobId);
  const row = await store.getRow(jobId, rowId);
  if (!job || !row || job.phase !== 'review') throw new LocalizedError(msg('err.invalidState'));
  const sourceRef = row.entry.work.refs.find((r) => r.platform === job.source)!;

  const previous = row.match?.candidates ?? [];
  const candidates =
    candidate && !previous.some((c) => c.candidate.ref.id === candidate.ref.id) ? [{ candidate, score: 0 }, ...previous] : previous;
  const match: RowMatch = candidate
    ? { confidence: 'sure', ref: candidate.ref, reason: msg('match.chosenByYou'), candidates, confirmedByUser: true }
    : { confidence: 'not_found', reason: msg('match.noneByYou'), candidates, confirmedByUser: true };

  const existing =
    candidate && destination.getExistingRating ? await destination.getExistingRating(deps.destinationCtx, candidate.ref) : null;
  if (candidate) {
    await store.putCachedMatch({
      key: matchCacheKey(sourceRef, job.destination),
      destinationId: candidate.ref.id,
      ...(candidate.ref.url && { destinationUrl: candidate.ref.url }),
      confirmedByUser: true,
      savedAt: (deps.now ?? (() => new Date()))().toISOString(),
    });
  }
  const planned = planRow({
    row: { ...row, match, existing },
    destinationScale: destination.capabilities.scale,
    rounding: job.rounding,
    conflictPolicy: job.conflictPolicy,
  });
  const next: JobRow = { ...row, match, existing, ...planned };
  await store.putRows([next]);
  return next;
}

/**
 * Ticks or unticks a row. Ticking a "to check" row approves the match;
 * ticking a conflict explicitly overwrites that row.
 */
export async function setRowSelected(store: JobStore, jobId: string, rowId: string, selected: boolean): Promise<JobRow> {
  const job = await store.getJob(jobId);
  const row = await store.getRow(jobId, rowId);
  if (!job || !row || job.phase !== 'review') throw new LocalizedError(msg('err.invalidState'));
  let next: JobRow = { ...row, selected };
  if (selected) {
    if (row.action === 'skip_review' && row.match) {
      next = { ...next, match: { ...row.match, confirmedByUser: true }, action: row.existing ? 'overwrite' : 'create' };
      if (row.existing && row.existing.value === row.conversion?.value) next = { ...next, action: 'skip_identical', selected: false };
    } else if (row.action === 'skip_conflict') {
      next = { ...next, action: 'overwrite' };
    } else if (row.action !== 'create' && row.action !== 'overwrite') {
      next = { ...next, selected: false }; // identical, not found or unrated: nothing to write
    }
  } else if (row.action === 'overwrite' && job.conflictPolicy === 'keep') {
    next = { ...next, action: 'skip_conflict' };
  }
  await store.putRows([next]);
  return next;
}

/**
 * File destination: the importer may overwrite an existing rating silently (checked on Letterboxd).
 * With the destination's current export, ratings already there are found and the usual conflict
 * rule applies. Only "sure" matches are used.
 */
export async function applyDestinationExport(
  deps: Pick<PipelineDeps, 'store' | 'destination'>,
  jobId: string,
  existingEntries: PivotEntry[],
): Promise<{ matched: number }> {
  const { store, destination } = deps;
  const job = await store.getJob(jobId);
  if (!job || job.phase !== 'review' || (destination.capabilities.write !== 'file' && !isManual(job))) {
    throw new LocalizedError(msg('err.invalidState'));
  }
  const candidates: Array<Candidate & { rating: PivotEntry['rating'] }> = existingEntries
    .filter((e) => e.rating)
    .map((e) => ({ ref: e.work.refs[0] ?? { platform: destination.id, id: e.work.title }, work: e.work, rating: e.rating }));

  let matched = 0;
  const rows = await store.getRows(jobId);
  const updated = rows.map((row) => {
    const d = decideMatch(queryOf(row.entry.work), candidates);
    const hit = d.confidence === 'sure' ? candidates.find((c) => c === d.best?.candidate) : undefined;
    if (hit) matched++;
    const existing = hit?.rating ? { value: hit.rating.value, scale: hit.rating.scale } : null;
    const p = planRow({ row: { ...row, existing }, destinationScale: destination.capabilities.scale, rounding: job.rounding, conflictPolicy: job.conflictPolicy });
    // A row the user already approved stays ticked unless it became a conflict.
    const keepSelection = row.selected && (p.action === 'create' || p.action === 'overwrite');
    return { ...row, existing, ...p, selected: p.selected || keepSelection };
  });
  await store.putRows(updated);
  await store.putJob({ ...job, destinationExportAppliedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  return { matched };
}

/** Ticks or unticks several rows (e.g. "approve all shown rows"). */
export async function setRowsSelected(store: JobStore, jobId: string, rowIds: string[], selected: boolean): Promise<void> {
  for (const rowId of rowIds) await setRowSelected(store, jobId, rowId, selected);
}

/** File destination: ticked rows are included in the generated import file. */
export async function completeFileExport(store: JobStore, jobId: string, fileNames: string[], now = new Date()): Promise<void> {
  const job = await store.getJob(jobId);
  if (!job || job.phase !== 'review') throw new LocalizedError(msg('err.invalidState'));
  const rows = await store.getRows(jobId);
  const message = msg('outcome.inImportFile', { files: fileNames.join(', ') });
  await store.putRows(
    rows
      .filter((r) => r.selected && isWriteAction(r.action))
      .map((r) => ({ ...r, status: 'done' as const, outcome: { at: now.toISOString(), message, verified: false } })),
  );
  await store.putJob({ ...job, phase: 'done', updatedAt: now.toISOString() });
}

/** Manual mode: switches to the checklist. */
export async function startManual(store: JobStore, jobId: string): Promise<boolean> {
  const job = await store.getJob(jobId);
  if (!job || job.phase !== 'review' || !isManual(job)) return false;
  await store.putJob({ ...job, phase: 'manual', updatedAt: new Date().toISOString() });
  return true;
}

/** Manual mode: the user says they rated the film (or skip it). Finishes the job on the last row. */
export async function setManualRowStatus(
  store: JobStore,
  jobId: string,
  rowId: string,
  status: 'done' | 'skipped' | 'pending',
  now = new Date(),
): Promise<JobRow> {
  const job = await store.getJob(jobId);
  const row = await store.getRow(jobId, rowId);
  if (!job || !row || !(job.phase === 'manual' || job.phase === 'done') || !isManual(job)) throw new LocalizedError(msg('err.invalidState'));
  const message = msg(status === 'done' ? 'outcome.manualDone' : 'outcome.manualSkipped');
  const next: JobRow = status === 'pending' ? { ...row, status, outcome: undefined } : { ...row, status, outcome: { at: now.toISOString(), message } };
  await store.putRows([next]);
  const remaining = (await store.getRows(jobId)).filter((r) => r.selected && isWriteAction(r.action) && r.status === 'pending');
  await store.putJob({ ...job, phase: remaining.length ? 'manual' : 'done', updatedAt: now.toISOString() });
  return next;
}

/** Applies a conflict policy to every conflicting row. */
export async function setConflictPolicy(
  deps: Pick<PipelineDeps, 'store' | 'destination'>,
  jobId: string,
  conflictPolicy: TransferJob['conflictPolicy'],
): Promise<void> {
  const job = await deps.store.getJob(jobId);
  if (!job || job.phase !== 'review') throw new LocalizedError(msg('err.invalidState'));
  const updatedJob = { ...job, conflictPolicy, updatedAt: new Date().toISOString() };
  await deps.store.putJob(updatedJob);
  const rows = await deps.store.getRows(jobId);
  const replanned = rows
    .filter((r) => r.action === 'skip_conflict' || r.action === 'overwrite')
    .map((r) => {
      const p = planRow({ row: r, destinationScale: deps.destination.capabilities.scale, rounding: job.rounding, conflictPolicy });
      return { ...r, ...p };
    });
  await deps.store.putRows(replanned);
}
