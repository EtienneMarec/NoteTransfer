import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AdapterContext, PlatformAdapter, WriteResult } from '../adapter';
import { HttpError, PauseError } from '../errors';
import { msg, raw, render } from '../i18n';
import { silentLogger } from '../log';
import type { PivotRating, PlatformRef } from '../pivot';
import { SCALES } from '../scales';
import { planRow } from './plan';
import { confirmTestBatch, resume, runUntilStopped, runWriteStep, startWriting } from './runner';
import { openJobStore, type JobStore } from './store';
import type { JobRow, TransferJob } from './types';

const DEST_SCALE = SCALES.integersOf10;

/** Fake destination: a map of ratings, with scripted failures. */
function fakeDestination(initial: Record<string, number> = {}) {
  const remote = new Map(Object.entries(initial));
  const writes: Array<[string, number]> = [];
  let failNextWriteWith: Error | undefined;
  let dropNextWrite = false;
  let crashAfterNextWrite = false;

  const adapter: PlatformAdapter = {
    id: 'senscritique',
    displayName: 'Destination test',
    hostPermissions: [],
    capabilities: { read: null, write: 'site', scale: DEST_SCALE, kinds: ['movie'], providesExternalIds: [], lookupByExternalId: [] },
    checkSession: async () => ({ state: 'ok' }),
    getExistingRating: async (_ctx, ref: PlatformRef): Promise<PivotRating | null> => {
      const v = remote.get(ref.id);
      return v === undefined ? null : { value: v, scale: DEST_SCALE };
    },
    writeRating: async (_ctx, ref, value): Promise<WriteResult> => {
      if (failNextWriteWith) {
        const e = failNextWriteWith;
        failNextWriteWith = undefined;
        throw e;
      }
      writes.push([ref.id, value]);
      if (dropNextWrite) dropNextWrite = false;
      else remote.set(ref.id, value);
      if (crashAfterNextWrite) {
        crashAfterNextWrite = false;
        throw new Error('service worker suspended'); // simulates a cut right after sending
      }
      return { ok: true };
    },
  };
  return {
    adapter,
    remote,
    writes,
    failNextWrite: (e: Error) => (failNextWriteWith = e),
    dropNextWrite: () => (dropNextWrite = true),
    crashAfterNextWrite: () => (crashAfterNextWrite = true),
  };
}

const ctx = (): AdapterContext => ({
  http: { request: async () => ({ status: 200, headers: {}, body: '' }) },
  settings: {},
  signal: new AbortController().signal,
  log: silentLogger,
});

function job(patch: Partial<TransferJob> = {}): TransferJob {
  return {
    id: 'job1',
    createdAt: '2026-11-03T00:00:00Z',
    updatedAt: '2026-11-03T00:00:00Z',
    source: 'allocine',
    destination: 'senscritique',
    dryRun: false,
    phase: 'review',
    readCursor: null,
    rounding: 'nearest',
    conflictPolicy: 'keep',
    testBatchSize: 2,
    testBatchConfirmed: false,
    backupSavedAt: '2026-11-03T00:00:00Z',
    ...patch,
  };
}

/** AlloCiné row (0.5–5) already matched to a destination film. */
function row(order: number, sourceValue: number, destId: string, existing: number | null = null): JobRow {
  const base: JobRow = {
    jobId: 'job1',
    rowId: `ac-${order}`,
    order,
    entry: {
      work: { kind: 'movie', title: `Film ${order}`, externalIds: {}, refs: [{ platform: 'allocine', id: String(order) }] },
      rating: { value: sourceValue, scale: SCALES.halfStarsOf5 },
      source: { platform: 'allocine', fetchedAt: '2026-11-03T00:00:00Z' },
    },
    match: {
      confidence: 'sure',
      ref: { platform: 'senscritique', id: destId },
      reason: raw('test'),
      candidates: [],
      confirmedByUser: false,
    },
    existing: existing === null ? null : { value: existing, scale: DEST_SCALE },
    selected: false,
    status: 'pending',
    attempts: 0,
  };
  const plan = planRow({ row: base, destinationScale: DEST_SCALE, rounding: 'nearest', conflictPolicy: 'keep' });
  return { ...base, ...plan };
}

