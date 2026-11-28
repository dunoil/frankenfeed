import { describe, it, expect } from 'vitest';
import { loadProfile, validateProfile, loadScoringConfig, validateScoringConfig } from '../src/server/config.ts';

describe('profile loader', () => {
  it('loads the example profile without warnings', () => {
    const { profile, warnings } = loadProfile('config/subscriptions.example.json');
    expect(warnings).toEqual([]);
    expect(profile.rss.length).toBeGreaterThan(0);
    expect(profile.youtube).toHaveLength(5);
    expect(profile.youtube.map((y) => y.channelId)).toContain('UC29ju8bIPH5as8OGnQzwJyA');
    expect(profile.rss.map((r) => r.name)).toContain('Cloudflare Blog');
    expect(profile.github.repos).toContain('nodejs/node');
    expect(profile.hn).toEqual({ enabled: true, limit: 60 });
  });

  it('skips malformed entries and reports them', () => {
    const { profile, warnings } = validateProfile({
      rss: [{ url: 'ftp://x.example/feed' }, { url: 'not a url' }, { url: 'https://u:p@x.example/f' }, { url: 'https://ok.example/feed', weight: 3 }, {}], // scan-ignore: fake credential used to test the scanner
      github: { repos: ['nodejs/node', 'bad repo', 5], topics: ['Rust', 'bad topic!'] },
      youtube: [{ channelId: 'short' }, { channelId: 'UCsBjURrPoezykLs9EqgamOA' }],
      hn: { limit: 500 },
      interests: [{ keyword: '  Rust ' }, { keyword: '' }, { keyword: 'x', weight: 99 }],
      sourceWeights: { hn: 0.5, bogus: 1, rss: 2 },
    });
    expect(profile.rss).toEqual([{ url: 'https://ok.example/feed' }]);
    expect(profile.github).toEqual({ repos: ['nodejs/node'], topics: ['rust'] });
    expect(profile.youtube).toEqual([{ channelId: 'UCsBjURrPoezykLs9EqgamOA' }]);
    expect(profile.hn.limit).toBe(60);
    expect(profile.interests.map((i) => i.keyword)).toEqual(['rust', 'x']);
    expect(profile.sourceWeights).toEqual({ hn: 0.5 });
    expect(warnings.length).toBeGreaterThan(8);
  });

  it('applies defaults to an empty profile and rejects a non-object', () => {
    expect(validateProfile({}).profile.hn).toEqual({ enabled: true, limit: 60 });
    expect(() => validateProfile([])).toThrow('JSON object');
  });
});

describe('scoring config', () => {
  it('matches the fixed spec formula', () => {
    const c = loadScoringConfig('src/server/scoring/scoring.config.json');
    expect(c.formulaVersion).toBe('1.1.0');
    expect(c.weights).toEqual({ recency: 0.35, sourceWeight: 0.15, interest: 0.3, velocity: 0.2 });
    expect(c.recencyHalfLifeHours).toBe(12);
    expect(c.defaultSourceWeights).toEqual({ rss: 0.7, github: 0.8, youtube: 0.6, hn: 0.7 });
  });

  it('rejects weights that do not sum to 1', () => {
    const c = JSON.parse(JSON.stringify(loadScoringConfig('src/server/scoring/scoring.config.json')));
    c.weights.recency = 0.5;
    expect(() => validateScoringConfig(c)).toThrow('sum to 1');
  });
});
