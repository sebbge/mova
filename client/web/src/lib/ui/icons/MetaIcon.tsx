import leaf from '~/lib/assets/leaf.svg?raw';
import wheelchairOff from '~/lib/assets/person-wheelchair-off.svg?raw';
import wheelchair from '~/lib/assets/person-wheelchair.svg?raw';
import snowflake from '~/lib/assets/snowflake.svg?raw';
import usb from '~/lib/assets/usb.svg?raw';
import waves from '~/lib/assets/waves-vertical.svg?raw';
import Icon from './Icon';
import styles from './MetaIcon.module.css';

export type MetaKind = 'emissions' | 'cooling' | 'heating' | 'access' | 'no_access' | 'usb';
// --meta-<tone> in status.css
export type MetaTone = 'green' | 'yellow' | 'red' | 'blue' | 'orange' | 'indigo' | 'violet';

const SVG: Record<MetaKind, string> = {
  emissions: leaf,
  cooling: snowflake,
  heating: waves,
  access: wheelchair,
  no_access: wheelchairOff,
  usb,
};

// decoration without a label
export default function MetaIcon(props: {kind: MetaKind; label?: string; size?: number}) {
  return <Icon svg={SVG[props.kind]} class={styles.icon} size={props.size ?? 15} title={props.label} />;
}
