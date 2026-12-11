import {createEffect, createSignal, onCleanup} from 'solid-js';
import logo from '~/lib/assets/logo.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import styles from './BootLoader.module.css';

const CRAWL_MS = 250;
const CRAWL_RATE = 0.12;
const CRAWL_REACH = 0.8;

export default function BootLoader(props: {done: number; total: number; ready: boolean}) {
  const [shown, setShown] = createSignal(0);
  const ceiling = () => (props.ready ? 1 : (props.done + CRAWL_REACH) / Math.max(props.total, 1));

  createEffect(() => {
    const floor = props.ready ? 1 : props.done / Math.max(props.total, 1);
    setShown((s) => Math.max(s, floor));
  });

  const crawl = setInterval(() => setShown((s) => s + (ceiling() - s) * CRAWL_RATE), CRAWL_MS);
  createEffect(() => props.ready && clearInterval(crawl));
  onCleanup(() => clearInterval(crawl));

  return (
    <div class={styles.boot} classList={{[styles.booted]: props.ready}} role='status' aria-hidden={props.ready}>
      <span class={styles.logo}>
        <Icon svg={logo} height={56} />
      </span>
      <span class={styles.bar}>
        <span class={styles.fill} style={{scale: `${shown()} 1`}} />
      </span>
      <span class='sr-only'>Cargando el mapa</span>
    </div>
  );
}
