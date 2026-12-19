import { describe, expect, it } from 'vitest';
import { detectBlock } from './block';

describe('detectBlock', () => {
  it('recognizes the cf-mitigated header', () => {
    expect(detectBlock({ status: 403, headers: { 'CF-Mitigated': 'challenge' }, body: '' }, true)).toBe('challenge');
  });

  it('recognizes a CAPTCHA in an HTML page', () => {
    const body = '<html><div class="g-recaptcha"></div></html>';
    expect(detectBlock({ status: 200, headers: { 'content-type': 'text/html' }, body }, true)).toBe('captcha');
  });

  it('treats an HTML 403 as a block when JSON is expected', () => {
    expect(detectBlock({ status: 403, headers: { 'content-type': 'text/html' }, body: '<html>Forbidden</html>' }, true)).toBe(
      'forbidden',
    );
  });

  it('ignores a normal JSON response, even an error', () => {
    expect(detectBlock({ status: 403, headers: { 'content-type': 'application/json' }, body: '{"errors":[]}' }, true)).toBeNull();
  });

  it('ignores a normal HTML page when HTML is expected', () => {
    expect(detectBlock({ status: 200, headers: { 'content-type': 'text/html' }, body: '<html>Fiche film</html>' }, false)).toBeNull();
  });
});
