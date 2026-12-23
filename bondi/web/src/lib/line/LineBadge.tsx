import {companyPillVar} from '~/lib/ui/palette';
import styles from './LineBadge.module.css';

export default function LineBadge(props: {
  line: string;
  company?: string;
  size?: 'sm' | 'md';
  variant?: 'pill' | 'plain';
}) {
  return (
    <span
      class={`${styles.badge} ${styles[props.size ?? 'md']} ${styles[props.variant ?? 'pill']}`}
      style={{'--pill': companyPillVar(props.company)}}>
      {props.line}
    </span>
  );
}
