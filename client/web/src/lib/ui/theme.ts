import {createRoot, createSignal} from 'solid-js';
import {reveal} from './motion';

const KEY = 'theme'; // Base.astro's inline script reads it too

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

class Theme {
  readonly #dark = createRoot(() => createSignal(false));
  #system: MediaQueryList | null = null;

  constructor() {
    if (typeof document === 'undefined') return;
    this.#system = matchMedia('(prefers-color-scheme: dark)');
    this.#dark[1](document.documentElement.dataset.theme === 'dark');
    this.#system.addEventListener('change', (e) => {
      if (!stored()) this.#apply(e.matches);
    });
  }

  get dark(): boolean {
    return this.#dark[0]();
  }

  // system choice clears the stored one
  toggle(from: Element) {
    const dark = !this.dark;
    try {
      if (dark === this.#system?.matches) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, dark ? 'dark' : 'light');
    } catch {
      // private mode, this page only
    }
    reveal(from, () => this.#apply(dark));
  }

  #apply(dark: boolean) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    this.#dark[1](dark);
    const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (bar) bar.content = bar.dataset[dark ? 'dark' : 'light'] ?? bar.content;
  }
}

export const theme = new Theme();
