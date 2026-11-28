import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Brief } from '../shared/types.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FILE_RE = /^brief-(\d{4}-\d{2}-\d{2})\.json$/;

export interface BriefCache {
  read(date: string): Brief | null;
  /** Most recent cached brief (by date), or null. */
  latest(): Brief | null;
  /** Atomic: temp file in the same directory, then rename. */
  write(brief: Brief): void;
}

function isBrief(v: unknown, date?: string): v is Brief {
  const b = v as Brief;
  return (
    typeof b === 'object' &&
    b !== null &&
    typeof b.date === 'string' &&
    DATE_RE.test(b.date) &&
    (date === undefined || b.date === date) &&
    typeof b.generatedAt === 'string' &&
    typeof b.formulaVersion === 'string' &&
    Array.isArray(b.items) &&
    Array.isArray(b.top) &&
    Array.isArray(b.statuses)
  );
}

/** File-backed cache: one `brief-YYYY-MM-DD.json` per UTC date. Corrupt files are treated as missing. */
export function createFileCache(dir: string): BriefCache {
  let counter = 0;
  const pathFor = (date: string) => {
    if (!DATE_RE.test(date)) throw new Error(`Invalid brief date: ${date}`);
    return join(dir, `brief-${date}.json`);
  };
  const read = (date: string): Brief | null => {
    const file = pathFor(date); // throws on an invalid date (path safety)
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      return isBrief(parsed, date) ? parsed : null;
    } catch {
      return null;
    }
  };
  return {
    read,
    latest() {
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        return null;
      }
      const dates = names.map((n) => FILE_RE.exec(n)?.[1]).filter((d): d is string => !!d).sort().reverse();
      for (const d of dates) {
        const b = read(d);
        if (b) return b;
      }
      return null;
    },
    write(brief) {
      const target = pathFor(brief.date);
      mkdirSync(dir, { recursive: true });
      const tmp = `${target}.tmp-${process.pid}-${++counter}`;
      try {
        writeFileSync(tmp, JSON.stringify(brief, null, 2) + '\n', 'utf8');
        renameSync(tmp, target);
      } catch (e) {
        rmSync(tmp, { force: true });
        throw e;
      }
    },
  };
}
