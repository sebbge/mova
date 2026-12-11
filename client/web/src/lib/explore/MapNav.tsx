import {createSignal, createUniqueId, onCleanup} from 'solid-js';
import hamburger from '~/lib/assets/hamburger.svg?raw';
import logo from '~/lib/assets/logo.svg?raw';
import navigation from '~/lib/assets/navigation.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import styles from './MapNav.module.css';

const HINT_MS = 2500;

export default function MapNav(props: {onRoute: () => void}) {
  const hintId = createUniqueId();
  const [hint, setHint] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));

  function soon() {
    setHint(true);
    clearTimeout(timer);
    timer = setTimeout(() => setHint(false), HINT_MS);
  }

  return (
    <>
      {/* disabled gets no taps */}
      <button
        class={`${styles.button} ${styles.menu}`}
        type='button'
        aria-label='Menú'
        aria-disabled='true'
        aria-describedby={hintId}
        onClick={soon}>
        <Icon svg={hamburger} size={24} />
      </button>
      <span id={hintId} class={`${styles.hint} ${styles.menuHint}`} classList={{[styles.shown]: hint()}} role='tooltip'>
        Próximamente más funciones
      </span>
      <button
        class={`${styles.button} ${styles.route}`}
        type='button'
        aria-label='Planificar viaje'
        onClick={() => props.onRoute()}>
        <Icon svg={navigation} size={24} />
      </button>
      <span class={`${styles.hint} ${styles.routeHint}`} aria-hidden='true'>
        Planificar un viaje
      </span>
      <a class={styles.logo} href='/' aria-label='bondi, inicio'>
        <Icon svg={logo} height={42} />
      </a>
    </>
  );
}
