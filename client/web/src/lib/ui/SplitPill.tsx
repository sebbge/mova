import {Show, type JSX} from 'solid-js';
import styles from './SplitPill.module.css';

export default function SplitPill(props: {color: string; lead?: JSX.Element; children: JSX.Element}) {
  return (
    <span class={styles.pill} style={{'--pill': props.color}}>
      <Show when={props.lead}>
        <span class={styles.lead}>{props.lead}</span>
      </Show>
      <span class={styles.text}>{props.children}</span>
    </span>
  );
}
