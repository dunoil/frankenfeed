/** Milliseconds until the next occurrence of `hourUtc`:00 UTC strictly after `now`. */
export function msUntilNextRun(now: Date, hourUtc: number): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc, 0, 0, 0);
  const t = next > now.getTime() ? next : next + 86_400_000;
  return t - now.getTime();
}

export interface ScheduleDeps {
  now: () => Date;
  run: () => Promise<unknown>;
  hourUtc: number;
  onError?: (e: unknown) => void;
  /** Injected for tests. Defaults to an unref'd setTimeout. */
  setTimer?: (fn: () => void, ms: number) => unknown;
}

/** Runs `run` every day at `hourUtc`:00 UTC. A failing run is reported and the next day is still scheduled. Returns a stop function. */
export function scheduleDaily(deps: ScheduleDeps): () => void {
  let stopped = false;
  let handle: unknown;
  const setTimer =
    deps.setTimer ??
    ((fn, ms) => {
      const t = setTimeout(fn, ms);
      t.unref?.();
      return t;
    });
  const arm = () => {
    if (stopped) return;
    handle = setTimer(async () => {
      try {
        await deps.run();
      } catch (e) {
        deps.onError?.(e);
      }
      arm();
    }, msUntilNextRun(deps.now(), deps.hourUtc));
  };
  arm();
  return () => {
    stopped = true;
    if (handle && typeof (handle as { [k: string]: unknown }).unref === 'function') clearTimeout(handle as NodeJS.Timeout);
  };
}
