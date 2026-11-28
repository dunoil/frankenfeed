// Tiny DOM stand-in so render.ts can run in Node (jsdom is not available offline and is not a dependency).
export class FakeText {
  data: string;
  tag = '#text';
  constructor(data: string) {
    this.data = data;
  }
  get textContent(): string {
    return this.data;
  }
}
export class FakeNode {
  tag: string;
  attrs: Record<string, string> = {};
  children: (FakeNode | FakeText)[] = [];
  listeners: Record<string, (() => void)[]> = {};
  open = false;
  constructor(tag: string) {
    this.tag = tag;
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }
  getAttribute(k: string) {
    return this.attrs[k] ?? null;
  }
  append(...nodes: (FakeNode | FakeText | string)[]) {
    for (const n of nodes) {
      if (typeof n === 'string') this.children.push(new FakeText(n));
      else if (n.tag === '#fragment') this.children.push(...(n as FakeNode).children);
      else this.children.push(n);
    }
  }
  addEventListener(ev: string, fn: () => void) {
    (this.listeners[ev] ??= []).push(fn);
  }
  fire(ev: string) {
    for (const f of this.listeners[ev] ?? []) f();
  }
  get textContent(): string {
    return this.children.map((c) => c.textContent).join('');
  }
  all(): FakeNode[] {
    return this.children.flatMap((c) => (c instanceof FakeNode ? [c, ...c.all()] : []));
  }
  querySelector(sel: string): FakeNode | null {
    const cls = sel.replace(/^\./, '');
    return this.all().find((n) => (n.attrs.class ?? '').split(' ').includes(cls)) ?? null;
  }
  find(tag: string): FakeNode[] {
    return this.all().filter((n) => n.tag === tag);
  }
}
export const installFakeDom = () => {
  (globalThis as any).document = {
    createElement: (t: string) => new FakeNode(t),
    createTextNode: (s: string) => new FakeText(s),
    createDocumentFragment: () => new FakeNode('#fragment'),
  };
};
