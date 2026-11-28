import type { Brief } from '../shared/types.ts';
import { el, renderBanners, renderFullList, renderStatuses, renderTop } from './render.ts';
import { THEME_KEY, isBrief, otherTheme, refreshErrorMessage, resolveTheme } from './view.ts';
import type { Theme } from './view.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function savedTheme(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

function currentTheme(): Theme {
  return resolveTheme(savedTheme(), darkQuery.matches);
}

function syncThemeButton(): void {
  const next = otherTheme(currentTheme());
  const btn = $<HTMLButtonElement>('theme-toggle');
  btn.textContent = next === 'dark' ? 'Dark theme' : 'Light theme';
  btn.setAttribute('aria-label', `Switch to ${next} theme`);
}

function toggleTheme(): void {
  const next = otherTheme(currentTheme());
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // storage unavailable: the choice lasts for this page view only
  }
  syncThemeButton();
}

function announce(message: string): void {
  $('live').textContent = message;
}

function render(brief: Brief): void {
  // Ages are as of the brief's generation, not the viewer's clock: the "Why it
  // ranks" reason is baked into the cached brief at generation time, so the
  // card meta must use the same timestamp or the two ages disagree. The
  // brief date and generation time are UTC (the server keys the brief by
  // UTC date and refreshes at 06:00 UTC), so label them as such.
  const now = new Date(brief.generatedAt);
  $('meta').textContent = `Brief for ${brief.date}, generated ${new Date(brief.generatedAt).toLocaleString('en-US', { timeZone: 'UTC' })} UTC`;
  $('banners').replaceChildren(...renderBanners(brief));
  $('content').replaceChildren(renderTop(brief, now), renderFullList(brief, now));
  $('sources').replaceChildren(renderStatuses(brief));
  $('content').setAttribute('aria-busy', 'false');
}

function showError(message: string): void {
  const retry = el('button', { type: 'button', class: 'btn' }, 'Try again');
  retry.addEventListener('click', () => void load());
  $('content').replaceChildren(el('p', { class: 'banner banner-failed', role: 'alert' }, message), retry);
  $('content').setAttribute('aria-busy', 'false');
}

async function load(): Promise<void> {
  $('content').setAttribute('aria-busy', 'true');
  $('content').replaceChildren(el('p', { class: 'loading' }, 'Loading your brief…'));
  try {
    const res = await fetch('/api/brief', { headers: { accept: 'application/json' } });
    const data: unknown = await res.json();
    if (!res.ok || !isBrief(data)) throw new Error('bad response');
    render(data);
  } catch {
    showError('Could not load the brief. Check that the server is running, then try again.');
  }
}

async function refresh(): Promise<void> {
  const btn = $<HTMLButtonElement>('refresh');
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  announce('Refreshing the brief…');
  try {
    const res = await fetch('/api/refresh', { method: 'POST' });
    if (res.ok) {
      const data: unknown = await res.json();
      if (!isBrief(data)) throw new Error('bad response');
      render(data);
      announce('Brief refreshed.');
    } else {
      announce(refreshErrorMessage(res.status, Number(res.headers.get('retry-after')) || null));
    }
  } catch {
    announce(refreshErrorMessage(0, null));
  } finally {
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
  }
}

$('theme-toggle').addEventListener('click', toggleTheme);
$('refresh').addEventListener('click', () => void refresh());
darkQuery.addEventListener('change', syncThemeButton);
syncThemeButton();
void load();
