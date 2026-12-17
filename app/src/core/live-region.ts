/**
 * aria-live announcer. Screen readers only announce *changes*, so repeating the same text
 * would be silent; we alternate between two regions per politeness level to force a re-read.
 */
export type Politeness = 'polite' | 'assertive';

export class Announcer {
  private regions: Record<Politeness, [HTMLElement, HTMLElement]>;
  private flip: Record<Politeness, number> = { polite: 0, assertive: 0 };
  private host: HTMLElement;
  private timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(doc: Document = document, container: HTMLElement = doc.body) {
    this.host = doc.createElement('div');
    this.host.className = 'sr-only';
    this.host.setAttribute('data-stemsense-announcer', '');
    const make = (p: Politeness) => {
      const el = doc.createElement('div');
      el.setAttribute('aria-live', p);
      el.setAttribute('aria-atomic', 'true');
      el.setAttribute('role', p === 'assertive' ? 'alert' : 'status');
      this.host.appendChild(el);
      return el;
    };
    this.regions = {
      polite: [make('polite'), make('polite')],
      assertive: [make('assertive'), make('assertive')],
    };
    container.appendChild(this.host);
  }

  announce(text: string, politeness: Politeness = 'polite'): void {
    const pair = this.regions[politeness];
    const i = this.flip[politeness];
    this.flip[politeness] = 1 - i;
    pair[1 - i].textContent = '';
    // Clear first, then set on the next tick so the change is always detected.
    pair[i].textContent = '';
    const t = setTimeout(() => {
      pair[i].textContent = text;
      this.timers.delete(t);
    }, 30);
    this.timers.add(t);
  }

  clear(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    for (const p of ['polite', 'assertive'] as const) for (const el of this.regions[p]) el.textContent = '';
  }

  destroy(): void {
    this.clear();
    this.host.remove();
  }
}
