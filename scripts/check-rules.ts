// Repo rules check (task 10): no keys/tokens/secrets, no env secrets, and .kiro/ is committed, not ignored.
// Run: npm run check:rules   (add --history to also scan every past commit)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface Finding {
  file: string;
  line: number;
  rule: string;
  excerpt: string;
}

const SECRET_RULES: { rule: string; re: RegExp }[] = [
  { rule: 'AWS access key id', re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { rule: 'GitHub token', re: /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/ },
  { rule: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { rule: 'Slack token', re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { rule: 'Private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { rule: 'JWT', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { rule: 'Bearer token', re: /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/ },
  { rule: 'Credentials in URL', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@'"]+:[^\s/@'"]+@[^\s/'"]+/i },
  { rule: 'API key in query string', re: /[?&](api[_-]?key|key|token|access_token|apikey)=[A-Za-z0-9_-]{16,}/i },
  { rule: 'Hard-coded secret assignment', re: /\b(api[_-]?key|secret|token|passwd|password|client[_-]?secret)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i },
];

const SECRET_ENV_NAME = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i;
const TEXT_EXT = /\.(ts|js|mjs|cjs|json|md|html|css|xml|atom|yml|yaml|txt|toml|gitignore)$|(^|\/)(\.gitignore|LICENSE)$/;

/** Scans one file's text for secret-looking content. */
export function scanText(file: string, text: string): Finding[] {
  const out: Finding[] = [];
  text.split('\n').forEach((line, i) => {
    for (const { rule, re } of SECRET_RULES) {
      if (re.test(line)) out.push({ file, line: i + 1, rule, excerpt: line.trim().slice(0, 80) });
    }
  });
  return out;
}

/** Flags reads of secret-named environment variables and Authorization headers in application code. */
export function scanCode(file: string, text: string): Finding[] {
  const out: Finding[] = [];
  text.split('\n').forEach((line, i) => {
    const add = (rule: string) => out.push({ file, line: i + 1, rule, excerpt: line.trim().slice(0, 80) });
    for (const m of line.matchAll(/\b(?:process\.)?env\.([A-Za-z0-9_]+)|\benv\[['"]([A-Za-z0-9_]+)['"]\]/g)) {
      const name = m[1] ?? m[2] ?? '';
      if (SECRET_ENV_NAME.test(name)) add(`Secret-named environment variable: ${name}`);
    }
    if (/['"]authorization['"]\s*:/i.test(line) || /\.set\(\s*['"]authorization['"]/i.test(line)) add('Authorization header in application code');
  });
  return out;
}

/** Returns problems when .gitignore would ignore .kiro/ (any common spelling). */
export function gitignoreProblems(gitignore: string): string[] {
  const problems: string[] = [];
  for (const raw of gitignore.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const norm = line.replace(/^\*\*\//, '').replace(/^\//, '');
    if (/^\.kiro(\/(\*\*?|\*)?)?$/.test(norm) || /^\.k(\*|iro\*)$/.test(norm) || norm === '.*' || norm === '.*/' || norm === '*' || norm === '/*') {
      problems.push(`.gitignore line "${line}" would ignore .kiro/`);
    }
  }
  if (!gitignore.split('\n').some((l) => l.trim() === '.env')) problems.push('.gitignore should list .env');
  return problems;
}

const REQUIRED = [
  '.kiro/specs/frankenfeed/requirements.md',
  '.kiro/specs/frankenfeed/design.md',
  '.kiro/specs/frankenfeed/tasks.md',
  '.kiro/steering/product.md',
  '.kiro/steering/tech.md',
  '.kiro/steering/structure.md',
];

function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

export interface CheckResult {
  findings: Finding[];
  problems: string[];
  filesScanned: number;
}

export function runChecks(root: string, opts: { history?: boolean } = {}): CheckResult {
  const findings: Finding[] = [];
  const problems: string[] = [];

  // .kiro/ must exist and must not be ignored (checked with git itself, plus the .gitignore text).
  const gi = join(root, '.gitignore');
  problems.push(...gitignoreProblems(existsSync(gi) ? readFileSync(gi, 'utf8') : ''));
  for (const f of REQUIRED) {
    if (!existsSync(join(root, f))) problems.push(`Missing ${f}`);
    else {
      try {
        git(root, ['check-ignore', '-q', f]);
        problems.push(`${f} is gitignored`); // exit 0 means ignored
      } catch {
        // exit 1: not ignored (good)
      }
    }
  }

  // Files git knows about or would add (tracked + untracked, minus ignored).
  const files = git(root, ['ls-files', '-co', '--exclude-standard']).split('\n').filter(Boolean);
  let scanned = 0;
  for (const f of files) {
    if (/(^|\/)\.env(\.|$)/.test(f) && !/\.env\.example$/.test(f)) problems.push(`Environment file would be committed: ${f}`);
    const full = join(root, f);
    if (!existsSync(full) || !statSync(full).isFile() || !TEXT_EXT.test(f) || statSync(full).size > 2_000_000) continue;
    const text = readFileSync(full, 'utf8');
    scanned++;
    const lines = text.split('\n');
    // Test files may mark a line holding an obviously fake credential with `scan-ignore`. Nothing else may.
    const allowed = (x: Finding) => f.startsWith('test/') && (lines[x.line - 1] ?? '').includes('scan-ignore');
    findings.push(...scanText(f, text).filter((x) => !allowed(x)));
    if (/^(src|scripts)\//.test(f) && f.endsWith('.ts')) findings.push(...scanCode(f, text));
  }

  if (opts.history) {
    const log = git(root, ['log', '--all', '-p', '--no-color', '--format=commit %H']);
    let commit = '';
    let file = '';
    let n = 0;
    for (const line of log.split('\n')) {
      if (line.startsWith('commit ')) commit = line.slice(7, 15);
      else if (line.startsWith('+++ ')) file = line.slice(6);
      else if (line.startsWith('+')) {
        n++;
        // Test fixtures hold deliberately fake credentials (see scan-ignore above); history only checks everything else.
        if (file.startsWith('test/')) continue;
        for (const f of scanText(`history:${commit}:${file}`, line.slice(1))) findings.push({ ...f, line: n });
      }
    }
  }
  return { findings, problems, filesScanned: scanned };
}

function main(): void {
  const result = runChecks(process.cwd(), { history: process.argv.includes('--history') });
  for (const p of result.problems) console.error(`PROBLEM: ${p}`);
  for (const f of result.findings) console.error(`FINDING: ${f.file}:${f.line} [${f.rule}] ${f.excerpt}`);
  console.log(`Scanned ${result.filesScanned} files: ${result.findings.length} findings, ${result.problems.length} problems.`);
  if (result.findings.length || result.problems.length) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
