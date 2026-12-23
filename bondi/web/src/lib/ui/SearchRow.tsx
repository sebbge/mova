import type {JSX} from 'solid-js';
import styles from './SearchRow.module.css';

export default function SearchRow(props: {lead: JSX.Element; name: string; children: JSX.Element}) {
  return (
    <>
      <span class={styles.lead}>{props.lead}</span>
      <span class={styles.names}>
        {props.name}
        <span class={styles.sub}>{props.children}</span>
      </span>
    </>
  );
}
