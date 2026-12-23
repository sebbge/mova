import {Show, type JSX} from 'solid-js';
import chevronLeft from '~/lib/assets/chevron-left.svg?raw';
import cross from '~/lib/assets/cross.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import ScrollText from '~/lib/ui/ScrollText';
import {useSheet} from './context';
import sheet from './Sheet.module.css';
import styles from './SheetHeader.module.css';

export default function SheetHeader(props: {
  kicker?: string;
  title: string;
  subtitle?: string;
  lead?: JSX.Element;
  loading?: boolean; // bars until known
}) {
  const drag = useSheet();
  const shimmer = () => ({shimmer: Boolean(props.loading)});

  return (
    <div class={styles.frame}>
      <Show when={drag}>
        <span class={styles.grabber} aria-hidden='true' />
      </Show>
      <Show when={drag?.back}>
        {(back) => (
          <button class={`${sheet.nav} ${styles.back}`} onClick={() => back()()} aria-label='Volver'>
            <Icon svg={chevronLeft} size={20} />
          </button>
        )}
      </Show>
      <Show when={drag}>
        {(context) => (
          <button class={`${sheet.nav} ${sheet.close}`} onClick={() => context().close()} aria-label='Cerrar'>
            <Icon svg={cross} size={20} />
          </button>
        )}
      </Show>
      <header
        class={styles.header}
        classList={{[styles.drag]: drag !== undefined, [styles.withBack]: Boolean(drag?.back)}}
        role={drag ? 'slider' : undefined}
        tabindex={drag ? 0 : undefined}
        aria-label={drag ? 'Altura del panel' : undefined}
        aria-valuemin={drag?.min}
        aria-valuenow={drag?.snap}
        aria-valuemax={drag?.max}
        onPointerDown={(e) => drag?.start(e)}
        onKeyDown={(e) => drag?.key(e)}>
        {props.lead}
        <div class={styles.meta} aria-busy={props.loading || undefined}>
          <Show when={props.kicker !== undefined}>
            <span class={styles.kicker} classList={shimmer()}>
              {props.loading ? '' : props.kicker}
            </span>
          </Show>
          <h2 class={styles.title} classList={shimmer()}>
            <Show when={!props.loading}>
              <ScrollText panX>{props.title}</ScrollText>
            </Show>
          </h2>
          <Show when={props.loading || props.subtitle}>
            <span class={styles.subtitle} classList={shimmer()}>
              <Show when={!props.loading}>
                <ScrollText panX>{props.subtitle}</ScrollText>
              </Show>
            </span>
          </Show>
        </div>
      </header>
    </div>
  );
}
