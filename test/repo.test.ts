import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

describe('repo rules', () => {
  it('keeps .kiro/ tracked (not gitignored)', () => {
    const lines = readFileSync('.gitignore', 'utf8').split('\n').map((l) => l.trim());
    expect(lines.filter((l) => /^\/?\.kiro\/?\*?$/.test(l))).toHaveLength(0);
    expect(existsSync('.kiro/specs/frankenfeed/tasks.md')).toBe(true);
  });
});
