export function foldFrom(button: Element, change: () => boolean) {
  const top = button.getBoundingClientRect().top;
  if (change()) scrollBy(0, button.getBoundingClientRect().top - top);
}

export class Fold {
  open = false;
  readonly items: HTMLElement[];
  readonly limit: number;
  readonly more: HTMLButtonElement | null;
  readonly #count: string;

  constructor(readonly list: HTMLElement) {
    this.items = [...list.children] as HTMLElement[];
    this.limit = Number(list.dataset.limit);
    this.more = list.parentElement?.querySelector<HTMLButtonElement>(':scope > [data-more]') ?? null;
    const label = this.more?.textContent?.trim() ?? '';
    this.#count = label.slice(label.indexOf('('));
    const {more} = this;
    more?.addEventListener('click', () => foldFrom(more, () => this.#toggle()));
  }

  apply(words: string[] = []): number {
    let shown = 0;
    for (const item of this.items) {
      const match = words.every((w) => item.dataset.text?.includes(w));
      if (match) shown++;
      item.hidden = !match || (!words.length && !this.open && shown > this.limit);
    }
    const long = !words.length && shown > this.limit;
    this.list.toggleAttribute('data-folded', long && !this.open);
    if (this.more) {
      this.more.hidden = !long;
      this.more.textContent = `${this.open ? 'Ocultar' : 'Ver todas'} ${this.#count}`;
    }
    return shown;
  }

  #toggle(): boolean {
    this.open = !this.open;
    this.apply();
    return !this.open;
  }
}
