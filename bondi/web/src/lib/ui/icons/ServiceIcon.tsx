import {createUniqueId, Show} from 'solid-js';

// letter cut out with a mask
export default function ServiceIcon(props: {letter: string; size?: number; ink?: string}) {
  const uid = createUniqueId();
  const maskId = () => `service-mask-${props.letter}-${uid}`;
  const letter = (fill: string) => (
    <text
      x='12'
      y='17.25'
      text-anchor='middle'
      font-size='15'
      font-weight='700'
      style={{'font-family': 'var(--font)', 'letter-spacing': '0', fill}}>
      {props.letter}
    </text>
  );

  return (
    <svg width={props.size ?? 18} height={props.size ?? 18} viewBox='0 0 24 24' aria-hidden='true'>
      <Show
        when={props.ink}
        fallback={
          <>
            <mask id={maskId()}>
              <rect width='24' height='24' fill='#fff' />
              {letter('#000')}
            </mask>
            <circle cx='12' cy='12' r='11' fill='currentColor' mask={`url(#${maskId()})`} />
          </>
        }>
        {(ink) => (
          <>
            <circle cx='12' cy='12' r='11' fill='currentColor' />
            {letter(ink())}
          </>
        )}
      </Show>
    </svg>
  );
}
