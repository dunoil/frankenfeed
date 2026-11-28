import type { Http } from '../http.ts';
import type { Profile, RawItem, SourceStatus, SourceType } from '../../shared/types.ts';

export interface SourceContext {
  now: Date;
  http: Http;
  /** Only items published within this many hours are kept. Default 48. */
  windowHours?: number;
  /** Maximum YouTube transcript fetch attempts per run. Default 10. */
  maxTranscripts?: number;
}

export interface SourceResult {
  items: RawItem[];
  status: SourceStatus;
}

export interface SourceAdapter {
  type: SourceType;
  fetch(profile: Profile, ctx: SourceContext): Promise<SourceResult>;
}

export const DEFAULT_WINDOW_HOURS = 48;
/** Items dated more than this far in the future are treated as bad data. */
export const FUTURE_SKEW_MS = 60 * 60 * 1000;

export function inWindow(iso: string, ctx: SourceContext): boolean {
  const t = Date.parse(iso);
  const now = ctx.now.getTime();
  const cutoff = now - (ctx.windowHours ?? DEFAULT_WINDOW_HOURS) * 3_600_000;
  return t >= cutoff && t <= now + FUTURE_SKEW_MS;
}

export function stateFrom(attempted: number, failed: number, degraded = false): SourceStatus['state'] {
  if (attempted > 0 && failed >= attempted) return 'failed';
  return failed > 0 || degraded ? 'degraded' : 'ok';
}

export const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
