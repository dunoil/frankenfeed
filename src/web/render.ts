// DOM builders. All feed-derived text goes through textContent / createTextNode, never HTML strings.
import type { Brief, ScoredItem } from '../shared/types.ts';
import { SOURCE_LABEL, bannersFor, breakdownRows, hostOf, relativeTime, safeHttpUrl, statusLine, topItems } from './view.ts';

type Child = Node | string | null | undefined;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const c of children) if (c !== null && c !== undefined) node.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return node;
}

function link(href: string, text: string, cls?: string): HTMLAnchorElement {
  return el('a', { href, target: '_blank', rel: 'noopener noreferrer', ...(cls ? { class: cls } : {}) }, text);
}

function breakdownTable(item: ScoredItem): HTMLElement {
  const rows = breakdownRows(item);
  const table = el('table', { class: 'breakdown' }, el('caption', {}, `How the score ${item.score.toFixed(4)} was computed`));
  table.append(
    el('thead', {}, el('tr', {}, ...['Factor', 'Detail', 'Value', 'Weight', 'Points'].map((h) => el('th', { scope: 'col' }, h)))),
    el(
      'tbody',
      {},
      ...rows.map((r) => el('tr', {}, el('th', { scope: 'row' }, r.factor), el('td', {}, r.detail), el('td', { class: 'num' }, r.value), el('td', { class: 'num' }, r.weight), el('td', { class: 'num' }, r.points))),
    ),
    el('tfoot', {}, el('tr', {}, el('th', { scope: 'row', colspan: '4' }, 'Total score'), el('td', { class: 'num' }, item.score.toFixed(4)))),
  );
  return table;
}

export function renderItem(item: ScoredItem, now: Date, opts: { summary: boolean }): HTMLElement {
  const url = safeHttpUrl(item.url);
  const title = url ? link(url, item.title) : el('span', {}, item.title);
  const meta = el('p', { class: 'meta' }, el('span', { class: `badge badge-${item.sourceType}` }, SOURCE_LABEL[item.sourceType]), ` ${item.source}`);
  if (item.author && item.author !== item.source) meta.append(` · ${item.author}`);
  const t = el('time', { datetime: item.publishedAt }, relativeTime(item.publishedAt, now));
  meta.append(' · ', t);
  const host = url ? hostOf(url) : '';
  if (host) meta.append(` · ${host}`);

  const card = el(
    'li',
    { class: 'card', id: `item-${item.id}` },
    el(
      'div',
      { class: 'side' },
      el('span', { class: 'rank', 'aria-label': `Rank ${item.rank}` }, `#${item.rank}`),
      el('span', { class: 'score', 'aria-label': `Score ${item.score.toFixed(2)}` }, item.score.toFixed(2)),
    ),
    el('div', { class: 'body' }, el('h3', { class: 'title' }, title), meta, el('p', { class: 'reason' }, el('strong', {}, 'Why it ranks: '), item.reason)),
  );
  const body = card.querySelector('.body')!;
  if (opts.summary && item.summary) body.append(el('p', { class: 'summary' }, item.summary));
  const discussion = safeHttpUrl(item.signals.discussionUrl);
  if (discussion) body.append(el('p', { class: 'links' }, link(discussion, 'Hacker News discussion')));
  body.append(el('details', { class: 'why' }, el('summary', {}, 'Score breakdown'), breakdownTable(item)));
  return card;
}

export function renderTop(brief: Brief, now: Date): HTMLElement {
  const items = topItems(brief);
  const section = el('section', { 'aria-labelledby': 'top-h' }, el('h2', { id: 'top-h' }, 'Top 5 for today'));
  if (!items.length) {
    section.append(el('p', { class: 'empty' }, 'Nothing to show yet.'));
    return section;
  }
  section.append(el('ol', { class: 'cards top' }, ...items.map((i) => renderItem(i, now, { summary: true }))));
  return section;
}

/** Full ranked list in a closed <details>; the items are built on first open to keep first paint fast. */
export function renderFullList(brief: Brief, now: Date): HTMLElement {
  const details = el('details', { class: 'full' }, el('summary', {}, `Full ranked list (${brief.items.length})`));
  let built = false;
  details.addEventListener('toggle', () => {
    if (!details.open || built) return;
    built = true;
    const frag = document.createDocumentFragment();
    for (const i of brief.items) frag.append(renderItem(i, now, { summary: false }));
    details.append(el('ol', { class: 'cards' }, frag));
  });
  return el('section', { 'aria-labelledby': 'full-h' }, el('h2', { id: 'full-h' }, 'Everything, ranked'), details);
}

export function renderBanners(brief: Brief): HTMLElement[] {
  return bannersFor(brief).map((b) => el('p', { class: `banner banner-${b.kind}` }, b.text));
}

export function renderStatuses(brief: Brief): HTMLElement {
  const list = el('ul', { class: 'statuses' });
  for (const s of brief.statuses) {
    const li = el('li', { class: `status status-${s.state}` }, el('strong', {}, statusLine(s)));
    if (s.errors.length) li.append(el('ul', { class: 'errors' }, ...s.errors.map((e) => el('li', {}, e))));
    list.append(li);
  }
  const section = el('section', { 'aria-labelledby': 'src-h' }, el('h2', { id: 'src-h' }, 'Sources'), list, el('p', { class: 'fine' }, `Ranking formula ${brief.formulaVersion}. Same inputs always give the same order.`));
  // The per-source counts are raw fetched items; the ranked list is after
  // dedupe AND after the 48-hour window filter in rankItems, so name both
  // causes instead of leaving the arithmetic unexplained.
  const fetched = brief.statuses.reduce((n, s) => n + s.itemCount, 0);
  if (fetched > brief.items.length) {
    section.append(el('p', { class: 'fine' }, `${fetched} items fetched; ${brief.items.length} in this brief after removing duplicates and items outside the time window.`));
  }
  return section;
}
