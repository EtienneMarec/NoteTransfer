import { describe, expect, it } from 'vitest';
import { createLogger, redact, REDACTED, type LogRecord } from './log';

describe('redact', () => {
  it('masks sensitive headers and fields, whatever the case', () => {
    expect(
      redact({
        Authorization: 'Bearer abc',
        cookie: 'sid=1',
        'Set-Cookie': 'x',
        accessToken: 'y',
        client_secret: 'z',
        api_key: 'k',
        title: 'La Haine',
      }),
    ).toEqual({
      Authorization: REDACTED,
      cookie: REDACTED,
      'Set-Cookie': REDACTED,
      accessToken: REDACTED,
      client_secret: REDACTED,
      api_key: REDACTED,
      title: 'La Haine',
    });
  });

  it('masks Headers objects', () => {
    const h = new Headers({ authorization: 'Bearer abc', 'content-type': 'application/json' });
    expect(redact(h)).toEqual({ authorization: REDACTED, 'content-type': 'application/json' });
  });

  it('masks a Bearer token or a JWT inside a string', () => {
    expect(redact('failed with Bearer abc.def')).toBe(`failed with ${REDACTED}`);
    expect(redact('jwt=eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl')).toBe(`jwt=${REDACTED}`);
  });

  it('walks nested structures', () => {
    expect(redact({ req: { headers: [{ Cookie: 'a' }] } })).toEqual({ req: { headers: [{ Cookie: REDACTED }] } });
  });
});

describe('createLogger', () => {
  it('never passes sensitive data to the sink', () => {
    const records: LogRecord[] = [];
    const log = createLogger((r) => records.push(r), () => new Date('2026-01-01T00:00:00Z'));
    log.warn('response 429 (Bearer secret123)', { headers: { authorization: 'Bearer secret123' } });
    expect(JSON.stringify(records)).not.toContain('secret123');
    expect(records[0]).toMatchObject({ level: 'warn', at: '2026-01-01T00:00:00.000Z' });
  });
});
