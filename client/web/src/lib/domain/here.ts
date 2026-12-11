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
  readonly #granted: Accessor<boolean>;
  readonly #setGranted: Setter<boolean>;
  #watching: number | null = null;
  readonly #waiting: ((fix: Fix) => void)[] = [];
  readonly #permission: Promise<void>;

  constructor() {
    [this.#fix, this.#setFix] = createSignal<Fix | null>(null);
    [this.#granted, this.#setGranted] = createSignal(false);
    this.#permission = this.#trackPermission();
  }

  get fix(): Fix | null {
    return this.#fix();
  }

  get granted(): boolean {
    return this.#granted();
  }

  async allowed(): Promise<boolean> {
    await this.#permission;
    return this.#granted();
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

  async #trackPermission() {
    if (typeof navigator === 'undefined' || !('permissions' in navigator)) return;
    const status = await navigator.permissions.query({name: 'geolocation'}).catch(() => null);
    if (!status) return;
    const sync = () => this.#setGranted(status.state === 'granted');
    sync();
    status.addEventListener('change', sync);
  }

  #keep(p: GeolocationPosition): Fix {
    this.#setGranted(true);
    const fix = {lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: Date.now()};
    this.#setFix(fix);
    for (const resolve of this.#waiting.splice(0)) resolve(fix);
    return fix;
  }
}

export const here = new Here();
