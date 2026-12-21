import {createSignal, For, Show} from 'solid-js';
import {count, quantity} from '~/lib/format';
import {href} from '~/lib/ui/href';
import {bounds} from './bounds';
import {COVERAGE_LABEL, type CoverageSummary, type Department} from './coverage';
import {DEPARTMENT_PATHS, DEPARTMENTS_VIEWBOX} from './departments';
import styles from './UruguayMap.module.css';

const LEGEND = (['urban', 'suburban', 'inter'] as const).map((c) => ({coverage: c, label: COVERAGE_LABEL[c]}));

const THIN = 40;

function hit(path: string): {cx: number; cy: number; r: number} | undefined {
  const [x0, y0, x1, y1] = bounds(path);
  if (Math.min(x1 - x0, y1 - y0) >= THIN) return undefined;
  return {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, r: 0.65 * Math.max(x1 - x0, y1 - y0)};
}

const atLeast = (n: number, step: number) => count(Math.floor(n / step) * step);

function summary(d: Department): string {
  if (d.liveOnly) return 'Buses en vivo';
  const stops = quantity(d.stops, 'parada', 'paradas');
  return d.lines > 0 ? `${quantity(d.lines, 'línea', 'líneas')}, ${stops}` : stops;
}

// hover lights both
export default function UruguayMap(props: {coverage: CoverageSummary}) {
  const [active, setActive] = createSignal<string | null>(null);
  const shown = () => props.coverage.departments.find((d) => d.id === active());
  const local = () =>
    props.coverage.departments
      .filter((d) => d.coverage !== 'inter')
      .sort((a, b) => b.lines - a.lines || b.stops - a.stops);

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
                    class={`${styles.dept} ${styles[d.coverage]}`}
                    classList={{[styles.active]: active() === d.id}}
                    onPointerEnter={() => setActive(d.id)}
                    onPointerLeave={() => setActive(null)}>
                    <path d={DEPARTMENT_PATHS[d.id]} />
                  </a>
                </g>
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
            <Show when={shown()}>
              {(d) => (
                <>
                  <strong>{d().name}</strong>
                  <span>{summary(d())}</span>
                </>
              )}
            </Show>
          </figcaption>
        </figure>

        <div class={styles.lists}>
          <ul class={`rows ${styles.local}`}>
            <For each={local()}>
              {(d) => (
                <li>
                  <a href={href.region(d.path)} classList={{[styles.active]: active() === d.id}} {...track(d.id)}>
                    <span class={`${styles.swatch} ${styles[d.coverage]}`} aria-hidden='true' />
                    <span class={styles.name}>{d.name}</span>
                    <span class={styles.meta}>{summary(d)}</span>
                  </a>
                </li>
              )}
            </For>
          </ul>

          <ul class={styles.legend}>
            <For each={LEGEND}>
              {(item) => (
                <li>
                  <span class={`${styles.swatch} ${styles[item.coverage]}`} aria-hidden='true' />
                  {item.label}
                </li>
              )}
            </For>
          </ul>
        </div>
      </div>
    </section>
  );
}
