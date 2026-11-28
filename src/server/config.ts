import { readFileSync } from 'node:fs';
import type { Profile, SourceType } from '../shared/types.ts';

const SOURCE_TYPES: SourceType[] = ['rss', 'github', 'youtube', 'hn'];
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const TOPIC_RE = /^[a-z0-9][a-z0-9-]{0,49}$/;
const CHANNEL_RE = /^UC[A-Za-z0-9_-]{22}$/;

export interface ProfileResult {
  profile: Profile;
  /** One message per skipped or corrected entry (R1.4). */
  warnings: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const unit = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

/** Validates a raw profile. Malformed entries are skipped with a warning; a non-object root throws. */
export function validateProfile(raw: unknown): ProfileResult {
  if (!isObj(raw)) throw new Error('Profile must be a JSON object');
  const warnings: string[] = [];
  const profile: Profile = {
    rss: [],
    github: { repos: [], topics: [] },
    youtube: [],
    hn: { enabled: true, limit: 60 },
    interests: [],
  };

  const list = (key: string, v: unknown): unknown[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v)) {
      warnings.push(`${key}: expected an array, ignored`);
      return [];
    }
    return v;
  };

  list('rss', raw.rss).forEach((e, i) => {
    if (!isObj(e) || typeof e.url !== 'string') return void warnings.push(`rss[${i}]: missing url, skipped`);
    let u: URL;
    try {
      u = new URL(e.url);
    } catch {
      return void warnings.push(`rss[${i}]: invalid url, skipped`);
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return void warnings.push(`rss[${i}]: url must be http(s), skipped`);
    if (u.username || u.password) return void warnings.push(`rss[${i}]: url must not contain credentials, skipped`);
    const entry: Profile['rss'][number] = { url: u.toString() };
    if (typeof e.name === 'string' && e.name.trim()) entry.name = e.name.trim();
    if (e.weight !== undefined) {
      if (unit(e.weight)) entry.weight = e.weight;
      else warnings.push(`rss[${i}]: weight must be between 0 and 1, ignored`);
    }
    profile.rss.push(entry);
  });

  if (raw.github !== undefined && !isObj(raw.github)) warnings.push('github: expected an object, ignored');
  const gh = isObj(raw.github) ? raw.github : {};
  list('github.repos', gh.repos).forEach((r, i) => {
    if (typeof r === 'string' && REPO_RE.test(r.trim())) profile.github.repos.push(r.trim());
    else warnings.push(`github.repos[${i}]: expected "owner/repo", skipped`);
  });
  list('github.topics', gh.topics).forEach((t, i) => {
    const topic = typeof t === 'string' ? t.trim().toLowerCase() : '';
    if (TOPIC_RE.test(topic)) profile.github.topics.push(topic);
    else warnings.push(`github.topics[${i}]: invalid topic, skipped`);
  });

  list('youtube', raw.youtube).forEach((e, i) => {
    if (!isObj(e) || typeof e.channelId !== 'string' || !CHANNEL_RE.test(e.channelId.trim()))
      return void warnings.push(`youtube[${i}]: invalid channelId (expected UC + 22 chars), skipped`);
    const entry: Profile['youtube'][number] = { channelId: e.channelId.trim() };
    if (typeof e.name === 'string' && e.name.trim()) entry.name = e.name.trim();
    profile.youtube.push(entry);
  });

  if (raw.hn !== undefined) {
    if (!isObj(raw.hn)) warnings.push('hn: expected an object, ignored');
    else {
      if (typeof raw.hn.enabled === 'boolean') profile.hn.enabled = raw.hn.enabled;
      else if (raw.hn.enabled !== undefined) warnings.push('hn.enabled: expected boolean, ignored');
      if (raw.hn.limit !== undefined) {
        const l = raw.hn.limit;
        if (typeof l === 'number' && Number.isInteger(l) && l >= 1 && l <= 100) profile.hn.limit = l;
        else warnings.push('hn.limit: expected integer 1-100, using 60');
      }
    }
  }

  list('interests', raw.interests).forEach((e, i) => {
    const kw = isObj(e) && typeof e.keyword === 'string' ? e.keyword.trim().toLowerCase() : '';
    if (!kw || kw.length > 64) return void warnings.push(`interests[${i}]: invalid keyword, skipped`);
    const entry: Profile['interests'][number] = { keyword: kw };
    if (isObj(e) && e.weight !== undefined) {
      if (typeof e.weight === 'number' && Number.isFinite(e.weight) && e.weight >= 0 && e.weight <= 5) entry.weight = e.weight;
      else warnings.push(`interests[${i}]: weight must be between 0 and 5, ignored`);
    }
    profile.interests.push(entry);
  });

  if (raw.sourceWeights !== undefined) {
    if (!isObj(raw.sourceWeights)) warnings.push('sourceWeights: expected an object, ignored');
    else {
      const sw: Partial<Record<SourceType, number>> = {};
      for (const [k, v] of Object.entries(raw.sourceWeights)) {
        if ((SOURCE_TYPES as string[]).includes(k) && unit(v)) sw[k as SourceType] = v;
        else warnings.push(`sourceWeights.${k}: invalid, ignored`);
      }
      profile.sourceWeights = sw;
    }
  }

  return { profile, warnings };
}

export function loadProfile(path: string): ProfileResult {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Error(`Cannot read profile ${path}: ${(e as Error).message}`);
  }
  return validateProfile(raw);
}

export interface ScoringConfig {
  formulaVersion: string;
  weights: { recency: number; sourceWeight: number; interest: number; velocity: number };
  recencyHalfLifeHours: number;
  windowHours: number;
  defaultSourceWeights: Record<SourceType, number>;
  interest: { saturation: number; summaryMatchFactor: number };
  velocity: { saturationRatePerHour: number; hnCommentWeight: number; githubSaturationStars: number };
}

const pos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

export function validateScoringConfig(raw: unknown): ScoringConfig {
  if (!isObj(raw)) throw new Error('scoring config must be an object');
  const c = raw as Record<string, any>;
  if (typeof c.formulaVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(c.formulaVersion)) throw new Error('formulaVersion must be semver');
  const w = c.weights;
  const names = ['recency', 'sourceWeight', 'interest', 'velocity'] as const;
  if (!isObj(w) || !names.every((n) => unit(w[n]))) throw new Error('weights must define recency, sourceWeight, interest, velocity in [0,1]');
  const sum = names.reduce((s, n) => s + (w[n] as number), 0);
  if (Math.abs(sum - 1) > 1e-9) throw new Error(`weights must sum to 1 (got ${sum})`);
  if (!pos(c.recencyHalfLifeHours)) throw new Error('recencyHalfLifeHours must be > 0');
  if (!pos(c.windowHours)) throw new Error('windowHours must be > 0');
  if (!isObj(c.defaultSourceWeights) || !SOURCE_TYPES.every((t) => unit((c.defaultSourceWeights as any)[t])))
    throw new Error('defaultSourceWeights must define every source type in [0,1]');
  if (!isObj(c.interest) || !pos(c.interest.saturation) || !unit(c.interest.summaryMatchFactor)) throw new Error('invalid interest settings');
  if (!isObj(c.velocity) || !pos(c.velocity.saturationRatePerHour) || !pos(c.velocity.hnCommentWeight) || !pos(c.velocity.githubSaturationStars)) throw new Error('invalid velocity settings');
  return c as unknown as ScoringConfig;
}

export function loadScoringConfig(path: string): ScoringConfig {
  return validateScoringConfig(JSON.parse(readFileSync(path, 'utf8')));
}
