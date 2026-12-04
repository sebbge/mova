import {createSignal, type Accessor, type Setter} from 'solid-js';

export interface Fix {
  lat: number;
  lng: number;
  accuracy: number; // m
  at: number; // ms
}

class Here {
  static readonly MAX_AGE_MS = 60_000;
  static readonly TIMEOUT_MS = 10_000;
  static readonly OPTIONS: PositionOptions = {enableHighAccuracy: true, maximumAge: Here.MAX_AGE_MS};

  readonly #fix: Accessor<Fix | null>;
  readonly #setFix: Setter<Fix | null>;
  #watching: number | null = null;
  readonly #waiting: ((fix: Fix) => void)[] = [];

  constructor() {
    [this.#fix, this.#setFix] = createSignal<Fix | null>(null);
  }

  get fix(): Fix | null {
    return this.#fix();
  }

  async allowed(): Promise<boolean> {
    try {
      return (await navigator.permissions.query({name: 'geolocation'})).state === 'granted';
    } catch {
      return false;
    }
  }

  first(): Promise<Fix> {
    const fix = this.#fix();
    if (fix) return Promise.resolve(fix);
    return new Promise((resolve) => this.#waiting.push(resolve));
  }

  watch() {
    if (this.#watching !== null || typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    this.#watching = navigator.geolocation.watchPosition(
      (p) => this.#keep(p),
      (e) => {
        if (e.code !== e.PERMISSION_DENIED || this.#watching === null) return;
        navigator.geolocation.clearWatch(this.#watching);
        this.#watching = null;
      },
      Here.OPTIONS
    );
  }

  locate(): Promise<Fix> {
    const fix = this.#fix();
    if (fix && Date.now() - fix.at < Here.MAX_AGE_MS) return Promise.resolve(fix);
    return new Promise((resolve, reject) => {
      if (!('geolocation' in navigator)) {
        reject(new Error('unsupported'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (p) => {
          resolve(this.#keep(p));
          this.watch();
        },
        (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? 'denied' : 'unavailable')),
        {...Here.OPTIONS, timeout: Here.TIMEOUT_MS}
      );
    });
  }

  #keep(p: GeolocationPosition): Fix {
    const fix = {lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: Date.now()};
    this.#setFix(fix);
    for (const resolve of this.#waiting.splice(0)) resolve(fix);
    return fix;
  }
}

export const here = new Here();
