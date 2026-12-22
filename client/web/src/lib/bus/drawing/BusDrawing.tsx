import {For, Show} from 'solid-js';
import styles from './BusDrawing.module.css';
import {LIVERIES} from './liveries';
import {MODELS, signSize, type Box, type Door, type Hump, type Model} from './models';

const GLASS = '#151b22';
const PANE = '#2a3541';
const FRAME = '#0c1014';
const AXLE = 117.3;

const round = (n: number) => Math.round(n * 10) / 10;

function Rect(props: {at: Box; r?: number; fill?: string}) {
  return (
    <rect
      x={round(props.at[0])}
      y={round(props.at[1])}
      width={round(props.at[2])}
      height={round(props.at[3])}
      rx={props.r}
      fill={props.fill}
    />
  );
}

function RoofHump(props: {at: Hump; fill: string}) {
  const d = () => {
    const [a, b, y] = props.at;
    return `M${a - 8} 16Q${a - 4} ${y} ${a + 6} ${y}H${b - 6}Q${b + 4} ${y} ${b + 8} 16Z`;
  };
  return (
    <>
      <path d={d()} fill={props.fill} />
      <path d={d()} opacity='0.16' />
    </>
  );
}

function Wheel(props: {x: number}) {
  return (
    <g class={styles.wheel} data-wheel style={{'transform-origin': `${props.x}px ${AXLE}px`}}>
      <circle cx={props.x} cy={AXLE} r='19.2' fill='currentColor' />
      <circle cx={props.x} cy={AXLE} r='12.6' fill='#aab2bb' />
      <circle cx={props.x} cy={AXLE} r='11' fill='#dfe4e8' />
      <circle
        cx={props.x}
        cy={AXLE}
        r='7.6'
        pathLength='10'
        fill='none'
        stroke='#7d8791'
        stroke-width='2.2'
        stroke-dasharray='0 1'
        stroke-linecap='round'
      />
      <circle cx={props.x} cy={AXLE} r='4.2' fill='#8f99a3' />
      <circle cx={props.x} cy={AXLE} r='2.2' fill='#c6ccd2' />
    </g>
  );
}

function Leaves(props: {door: Door; light: string; rail?: string}) {
  const leaves = () => {
    const [x, w] = props.door;
    if (w < 45) return [{edge: x + 1, frame: w - 2, x: x + 3, w: w - 6, hinge: x + 3}];
    const glass = w / 2 - 4.2;
    const right = x + w / 2 + 1.4;
    return [
      {edge: x + 1, frame: w / 2 - 1, x: x + 2.8, w: glass, hinge: x + 2.8},
      {edge: x + w / 2, frame: w / 2 - 1, x: right, w: glass, hinge: right + glass},
    ];
  };
  const top = () => props.door[2];
  const rails = (x: number, w: number, hinge: number) => {
    const [from, by] = hinge > x ? [hinge, -w] : [x, w];
    return [72, 86].map((y) => `M${round(from)} ${y}l${round(by)} 16`).join('');
  };
  return (
    <For each={leaves()}>
      {(leaf) => (
        <g class={styles.leaf} style={{'transform-origin': `${round(leaf.hinge)}px 0`}}>
          <Rect at={[leaf.edge, top() + 3, leaf.frame, 119.5 - top()]} r={0.8} fill={FRAME} />
          <Rect at={[leaf.x, top() + 5, leaf.w, 114 - top()]} r={1.8} fill={props.rail ? '#3a4753' : PANE} />
          <g class={styles.lit}>
            <Rect at={[leaf.x, top() + 5, leaf.w, 60]} r={1.8} fill={props.light} />
          </g>
          <Show when={props.rail}>
            <path d={rails(leaf.x, leaf.w, leaf.hinge)} fill='none' stroke={props.rail} stroke-width='1.9' />
          </Show>
        </g>
      )}
    </For>
  );
}

function Doorway(props: {door: Door; light: string; rail?: string}) {
  const inside = (): Box => {
    const [x, w, top] = props.door;
    return [x + 3, top + 5, w - 6, 116 - top];
  };
  const pole = () => {
    const [x, w, top] = props.door;
    const at = round(x + w * 0.36);
    return `M${at} ${top + 5}V119M${at} ${top + 34}H${round(x + w - 3)}`;
  };
  return (
    <>
      <Rect at={[props.door[0], props.door[2], props.door[1], 124.5 - props.door[2]]} r={1.5} fill={FRAME} />
      <Rect at={inside()} r={1} fill='#1e262e' />
      <g class={styles.lit}>
        <Rect at={inside()} r={1} fill={props.light} />
      </g>
      <path d={pole()} fill='none' stroke='#eab42c' stroke-width='1.5' />
      <Leaves door={props.door} light={props.light} rail={props.rail} />
    </>
  );
}

