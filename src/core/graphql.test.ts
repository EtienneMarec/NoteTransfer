import { describe, expect, it } from 'vitest';
import type { AdapterContext } from './adapter';
import { HttpError, PauseError } from './errors';
import { gql, isoDurationToMinutes } from './graphql';
import { raw } from './i18n';
import type { RawResponse } from './http/client';
import { silentLogger } from './log';

const ctxWith = (respond: () => RawResponse | never): AdapterContext => ({
  http: { request: async () => respond() },
  settings: {},
  signal: new AbortController().signal,
  log: silentLogger,
});
const json = (status: number, body: unknown): RawResponse => ({ status, headers: {}, body: JSON.stringify(body) });

describe('gql', () => {
  it('renvoie data', async () => {
    await expect(gql(ctxWith(() => json(200, { data: { a: 1 } })), 'https://x.test/', '{a}')).resolves.toEqual({ a: 1 });
  });

  it('pauses as "adapter outdated" on GRAPHQL_VALIDATION_FAILED, even with status 400', async () => {
    const body = { errors: [{ message: 'Cannot query field "x"', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] };
    const ctx = ctxWith(() => {
      throw new HttpError(400, raw('x'), JSON.stringify(body));
    });
    await expect(gql(ctx, 'https://x.test/', '{x}')).rejects.toMatchObject({ kind: 'adapter_outdated' });
  });

  it('pauses as "signed out" on UNAUTHENTICATED or 401', async () => {
    const unauth = { errors: [{ message: 'no', extensions: { code: 'UNAUTHENTICATED' } }] };
    await expect(gql(ctxWith(() => json(200, unauth)), 'https://x.test/', '{x}')).rejects.toMatchObject({ kind: 'signed_out' });
    const ctx401 = ctxWith(() => {
      throw new HttpError(401, raw('x'), '');
    });
    await expect(gql(ctx401, 'https://x.test/', '{x}')).rejects.toBeInstanceOf(PauseError);
  });

  it('throws a plain error for a business GraphQL error', async () => {
    const err = (await gql(ctxWith(() => json(200, { errors: [{ message: 'Produit introuvable' }] })), 'https://x.test/', '{x}').catch(
      (e: unknown) => e,
    )) as Error;
    expect(err).not.toBeInstanceOf(PauseError);
    expect(err.message).toBe('Produit introuvable');
  });

  it('pauses when the response is not JSON', async () => {
    const ctx = ctxWith(() => ({ status: 200, headers: {}, body: 'oops' }));
    await expect(gql(ctx, 'https://x.test/', '{x}')).rejects.toMatchObject({ kind: 'adapter_outdated' });
  });
});

describe('isoDurationToMinutes', () => {
  it('converts AlloCiné durations', () => {
    expect(isoDurationToMinutes('PT1H30M0S')).toBe(90);
    expect(isoDurationToMinutes('PT2H20M0S')).toBe(140);
    expect(isoDurationToMinutes('PT01H35M00S')).toBe(95);
    expect(isoDurationToMinutes('PT0S')).toBeUndefined();
    expect(isoDurationToMinutes('n/a')).toBeUndefined();
    expect(isoDurationToMinutes(null)).toBeUndefined();
  });
});
