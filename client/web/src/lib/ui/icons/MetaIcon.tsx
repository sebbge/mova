import accessibility from '~/lib/assets/accessibility.svg?raw';
import leaf from '~/lib/assets/leaf.svg?raw';
import snowflake from '~/lib/assets/snowflake.svg?raw';
import Icon from './Icon';
import styles from './MetaIcon.module.css';

export type MetaKind = 'emissions' | 'thermal' | 'access';

const SVG: Record<MetaKind, string> = {emissions: leaf, thermal: snowflake, access: accessibility};

// decoration without a label
export default function MetaIcon(props: {kind: MetaKind; label?: string; size?: number}) {
  return <Icon svg={SVG[props.kind]} class={styles.icon} size={props.size ?? 15} title={props.label} />;
}
