import {For, Show} from 'solid-js';
import {bounds} from './bounds';
import type {Coverage} from './coverage';
import styles from './DepartmentShape.module.css';
import {DEPARTMENT_PATHS} from './departments';

const EDGE = 0.12;

// padded, so the neighbors show
function frame(path: string): number[] {
  const [x0, y0, x1, y1] = bounds(path);
  const pad = Math.max(x1 - x0, y1 - y0) * 0.15;
  return [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad].map((v) => Number(v.toFixed(1)));
}

export default function DepartmentShape(props: {id: string; coverage: Coverage}) {
  const box = () => frame(DEPARTMENT_PATHS[props.id] ?? '');
  const fade = () => `fade-${props.id}`;
  return (
    <svg class={styles.shape} viewBox={box().join(' ')} aria-hidden='true'>
      <defs>
        <For each={[`${fade()}-gx`, `${fade()}-gy`]}>
          {(id, i) => (
            <linearGradient id={id} x2={i() ? 0 : 1} y2={i()}>
              <stop offset='0' stop-color='#fff' stop-opacity='0' />
              <stop offset={EDGE} stop-color='#fff' />
              <stop offset={1 - EDGE} stop-color='#fff' />
              <stop offset='1' stop-color='#fff' stop-opacity='0' />
            </linearGradient>
          )}
        </For>
        <mask id={`${fade()}-y`}>
          <rect x={box()[0]} y={box()[1]} width={box()[2]} height={box()[3]} fill={`url(#${fade()}-gy)`} />
        </mask>
        <mask id={fade()}>
          <rect
            x={box()[0]}
            y={box()[1]}
            width={box()[2]}
            height={box()[3]}
            fill={`url(#${fade()}-gx)`}
            mask={`url(#${fade()}-y)`}
          />
        </mask>
      </defs>
      <g mask={`url(#${fade()})`}>
        <For each={Object.entries(DEPARTMENT_PATHS)}>
          {([other, d]) => (
            <Show when={other !== props.id}>
              <path d={d} />
            </Show>
          )}
        </For>
      </g>
      <path class={styles.own} d={DEPARTMENT_PATHS[props.id]} style={{'--fill': `var(--coverage-${props.coverage})`}} />
    </svg>
  );
}
