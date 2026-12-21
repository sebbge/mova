import {quantity} from '~/lib/format';
import type {RouteShape} from '~/lib/map/layers/route';
import {polyline} from '~/lib/map/polyline';
import type {RouteMap} from '~/lib/map/RouteMap';
import {href} from '~/lib/ui/href';
import {still} from '~/lib/ui/motion';

const NEAR = '200px';
export const DENSE_STOPS = 40;

export class CourseStops {
  readonly #frame: HTMLElement | null;
  readonly #scrub: HTMLInputElement | null;
  readonly #zoom: HTMLButtonElement | null;
  readonly #count: HTMLElement | null;
  readonly #actions: Element | null;
  readonly #line: string;
  readonly #company: string | undefined;
  readonly #smooth = !still();
  #rail: HTMLElement | undefined;
  #rows: HTMLElement[] = [];
  #index = 0;
  #near = false;
  #map: RouteMap | null | undefined;

  constructor(root: HTMLElement) {
    this.#frame = root.querySelector('[data-frame]');
    this.#scrub = root.querySelector('[data-scrub]');
    this.#zoom = root.querySelector('[data-zoom]');
    this.#count = root.querySelector('[data-count]');
    const template = root.querySelector<HTMLTemplateElement>('template[data-actions]');
    this.#actions = template?.content.firstElementChild?.cloneNode(true) as Element | null;
    this.#line = root.dataset.line ?? '';
    this.#company = root.dataset.company;

    this.#scrub?.addEventListener('input', () => this.#pick(Number(this.#scrub?.value)));
    this.#zoom?.addEventListener('click', () => {
      this.#setNear(!this.#near);
      this.#map?.zoom(this.#near);
    });
    root.addEventListener('click', (e) => {
      const link = e.target instanceof Element ? e.target.closest('.stop-rail > li > a') : null;
      const i = link?.parentElement ? this.#rows.indexOf(link.parentElement) : -1;
      if (i < 0 || i === this.#index || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      this.#pick(i);
    });

    const frame = this.#frame;
    if (!frame) return;
    const near = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        near.disconnect();
        void this.#load(frame);
      },
      {rootMargin: NEAR}
    );
    near.observe(frame);
  }

  show(rail: HTMLElement, stop?: HTMLElement) {
    this.#rows[this.#index]?.removeAttribute('aria-current');
    this.#rail = rail;
    this.#rows = [...rail.children] as HTMLElement[];
    this.#index = 0;
    if (this.#scrub) {
      this.#scrub.max = String(Math.max(this.#rows.length - 1, 0));
      this.#scrub.style.setProperty('--gaps', String(Math.max(this.#rows.length - 1, 1)));
      this.#scrub.toggleAttribute('data-dense', this.#rows.length > DENSE_STOPS);
    }
    if (this.#count) this.#count.textContent = quantity(this.#rows.length, 'parada', 'paradas');
    const at = stop ? this.#rows.indexOf(stop) : -1;
    this.#setNear(at >= 0);
    this.#select(Math.max(at, 0), false);
    this.#map?.show(this.#route(), this.#index, this.#near);
  }

  #pick(i: number) {
    this.#select(i, this.#smooth);
    this.#map?.select(this.#index);
  }

  #setNear(near: boolean) {
    this.#near = near;
    this.#zoom?.setAttribute('aria-pressed', String(near));
  }

  #select(i: number, smooth: boolean) {
    const row = this.#rows[i];
    if (!row) return;
    this.#rows[this.#index]?.removeAttribute('aria-current');
    this.#index = i;
    row.setAttribute('aria-current', 'location');

    if (this.#actions) {
      const app = href.map({parada: row.dataset.stop ?? '', linea: this.#line, v: this.#rail?.dataset.variant ?? ''});
      this.#actions.querySelector('a')?.setAttribute('href', app);
      row.append(this.#actions);
    }

    if (this.#scrub) {
      const name = row.querySelector('.name')?.textContent ?? '';
      this.#scrub.value = String(i);
      this.#scrub.style.setProperty('--progress', String(i / Math.max(this.#rows.length - 1, 1)));
      this.#scrub.setAttribute('aria-valuetext', `${i + 1} de ${this.#rows.length}: ${name}`);
    }

    const rail = this.#rail;
    const top = row.offsetTop - (rail ? (rail.clientHeight - row.offsetHeight) / 2 : 0);
    rail?.scrollTo({top, behavior: smooth ? 'smooth' : 'instant'});
  }

  async #load(frame: HTMLElement) {
    const {RouteMap} = await import('~/lib/map/RouteMap');
    this.#map = RouteMap.open(frame, this.#company);
    if (this.#zoom) this.#zoom.disabled = !this.#map;
    this.#map?.show(this.#route(), this.#index, this.#near);
  }

  #route(): RouteShape {
    const {shape, stops} = this.#rail?.dataset ?? {};
    return {
      shape: shape ? {type: 'LineString', coordinates: polyline.decode(shape)} : null,
      stops: (stops ? polyline.decode(stops) : []).map(([lng, lat], i) => ({
        stop_id: this.#rows[i]?.dataset.stop ?? '',
        lng,
        lat,
      })),
    };
  }
}
