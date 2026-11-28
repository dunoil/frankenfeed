import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createFileCache } from './cache.ts';
import { createBriefService } from './brief.ts';
import { loadProfile, loadScoringConfig } from './config.ts';
import { createApiRouter, createDailyHandler } from './handlers/app.ts';
import type { AppContext } from './handlers/app.ts';
import { createRefreshLimiter } from './handlers/limiter.ts';
import { scheduleDaily } from './handlers/schedule.ts';
import { createHttp } from './http.ts';
import { createAppServer } from './server.ts';

// Non-secret settings only. The app needs no keys, tokens or credentials.
const env = process.env;
const port = Number(env.PORT ?? 8787);
const host = env.HOST ?? (env.PORT ? '0.0.0.0' : '127.0.0.1');
const dataDir = resolve(env.FRANKENFEED_DATA_DIR ?? 'data');
const staticDir = resolve(env.FRANKENFEED_STATIC_DIR ?? 'dist/web');
const dailyHour = Number(env.FRANKENFEED_DAILY_UTC_HOUR ?? 6);
const profilePath = resolve(env.FRANKENFEED_PROFILE ?? (existsSync('config/subscriptions.json') ? 'config/subscriptions.json' : 'config/subscriptions.example.json'));

if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be a valid port number');
if (!Number.isInteger(dailyHour) || dailyHour < 0 || dailyHour > 23) throw new Error('FRANKENFEED_DAILY_UTC_HOUR must be 0-23');

const log = (m: string) => console.log(`[frankenfeed] ${m}`);
const now = () => new Date();
const scoring = loadScoringConfig(resolve('src/server/scoring/scoring.config.json'));
const deps = { http: createHttp(), scoring, now };
const cache = createFileCache(dataDir);
const app: AppContext = {
  service: createBriefService(deps, cache),
  cache,
  limiter: createRefreshLimiter(now),
  now,
  log,
  getProfile: () => {
    const { profile, warnings } = loadProfile(profilePath);
    for (const w of warnings) log(`profile warning: ${w}`);
    return profile;
  },
};

createAppServer({ api: createApiRouter(app), staticDir }).listen(port, host, () => {
  log(`listening on http://${host}:${port} (profile: ${profilePath}, data: ${dataDir})`);
});

const daily = createDailyHandler(app);
scheduleDaily({
  now,
  hourUtc: dailyHour,
  run: async () => log(`daily refresh: ${JSON.stringify(await daily())}`),
  onError: (e) => log(`daily refresh failed: ${(e as Error).message}`),
});
