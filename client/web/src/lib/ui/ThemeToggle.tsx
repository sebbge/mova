import moon from '~/lib/assets/moon.svg?raw';
import sun from '~/lib/assets/sun.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import styles from './ThemeToggle.module.css';
import {theme} from './theme';

// icons switch by css, prerendered html can't know the theme
export default function ThemeToggle(props: {class?: string}) {
  return (
    <button
      class={`${styles.toggle} ${props.class ?? ''}`}
      type='button'
      aria-label={theme.dark ? 'Usar tema claro' : 'Usar tema oscuro'}
      onClick={(e) => theme.toggle(e.currentTarget)}>
      <Icon svg={moon} size={20} class={styles.moon} />
      <Icon svg={sun} size={20} class={styles.sun} />
    </button>
  );
}
