import { describe, it, expect } from 'vitest';
import { gitignoreProblems, runChecks, scanCode, scanText } from '../scripts/check-rules.ts';

// Fake credentials are assembled at runtime so this file never contains a real-looking secret literally.
const aws = 'AKIA' + 'ABCDEFGHIJKLMNOP';
const gh = 'ghp_' + 'a'.repeat(36);
const google = 'AIza' + 'B'.repeat(35);
const slack = 'xoxb-' + '1234567890-abcdef';
const pem = '-----BEGIN ' + 'RSA PRIVATE KEY-----';

describe('secret scanner', () => {
  it('detects common credential formats', () => {
    const cases: [string, string][] = [
      [`const k = "${aws}";`, 'AWS access key id'],
      [`token: ${gh}`, 'GitHub token'],
      [`https://x.example/api?key=${google}`, 'Google API key'],
      [slack, 'Slack token'],
      [pem, 'Private key block'],
      ['Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123', 'Bearer token'], // scan-ignore: fake credential used to test the scanner
      ['fetch("https://user:hunter2pass@host.example/x")', 'Credentials in URL'], // scan-ignore: fake credential used to test the scanner
      ['https://api.example.com/v1?api_key=abcdef1234567890abcd', 'API key in query string'], // scan-ignore: fake credential used to test the scanner
      ['const password = "correct-horse-battery";', 'Hard-coded secret assignment'], // scan-ignore: fake credential used to test the scanner
      ['{"client_secret": "abcdefgh12345678"}', 'Hard-coded secret assignment'], // scan-ignore: fake credential used to test the scanner
    ];
    for (const [text, rule] of cases) expect(scanText('f.ts', text).map((f) => f.rule)).toContain(rule);
  });

  it('ignores harmless text', () => {
    for (const ok of ['const tokens = (s: string) => s.split(" ");', 'https://example.com/feed?page=2', 'if (u.username || u.password) return;', "expect(ua).not.toMatch(/key|token|secret/i);", 'CONSENT=YES+1']) {
      expect(scanText('f.ts', ok)).toEqual([]);
    }
  });

  it('flags secret-named env reads and Authorization headers in code', () => {
    expect(scanCode('a.ts', 'const k = process.env.GITHUB_TOKEN;')[0]!.rule).toContain('GITHUB_TOKEN');
    expect(scanCode('a.ts', "const k = env['API_KEY'];")[0]!.rule).toContain('API_KEY');
    expect(scanCode('a.ts', "headers: { authorization: 'x' }")).toHaveLength(0); // unquoted key is not matched; quoted form below
    expect(scanCode('a.ts', "headers: { 'Authorization': token }")).toHaveLength(1);
    expect(scanCode('a.ts', 'const p = Number(env.PORT ?? 8787); const h = env.HOST;')).toEqual([]);
  });
});

describe('gitignore check', () => {
  it('rejects every common way of ignoring .kiro/', () => {
    for (const bad of ['.kiro', '.kiro/', '/.kiro', '/.kiro/', '.kiro/*', '.kiro/**', '**/.kiro', '.*', '*', '.k*']) {
      expect(gitignoreProblems(`.env\n${bad}\n`).length).toBeGreaterThan(0);
    }
  });
  it('accepts a normal gitignore and requires .env to be listed', () => {
    expect(gitignoreProblems('node_modules/\n.env\ndata/\n# .kiro/\n!.kiro/\n')).toEqual([]);
    expect(gitignoreProblems('node_modules/\n')).toEqual(['.gitignore should list .env']);
  });
});

describe('this repository', () => {
  it('has no secrets, no env files, and keeps .kiro/ committed and not ignored', () => {
    const r = runChecks('.');
    expect(r.problems).toEqual([]);
    expect(r.findings).toEqual([]);
    expect(r.filesScanned).toBeGreaterThan(40);
  });
});
