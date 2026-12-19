import type { BlockReason } from './adapter';
import { render, type Msg } from './i18n';

/** Error that must pause the transfer (rather than fail a single row). */
export class PauseError extends Error {
  constructor(
    readonly kind: 'blocked' | 'rate_limited' | 'network' | 'adapter_outdated' | 'signed_out',
    readonly msg: Msg,
    readonly detail?: { reason?: BlockReason; url?: string },
  ) {
    super(render(msg, 'fr'));
    this.name = 'PauseError';
  }
}

/** HTTP error that a retry cannot fix (4xx other than 429). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly msg: Msg,
    readonly body?: string,
  ) {
    super(render(msg, 'fr'));
    this.name = 'HttpError';
  }
}

export function isAbortError(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}