export default function BusDrawing(props: {livery: string; sign: string}) {
  const livery = () => LIVERIES[props.livery];
  const model = (): Model => MODELS[livery().model];
  const id = (part: string) => `bus-${props.livery}-${part}`;
  const url = (part: string) => `url(#${id(part)})`;
  const roof = () => livery().roof ?? livery().body;
  const rear = () => model().rear ?? 6;
  const top = () => -(model().above ?? 0);
  const side = () => `M${rear() - 6} ${top()}H506V130H${rear() - 6}Z`;
  const windows = () => model().windows.flatMap((row) => row.panes.map(([x, w]): Box => [x, row.top, w, row.height]));
  const panes = () => (model().framed ? windows().map(([x, y, w, h]): Box => [x + 2, y + 2, w - 4, h - 4]) : windows());
  const sign = () => {
    const [x, y, w, h] = model().sign;
    const size = round(signSize(props.sign));
    return {x: x + w / 2, y: round(y + h / 2 + size * 0.35), size};
  };

  return (
    <svg class={styles.bus} viewBox={`0 ${top()} 506 ${142 - top()}`} aria-hidden='true' data-bus>
      <defs>
        <clipPath id={id('shell')}>
          <path d={model().shell} />
        </clipPath>
        <linearGradient id={id('sheen')} x2='0' y2='1'>
          <stop offset='0' stop-color='#fff' stop-opacity='0.42' />
          <stop offset='0.12' stop-color='#fff' stop-opacity='0.08' />
          <stop offset='0.6' stop-color='#fff' stop-opacity='0.04' />
          <stop offset='0.72' stop-color='#fff' stop-opacity='0.12' />
          <stop offset='1' stop-opacity='0.16' />
        </linearGradient>
        <linearGradient id={id('ends')}>
          <stop offset='0' stop-opacity='0.18' />
          <stop offset='0.035' stop-opacity='0' />
          <stop offset='0.95' stop-color='#fff' stop-opacity='0' />
          <stop offset='1' stop-color='#fff' stop-opacity='0.2' />
        </linearGradient>
        <linearGradient id={id('light')} x2='0' y2='1'>
          <stop offset='0' stop-color='#ffe9b8' />
          <stop offset='0.5' stop-color='#ffcf74' stop-opacity='0.9' />
          <stop offset='1' stop-color='#c98a35' stop-opacity='0.55' />
        </linearGradient>
        <linearGradient id={id('beam')}>
          <stop offset='0' stop-color='#ffe7ad' stop-opacity='0.75' />
          <stop offset='1' stop-color='#ffe7ad' stop-opacity='0' />
        </linearGradient>
      </defs>

      <ellipse class={styles.ground} cx={(rear() + 486) / 2} cy='137' rx={(486 - rear()) / 2} ry='3.4' />
      {livery().behind?.()}
      <For each={livery().humps ?? model().humps}>{(hump) => <RoofHump at={hump} fill={roof()} />}</For>
      <g clip-path={url('shell')}>
        <path d={side()} fill={livery().body} />
        <path d={`M0 ${top()}H506V${model().roof}H0Z`} fill={roof()} />
        {livery().underGlass?.()}
        <path d={model().glass} fill={GLASS} />
        <path d={model().band} fill='#262d36' />
        <Show when={model().framed}>
          <For each={windows()}>{(frame) => <Rect at={frame} r={5} fill={GLASS} />}</For>
        </Show>
        <For each={panes()}>
          {(pane) => (
            <>
              <Rect at={pane} r={model().framed ? 3 : 1.6} fill={PANE} />
              <Show when={!model().framed}>
                <path d={`M${round(pane[0] + pane[2] / 2)} ${pane[1]}v${pane[3]}`} stroke='#000' opacity='0.4' />
              </Show>
            </>
          )}
        </For>
        <path d={model().seams} fill='none' stroke='#000' opacity='0.5' />
        <g class={styles.lit} fill={url('light')}>
          <For each={panes()}>{(pane) => <Rect at={pane} r={model().framed ? 3 : 1.6} />}</For>
          <Show when={model().underSign}>{(pane) => <Rect at={pane()} r={2} />}</Show>
        </g>
        <path d='M34 85L66 18H90L58 85ZM282 85L314 18H324L292 85Z' fill='#fff' opacity='0.06' />
        {livery().overGlass?.()}
        <path d={side()} fill={url('sheen')} />
        <path d={side()} fill={url('ends')} />
      </g>

      <For each={model().wheels}>
        {(x) => (
          <>
            <path d={`M${round(x - 24.5)} 125a24.5 24.5 0 0 1 49 0Z`} fill='currentColor' />
            <path
              d={`M${round(x - 27.5)} 116a28 28 0 0 1 55 0`}
              fill='none'
              stroke='#fff'
              stroke-width='1'
              opacity='0.28'
            />
          </>
        )}
      </For>
      <For each={model().doors}>{(door) => <Doorway door={door} light={url('light')} />}</For>
      <Doorway door={model().front} light={url('light')} rail={model().rail} />

      <Rect at={model().sign} r={2} fill='#07090b' />
      <text class={styles.sign} x={sign().x} y={sign().y} font-size={`${sign().size}`} text-anchor='middle' data-sign>
        {props.sign}
      </text>

      <For each={model().markers}>{(x) => <Rect at={[x, 113, 5, 2.4]} r={0.8} fill='#f3a32b' />}</For>
      <path d={`M${rear()} 92h3.4v13h-3.4Z`} fill='#d8322c' />
      <path d='M477 102Q484 102 485 111L478 110Z' fill='#fff3cf' />
      <path class={styles.lit} d='M486 104L506 98V136L487 114Z' fill={url('beam')} />
      <g transform={model().mirror ? `translate(0 ${model().mirror})` : undefined}>
        <path d='M472 27Q490 22 495.5 31' fill='none' stroke='currentColor' stroke-width='3' stroke-linecap='round' />
        <Rect at={[491.5, 31, 8, 23]} r={3} fill='currentColor' />
      </g>
      <For each={model().wheels}>{(x) => <Wheel x={x} />}</For>
    </svg>
  );
}
