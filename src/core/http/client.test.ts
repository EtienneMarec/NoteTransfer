import { describe, expect, it } from 'vitest';
import { HttpError, PauseError } from '../errors';
import { createHttpClient, type Clock, type HostPolicy, type RawResponse, type Transport } from './client';

function fakeClock(random = 0.5) {
  let t = 0;
  const sleeps: number[] = [];
  const clock: Clock = {
    now: () => t,
    random: () => random,
    sleep: async (ms) => {
      sleeps.push(Math.round(ms));
      t += ms;
    },
  };
  return { clock, sleeps, advance: (ms: number) => (t += ms) };
}

const json = (status: number, headers: Record<string, string> = {}): RawResponse => ({
  status,
  headers: { 'content-type': 'application/json', ...headers },
  body: '{}',
});

const policy: HostPolicy = { minDelayMs: 1000, maxDelayMs: 3000, maxAttempts: 4, backoffBaseMs: 1000, backoffMaxMs: 8000 };
const signal = new AbortController().signal;

function scripted(responses: Array<RawResponse | Error>) {
  const calls: string[] = [];
  const transport: Transport = async (req) => {
    calls.push(req.url);
    const next = responses.shift();
    if (!next) throw new Error('no more responses expected');
    if (next instanceof Error) throw next;
    return next;
  };
  return { transport, calls };
}

describe('createHttpClient', () => {
  it('spaces requests to the same host by a random delay', async () => {
    const { clock, sleeps } = fakeClock(0.5);
    const { transport } = scripted([json(200), json(200), json(200)]);
    const http = createHttpClient({ transport, clock, policyFor: () => policy });
    await http.request({ url: 'https://a.test/1' }, signal);
    await http.request({ url: 'https://a.test/2' }, signal);
    await http.request({ url: 'https://b.test/1' }, signal);
    // 1000 + 0.5 × (3000 − 1000) = 2000 ms before the 2nd request to a.test; no delay for b.test.
    expect(sleeps).toEqual([2000]);
  });

  it('never sends two requests in parallel to the same host', async () => {
    const { clock } = fakeClock();
    let inFlight = 0;
    let maxInFlight = 0;
    const transport: Transport = async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      inFlight--;
      return json(200);
    };
    const http = createHttpClient({ transport, clock, policyFor: () => policy });
    await Promise.all([1, 2, 3].map((i) => http.request({ url: `https://a.test/${i}` }, signal)));
    expect(maxInFlight).toBe(1);
  });

  it('retries on 429 and honors Retry-After', async () => {
    const { clock, sleeps } = fakeClock(0.5);
    const { transport, calls } = scripted([json(429, { 'Retry-After': '30' }), json(200)]);
    const http = createHttpClient({ transport, clock, policyFor: () => policy });
    const res = await http.request({ url: 'https://a.test/x' }, signal);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(sleeps[0]).toBe(30_000);
  });

  it('backs off progressively, then pauses if errors persist', async () => {
    const { clock, sleeps } = fakeClock(0.5);
    const { transport, calls } = scripted([json(503), new TypeError('Failed to fetch'), json(502), json(503)]);
    const http = createHttpClient({ transport, clock, policyFor: () => ({ ...policy, minDelayMs: 0, maxDelayMs: 0 }) });
    const err = await http.request({ url: 'https://a.test/x' }, signal).catch((e) => e);
    expect(err).toBeInstanceOf(PauseError);
    expect(err.kind).toBe('network');
    expect(calls).toHaveLength(4);
    // neutral jitter (random = 0.5): 1000, 2000, 4000.
    expect(sleeps).toEqual([1000, 2000, 4000]);
  });

  it('reports rate_limited when the last failure is a 429', async () => {
    const { clock } = fakeClock();
    const { transport } = scripted([json(429), json(429), json(429), json(429)]);
    const http = createHttpClient({ transport, clock, policyFor: () => policy });
    await expect(http.request({ url: 'https://a.test/x' }, signal)).rejects.toMatchObject({ kind: 'rate_limited' });
  });

  it('pauses at once on a challenge page, without retrying', async () => {
    const { clock } = fakeClock();
    const challenge: RawResponse = {
      status: 403,
      headers: { 'content-type': 'text/html' },
      body: '<!DOCTYPE html><title>Just a moment...</title><script src="/cdn-cgi/challenge-platform/x.js"></script>',
    };
    const { transport, calls } = scripted([challenge]);
    const http = createHttpClient({ transport, clock, policyFor: () => policy });
    await expect(http.request({ url: 'https://a.test/x' }, signal)).rejects.toMatchObject({
      kind: 'blocked',
      detail: { reason: 'challenge' },
    });
    expect(calls).toHaveLength(1);
  });

  it('throws HttpError without retrying on a 404', async () => {
    const { clock } = fakeClock();
    const { transport, calls } = scripted([json(404)]);
    const http = createHttpClient({ transport, clock, policyFor: () => policy });
    await expect(http.request({ url: 'https://a.test/x' }, signal)).rejects.toBeInstanceOf(HttpError);
    expect(calls).toHaveLength(1);
  });

  it('a failed request does not block the host queue', async () => {
    const { clock } = fakeClock();
    const { transport } = scripted([json(404), json(200)]);
    const http = createHttpClient({ transport, clock, policyFor: () => policy });
    await http.request({ url: 'https://a.test/1' }, signal).catch(() => undefined);
    await expect(http.request({ url: 'https://a.test/2' }, signal)).resolves.toMatchObject({ status: 200 });
  });
});
