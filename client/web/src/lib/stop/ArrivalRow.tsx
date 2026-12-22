import {createEffect, createMemo, Index, on, Show} from 'solid-js';
import type {StopArrival, StopLine} from '~/lib/api/types';
import {arrivalLabel, arrivalSpoken, arrivalTitle, splitCompanyLine} from '~/lib/format';
import MetaIcons from '~/lib/ui/icons/MetaIcons';
import {roll} from '~/lib/ui/motion';
import ScrollText from '~/lib/ui/ScrollText';
import {companyVar, freshnessVar} from '~/lib/ui/palette';
import styles from './ArrivalRow.module.css';
import LiveIcon from './LiveIcon';

function When(props: {arrival: StopArrival | undefined}) {
  const label = createMemo(() => arrivalLabel(props.arrival));
  let text!: HTMLSpanElement;
  createEffect(on(label, () => roll(text), {defer: true}));

  return (
    <>
      <span class={styles.when} aria-hidden='true' ref={text}>
        {label()}
      </span>
      <span class='sr-only'>{arrivalSpoken(props.arrival)}</span>
    </>
  );
}

// link on the page, button in the sheet
export default function ArrivalRow(props: {
  line: StopLine;
  split?: boolean; // company glued to the number
  wrap?: boolean;
  href?: string;
  onClick?: () => void;
  onHover?: () => void; // mouse only
}) {
  const label = () => (props.split ? splitCompanyLine(props.line.line) : {line: props.line.line, company: undefined});
  const first = () => props.line.arrivals[0];
  const next = () =>
    props.line.arrivals
      .slice(1)
      .filter((a) => a.eta != null || a.stop_position)
      .slice(0, 2);

  const content = () => (
    <>
      <span class={styles.bar} style={{background: companyVar(props.line.company || label().company)}} />
      <span class={styles.line}>{label().line}</span>
      <span class={styles.info}>
        <Show
          when={props.wrap}
          fallback={
            <span class={styles.destination}>
              <ScrollText>{props.line.destination ?? ''}</ScrollText>
            </span>
          }>
          <span class={`${styles.destination} ${styles.wrap}`}>{props.line.destination}</span>
        </Show>
        <Show when={label().company}>
          <span class={styles.company}>{label().company}</span>
        </Show>
        <MetaIcons bus={first()?.bus} />
      </span>
      <span class={styles.etas}>
        <span
          class={styles.eta}
          classList={{[styles.scheduled]: !first()?.live, [styles.now]: (first()?.eta ?? 1) <= 0}}
          style={{color: freshnessVar(first()?.live ?? false, first()?.bus?.freshness)}}
          title={arrivalTitle(first())}>
          <Show when={first()?.live}>
            <LiveIcon />
          </Show>
          <span classList={{[styles.estimated]: Boolean(first()?.zonal || first()?.interpolated)}}>
            <When arrival={first()} />
          </span>
        </span>
        <Show when={next().length > 0}>
          <span class={styles.next}>
            <Index each={next()}>
              {(arrival) => (
                <span
                  classList={{[styles.scheduled]: !arrival().live, [styles.now]: (arrival().eta ?? 1) <= 0}}
                  style={{color: freshnessVar(arrival().live, arrival().bus?.freshness)}}>
                  <When arrival={arrival()} />
                </span>
              )}
            </Index>
          </span>
        </Show>
      </span>
    </>
  );

  return (
    <Show
      when={props.href}
      fallback={
        <button
          class={styles.row}
          type='button'
          onClick={() => props.onClick?.()}
          onPointerEnter={(e) => e.pointerType === 'mouse' && props.onHover?.()}>
          {content()}
        </button>
      }>
      {(href) => (
        <a class={styles.row} href={href()}>
          {content()}
        </a>
      )}
    </Show>
  );
}
