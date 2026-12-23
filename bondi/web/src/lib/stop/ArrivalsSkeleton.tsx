import {For} from 'solid-js';
import styles from './ArrivalsSkeleton.module.css';

const WIDTHS = [72, 54, 83, 61, 45, 76, 58, 88, 49, 67, 79, 52]; // %, uneven

export default function ArrivalsSkeleton(props: {rows?: number}) {
  return (
    <ul class={styles.root} aria-hidden='true'>
      <For each={Array.from({length: props.rows ?? 14}, (_, i) => WIDTHS[i % WIDTHS.length])}>
        {(width) => (
          <li>
            <span class={styles.bar} />
            <span class={`${styles.badge} shimmer`} />
            <span class={styles.info}>
              <span class={`${styles.destination} shimmer`} style={{width: `${width}%`}} />
            </span>
            <span class={styles.etas}>
              <span class={`${styles.eta} shimmer`} />
              <span class={`${styles.next} shimmer`} />
            </span>
          </li>
        )}
      </For>
    </ul>
  );
}
