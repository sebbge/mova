import {createSignal, For, Show} from 'solid-js';
import chevronRight from '~/lib/assets/chevron-right.svg?raw';
import {count, quantity} from '~/lib/format';
import {href} from '~/lib/ui/href';
import Icon from '~/lib/ui/icons/Icon';
import {bounds} from './bounds';
import type {CoverageSummary, Department} from './coverage';
import {COVERED_PATHS} from './covered';
import {DEPARTMENT_PATHS, DEPARTMENTS_VIEWBOX} from './departments';
import {NATIONAL_ROUTES, NATIONAL_SCALE, NATIONAL_STOPS} from './national';
import styles from './UruguayMap.module.css';

const THIN = 40;

const SPOT = 0.08;

function hit(path: string): {cx: number; cy: number; r: number} | undefined {
  const [x0, y0, x1, y1] = bounds(path);
  if (Math.min(x1 - x0, y1 - y0) >= THIN) return undefined;
  return {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, r: 0.65 * Math.max(x1 - x0, y1 - y0)};
}

function Silhouette(props: {department: Department}) {
  const id = () => props.department.id;
  const box = () => bounds(DEPARTMENT_PATHS[id()]);
  const side = () => Math.max(box()[2] - box()[0], box()[3] - box()[1]);
  const view = () => {
    const [x0, y0, x1, y1] = box();
    return `${(x0 + x1 - side()) / 2} ${(y0 + y1 - side()) / 2} ${side()} ${side()}`;
  };
  const spot = () => {
    if (!props.department.place) return undefined;
    const [x0, y0, x1, y1] = bounds(COVERED_PATHS[id()]);
    const r = side() * SPOT;
    return Math.max(x1 - x0, y1 - y0) < 2 * r ? {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, r} : undefined;
  };

  return (
    <svg class={styles.silhouette} viewBox={view()} aria-hidden='true'>
      <use href={`#dept-${id()}`} />
      <Show when={spot()} fallback={<use class={styles.patch} href={`#covered-${id()}`} />}>
        {(s) => <circle class={styles.patch} cx={s().cx} cy={s().cy} r={s().r} vector-effect='non-scaling-stroke' />}
      </Show>
    </svg>
  );
}

const atLeast = (n: number, step: number) => count(Math.floor(n / step) * step);

function summary(d: Department): string {
  if (d.liveOnly) return 'Buses en vivo';
  const stops = `${count(d.stops)} ${d.stopsLabel}`;
  return d.lines > 0 ? `${quantity(d.lines, 'línea', 'líneas')}, ${stops}` : stops;
}

// hover lights both
export default function UruguayMap(props: {coverage: CoverageSummary}) {
  const [active, setActive] = createSignal<string | null>(null);
  const shown = () => props.coverage.departments.find((d) => d.id === active());
  const local = () =>
    props.coverage.departments.filter((d) => d.local).sort((a, b) => b.lines - a.lines || b.stops - a.stops);

  const track = (id: string) => ({
    onPointerEnter: () => setActive(id),
    onPointerLeave: () => setActive(null),
    onFocus: () => setActive(id),
    onBlur: () => setActive(null),
  });

  return (
    <section class={styles.coverage} aria-labelledby='coverage-title'>
      <div class={styles.copy}>
        <h2 class='title' id='coverage-title'>
          Cobertura nacional
        </h2>
        <p>
          Más de {atLeast(props.coverage.lines, 50)} líneas y {atLeast(props.coverage.stops, 500)} paradas distribuidas
          por todos los departamentos.
        </p>
      </div>

      <div class={styles.atlas}>
        <figure class={styles.map}>
          <svg viewBox={DEPARTMENTS_VIEWBOX} aria-hidden='true'>
            <For each={props.coverage.departments}>
              {(d) => (
                <g>
                  <a
                    href={href.region(d.path)}
                    tabindex='-1'
                    aria-label={d.name}
                    class={styles.dept}
                    classList={{[styles.active]: active() === d.id}}
                    onPointerEnter={() => setActive(d.id)}
                    onPointerLeave={() => setActive(null)}>
                    <path id={`dept-${d.id}`} d={DEPARTMENT_PATHS[d.id]} />
                  </a>
                </g>
              )}
            </For>
            <g class={styles.national} transform={`scale(${NATIONAL_SCALE})`}>
              <path d={NATIONAL_ROUTES} />
              <path class={styles.stops} d={NATIONAL_STOPS} />
            </g>
            <For each={local()}>
              {(d) => (
                <path
                  id={`covered-${d.id}`}
                  vector-effect='non-scaling-stroke'
                  class={styles.covered}
                  classList={{[styles.active]: active() === d.id}}
                  d={d.place ? COVERED_PATHS[d.id] : DEPARTMENT_PATHS[d.id]}
                />
              )}
            </For>
            <For each={props.coverage.departments}>
              {(d) => (
                <Show when={hit(DEPARTMENT_PATHS[d.id] ?? '')}>
                  {(area) => (
                    <g>
                      <a
                        href={href.region(d.path)}
                        tabindex='-1'
                        aria-label={d.name}
                        class={styles.hit}
                        onPointerEnter={() => setActive(d.id)}
                        onPointerLeave={() => setActive(null)}>
                        <circle cx={area().cx} cy={area().cy} r={area().r} />
                      </a>
                    </g>
                  )}
                </Show>
              )}
            </For>
          </svg>
          <figcaption class={styles.readout} aria-hidden='true'>
            <Show
              when={shown()}
              fallback={
                <ul class={styles.legend}>
                  <li>
                    <span class={`${styles.swatch} ${styles.local}`} aria-hidden='true' />
                    Cobertura
                  </li>
                  <li>
                    <span class={styles.swatch} aria-hidden='true' />
                    Datos limitados
                  </li>
                  <li>
                    <span class={styles.route} aria-hidden='true' />
                    Interdepartamentales
                  </li>
                </ul>
              }>
              {(d) => (
                <>
                  <strong>{d().name}</strong>
                  <span>{summary(d())}</span>
                </>
              )}
            </Show>
          </figcaption>
        </figure>

        <div class={styles.departments}>
          <ul>
            <For each={local()}>
              {(d) => (
                <li>
                  <a href={href.region(d.path)} classList={{[styles.active]: active() === d.id}} {...track(d.id)}>
                    <Silhouette department={d} />
                    <span class={styles.text}>
                      <strong>{d.name}</strong>
                      <Show when={d.place}>
                        <span class={styles.place}>{d.place}</span>
                      </Show>
                      <span>{summary(d)}</span>
                    </span>
                    <Icon svg={chevronRight} size={18} />
                  </a>
                </li>
              )}
            </For>
          </ul>
        </div>
      </div>
    </section>
  );
}