let store: JobStore;
let dbCounter = 0;

beforeEach(async () => {
  store = await openJobStore(`test-${++dbCounter}`);
});

async function setup(rows: JobRow[], patch: Partial<TransferJob> = {}) {
  await store.putJob(job(patch));
  await store.putRows(rows);
  expect(await startWriting(store, 'job1')).toBe(true);
}

const statuses = async () => (await store.getRows('job1')).map((r) => `${r.rowId}:${r.status}`);

describe('runWriteStep', () => {
  it('stops after the test batch, then resumes on confirmation', async () => {
    const dest = fakeDestination();
    await setup([row(1, 3.5, 'a'), row(2, 4, 'b'), row(3, 2.5, 'c')]);

    expect(await runUntilStopped('job1', { store, destination: dest.adapter, ctx: ctx() })).toBe('awaiting_confirmation');
    expect(dest.writes).toEqual([
      ['a', 7],
      ['b', 8],
    ]);

    await confirmTestBatch(store, 'job1');
    expect(await runUntilStopped('job1', { store, destination: dest.adapter, ctx: ctx() })).toBe('done');
    expect(dest.writes).toHaveLength(3);
    expect((await store.getRows('job1')).every((r) => r.outcome?.verified)).toBe(true);
  });

  it('never overwrites an existing rating by default', async () => {
    const dest = fakeDestination({ a: 5 });
    await setup([row(1, 3.5, 'a', 5)], { testBatchConfirmed: true });
    expect(await runUntilStopped('job1', { store, destination: dest.adapter, ctx: ctx() })).toBe('done');
    expect(dest.writes).toEqual([]);
    expect(dest.remote.get('a')).toBe(5);
  });

  it('skips a row if a rating appeared since the preview', async () => {
    const dest = fakeDestination();
    await setup([row(1, 3.5, 'a')], { testBatchConfirmed: true });
    dest.remote.set('a', 3); // changed by hand between the preview and the write
    await runUntilStopped('job1', { store, destination: dest.adapter, ctx: ctx() });
    expect(dest.writes).toEqual([]);
    expect(await statuses()).toEqual(['ac-1:skipped']);
  });

  it('does not write again after the browser closed if the rating was saved', async () => {
    const dest = fakeDestination();
    await setup([row(1, 3.5, 'a'), row(2, 4, 'b')], { testBatchConfirmed: true });
    // State left by a cut right after sending: the rating is on the site, the row is in_flight.
    dest.remote.set('a', 7);
    await store.putRows([{ ...(await store.getRow('job1', 'ac-1'))!, status: 'in_flight', attempts: 1 }]);

    // Resume with a new connection to the same database, as after a restart.
    const reopened = await openJobStore(`test-${dbCounter}`);
    expect(await runUntilStopped('job1', { store: reopened, destination: dest.adapter, ctx: ctx() })).toBe('done');
    expect(dest.writes).toEqual([['b', 8]]);
    expect((await reopened.getRow('job1', 'ac-1'))?.outcome?.message).toEqual(msg('outcome.verifiedOnResume'));
  });

  it('checks before concluding failure when the error comes after sending', async () => {
    const dest = fakeDestination();
    await setup([row(1, 3.5, 'a')], { testBatchConfirmed: true });
    dest.crashAfterNextWrite();
    await runWriteStep('job1', { store, destination: dest.adapter, ctx: ctx() });
    expect(await store.getRow('job1', 'ac-1')).toMatchObject({ status: 'done', outcome: { verified: true } });
    expect(dest.writes).toEqual([['a', 7]]);
  });

  it('retries after an interruption if the rating was not saved', async () => {
    const dest = fakeDestination();
    await setup([row(1, 3.5, 'a')], { testBatchConfirmed: true });
    await store.putRows([{ ...(await store.getRow('job1', 'ac-1'))!, status: 'in_flight', attempts: 1 }]);

    expect(await runUntilStopped('job1', { store, destination: dest.adapter, ctx: ctx() })).toBe('done');
    expect(dest.writes).toEqual([['a', 7]]);
    expect((await store.getRow('job1', 'ac-1'))?.attempts).toBe(2);
  });

  it('pauses on a block, then resumes without duplicates', async () => {
    const dest = fakeDestination();
    await setup([row(1, 3.5, 'a'), row(2, 4, 'b')], { testBatchConfirmed: true });
    dest.failNextWrite(new PauseError('blocked', raw('Cloudflare check'), { reason: 'challenge' }));

    expect(await runUntilStopped('job1', { store, destination: dest.adapter, ctx: ctx() })).toBe('paused');
    expect((await store.getJob('job1'))?.pause).toMatchObject({ kind: 'blocked' });
    expect(await statuses()).toEqual(['ac-1:in_flight', 'ac-2:pending']);

    await resume(store, 'job1');
    expect(await runUntilStopped('job1', { store, destination: dest.adapter, ctx: ctx() })).toBe('done');
    expect(dest.writes).toEqual([
      ['a', 7],
      ['b', 8],
    ]);
  });

  it('marks as failed a write not confirmed on read-back', async () => {
    const dest = fakeDestination();
    await setup([row(1, 3.5, 'a')], { testBatchConfirmed: true });
    dest.dropNextWrite();
    await runUntilStopped('job1', { store, destination: dest.adapter, ctx: ctx() });
    const r = await store.getRow('job1', 'ac-1');
    expect(r).toMatchObject({ status: 'failed', outcome: { verified: false } });
    expect(render(r?.outcome?.message, 'fr')).toContain('non confirmée');
  });

  it('marks an HTTP error as failed without stopping the job', async () => {
    const dest = fakeDestination();
    await setup([row(1, 3.5, 'a'), row(2, 4, 'b')], { testBatchConfirmed: true });
    dest.failNextWrite(new HttpError(400, raw('request refused')));
    expect(await runUntilStopped('job1', { store, destination: dest.adapter, ctx: ctx() })).toBe('done');
    expect(await statuses()).toEqual(['ac-1:failed', 'ac-2:done']);
  });

  it('finishes a legacy dry-run job without writing anything', async () => {
    const dest = fakeDestination();
    await setup([row(1, 3.5, 'a'), row(2, 4, 'b')], { dryRun: true, testBatchConfirmed: true, backupSavedAt: undefined });
    expect(await runUntilStopped('job1', { store, destination: dest.adapter, ctx: ctx() })).toBe('done');
    expect(dest.writes).toEqual([]);
    expect((await store.getRows('job1')).every((r) => r.outcome?.simulated)).toBe(true);
  });
});

