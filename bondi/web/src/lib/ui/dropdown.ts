export class Dropdown {
  onPick?: (value: string) => void;
  readonly #toggle: HTMLButtonElement | null;
  readonly #list: HTMLElement | null;
  readonly #current: HTMLElement | null;
  readonly #options: HTMLButtonElement[];

  constructor(root: HTMLElement) {
    this.#toggle = root.querySelector('button[popovertarget]');
    this.#list = root.querySelector('[popover]');
    this.#current = root.querySelector('[data-current]');
    this.#options = [...root.querySelectorAll<HTMLButtonElement>('button[data-value]')];
    this.#list?.addEventListener('toggle', (e) => {
      if ((e as ToggleEvent).newState === 'open') this.#selected()?.focus();
    });
    this.#list?.addEventListener('keydown', (e) => this.#walk(e));
    for (const option of this.#options) {
      option.addEventListener('click', () => {
        this.#list?.hidePopover();
        this.#toggle?.focus();
        this.onPick?.(option.dataset.value ?? '');
      });
    }
  }

  set value(value: string) {
    for (const o of this.#options) o.setAttribute('aria-current', String(o.dataset.value === value));
    const name = this.#selected()?.dataset.name;
    if (this.#current && name) this.#current.textContent = name;
  }

  #selected(): HTMLButtonElement | undefined {
    return this.#options.find((o) => o.getAttribute('aria-current') === 'true') ?? this.#options[0];
  }

  #walk(e: KeyboardEvent) {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = this.#options.indexOf(document.activeElement as HTMLButtonElement);
    this.#options[Math.max(0, Math.min(this.#options.length - 1, i + step))]?.focus();
  }
}
