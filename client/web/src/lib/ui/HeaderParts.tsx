import chevronLeft from '~/lib/assets/chevron-left.svg?raw';
import search from '~/lib/assets/search.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import styles from './Header.module.css';

export function BackLink(props: {href: string}) {
  return (
    <a class={styles.back} href={props.href} aria-label='Volver'>
      <Icon svg={chevronLeft} size={22} />
    </a>
  );
}

export function TripQuery() {
  return (
    <a class={styles.search} href='/app?viaje'>
      <Icon svg={search} size={18} />
      <span class={styles.placeholder}>¿A dónde vas?</span>
    </a>
  );
}
