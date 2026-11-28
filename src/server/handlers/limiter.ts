export const REFRESH_INTERVAL_MS = 10 * 60 * 1000;

export type LimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** At most one refresh per interval. Any attempt counts, so a failing refresh cannot be hammered. */
export interface RefreshLimiter {
  /**
   * Checks and, when allowed, records the attempt. `externalLastMs` is the time of a refresh made elsewhere
   * (for example the generation time of today's cached brief).
   */
  tryAcquire(externalLastMs?: number): LimitResult;
}

export function createRefreshLimiter(now: () => Date, intervalMs = REFRESH_INTERVAL_MS): RefreshLimiter {
  let last = Number.NEGATIVE_INFINITY;
  return {
    tryAcquire(externalLastMs = Number.NEGATIVE_INFINITY) {
      const t = now().getTime();
      const since = Math.max(last, externalLastMs);
      const wait = since + intervalMs - t;
      if (wait > 0) return { allowed: false, retryAfterSeconds: Math.ceil(wait / 1000) };
      last = t;
      return { allowed: true };
    },
  };
}