describe('startWriting', () => {
  it('refuses to write without a prior backup', async () => {
    await store.putJob(job({ backupSavedAt: undefined }));
    expect(await startWriting(store, 'job1')).toBe(false);
  });
});

describe('planRow', () => {
  const plan = (r: JobRow, conflictPolicy: 'keep' | 'overwrite' = 'keep') =>
    planRow({ row: r, destinationScale: DEST_SCALE, rounding: 'nearest', conflictPolicy });

  it('does not select a match to check until it is approved', () => {
    const r = row(1, 3.5, 'a');
    const review = { ...r, match: { ...r.match!, confidence: 'review' as const } };
    expect(plan(review)).toMatchObject({ action: 'skip_review', selected: false });
    expect(plan({ ...review, match: { ...review.match, confirmedByUser: true } })).toMatchObject({
      action: 'create',
      selected: true,
    });
  });

  it('tells apart identical rating, kept conflict and explicit overwrite', () => {
    expect(plan(row(1, 3.5, 'a', 7))).toMatchObject({ action: 'skip_identical', selected: false });
    expect(plan(row(1, 3.5, 'a', 5))).toMatchObject({ action: 'skip_conflict', selected: false });
    expect(plan(row(1, 3.5, 'a', 5), 'overwrite')).toMatchObject({ action: 'overwrite', selected: true });
  });
});
