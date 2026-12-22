import {For, type JSX} from 'solid-js';
import type {Hump, MODELS} from './models';

interface Livery {
  model: keyof typeof MODELS;
  kind: 'eléctrica' | 'híbrida' | 'diésel' | 'turística';
  body: string;
  roof?: string;
  humps?: Hump[];
  behind?: () => JSX.Element;
  underGlass?: () => JSX.Element;
  overGlass?: () => JSX.Element;
}

const RED = '#c4202f';
const NAVY = '#1d2b55';
const GREEN = '#0f8a4b';
const BLUE = '#0a72c9';
const ORANGE = '#ef6f1e';

function Lettering(props: {
  x: number;
  y: number;
  size: string;
  width: number;
  fill: string;
  italic?: boolean;
  light?: boolean;
  children: string;
}) {
  return (
    <text
      x={props.x}
      y={props.y}
      font-size={props.size}
      font-weight={props.light ? '400' : '700'}
      font-style={props.italic ? 'italic' : undefined}
      textLength={props.width}
      lengthAdjust='spacingAndGlyphs'
      fill={props.fill}>
      {props.children}
    </text>
  );
}

function Slogan(props: {
  x: number;
  y?: number;
  size?: number;
  width: number;
  fill: string;
  slashes: string;
  children: string;
}) {
  const y = () => props.y ?? 23.9;
  const size = () => props.size ?? 6;
  const scale = () => size() / 6;
  return (
    <>
      <path
        d='M0-4.7h3.4l3 4.6h-3.4zM4.6-4.7h3.4l3 4.6h-3.4z'
        transform={`translate(${props.x - 20 * scale()} ${y()}) scale(${scale()})`}
        fill={props.slashes}
      />
      <Lettering x={props.x} y={y()} size={`${size()}`} width={props.width} fill={props.fill}>
        {props.children}
      </Lettering>
    </>
  );
}

function Plug(props: {cable: string; width: number; at: string}) {
  return (
    <g fill='none' stroke='#fff' opacity='0.9'>
      <path d={props.cable} stroke-width={props.width} />
      <g transform={props.at}>
        <path d='M0 0a7.2 7.2 0 0 1 7.2-7.2H10V7.2H7.2A7.2 7.2 0 0 1 0 0Z' fill='#fff' stroke='none' />
        <path d='M10-4.7h7.5M10 0h7.5M10 4.7h7.5' stroke-width='2.3' stroke-linecap='round' />
      </g>
    </g>
  );
}

const yutongPlug = () => (
  <Plug
    cable='M353 117H320a5.2 5.2 0 0 1 0-10.4H331a5.2 5.2 0 0 0 0-10.4H312'
    width={3}
    at='translate(313 96.2) scale(-1.35 1.35)'
  />
);

export const LIVERIES: Record<string, Livery> = {
  'cutcsa-diesel': {
    model: 'lowEntry',
    kind: 'diésel',
    body: '#eef1f3',
    underGlass: () => (
      <>
        <path d='M0 104.5H506V130H0Z' fill={NAVY} />
        <path d='M87.5 117.3a31 31 0 0 1 62 0ZM352 117.3a31 31 0 0 1 62 0Z' fill={NAVY} />
        <path d='M0 85.5H219V90H0ZM267 85.5H315V90H267ZM344 85.5H418V90H344Z' fill={RED} />
      </>
    ),
    overGlass: () => (
      <>
        <Slogan x={104} y={24.5} size={9} width={142} fill={NAVY} slashes={RED}>
          RUMBO A LOS 100 AÑOS
        </Slogan>
        <Slogan x={296} y={24.5} size={9} width={124} fill={RED} slashes={NAVY}>
          AIRE ACONDICIONADO
        </Slogan>
        <Lettering x={60} y={38.5} size='5.5' width={16} fill={NAVY}>
          BAJAR
        </Lettering>
        <Lettering x={235} y={38.5} size='5.5' width={16} fill={NAVY}>
          BAJAR
        </Lettering>
        <Lettering x={434} y={38.5} size='5.5' width={16} fill={NAVY}>
          SUBIR
        </Lettering>
        <path d='M321.5 90A8 8.5 0 0 1 337.5 87Q329 85 321.5 90Z' fill='#7cc3ea' />
        <path d='M321.8 92Q329 86 337.5 88.500A8 8.5 0 0 1 324 95Z' fill={NAVY} />
        <Lettering x={320} y={102.8} size='6.5' width={19} fill={RED}>
          Cutcsa
        </Lettering>
      </>
    ),
  },
  'cutcsa-electrico': {
    model: 'byd',
    kind: 'eléctrica',
    body: '#a8d3f1',
    roof: '#b6dbf5',
    underGlass: () => (
      <>
        <path d='M0 112H506V117H0Z' fill={RED} />
        <path d='M0 119.5H474V113H506V130H0Z' fill={NAVY} />
      </>
    ),
    overGlass: () => (
      <>
        <Slogan x={98} width={35} fill={RED} slashes={RED}>
          PISO BAJO
        </Slogan>
        <Slogan x={163} width={72} fill={RED} slashes={NAVY}>
          AIRE ACONDICIONADO
        </Slogan>
        <Slogan x={265} width={88} fill={NAVY} slashes={RED}>
          RUMBO A LOS 100 AÑOS
        </Slogan>
        <Slogan x={388} width={52} fill={GREEN} slashes={NAVY}>
          100% ELÉCTRICO
        </Slogan>
        <Plug cable='M106 107H177a2.8 2.8 0 0 0 0-5.6H115a3.2 3.2 0 0 1 0-6.4H182' width={2.3} at='translate(181 95)' />
      </>
    ),
  },
  'coetc-electrico': {model: 'yutong', kind: 'eléctrica', body: '#d8142a', overGlass: yutongPlug},
  'coetc-hibrido': {
    model: 'yutongHybrid',
    kind: 'híbrida',
    body: '#d3ccab',
    roof: '#eef0f0',
    underGlass: () => (
      <>
        <path d='M0 0H9V130H0ZM470 0H506V130H470Z' fill='#eef0f0' />
        <path d='M9 16.8H466V20H9ZM9 85H470V90H9ZM9 108H470V130H9Z' fill='#c3281f' />
        <path d='M13 94V117M17 94V117M21 94V117M25 94V117M29 94V117M33 94V117' stroke='#4a3a2c' stroke-width='1.8' />
      </>
    ),
    overGlass: () => <path d='M464 19L471 33.5Q476.5 57 478.5 87' fill='none' stroke='#eef0f0' stroke-width='2.2' />,
  },
  ucot: {
    model: 'yutong',
    kind: 'eléctrica',
    body: '#f2e21a',
    underGlass: () => <path d='M0 106H506V130H0Z' fill='#1c56a8' />,
    overGlass: yutongPlug,
  },
  come: {model: 'yutong', kind: 'eléctrica', body: '#55b83b', overGlass: yutongPlug},
  copsa: {
    model: 'yutong',
    kind: 'diésel',
    body: '#e8481c',
    humps: [],
    underGlass: () => (
      <>
        <path d='M184 84H506V130H169.6ZM264 0H506V19.5H257Z' fill='#f4f3f0' />
        <path d='M184 84h5l-14.4 46h-5ZM264 0h7l-7 19.5h-7Z' fill='#f3b9a6' />
        <path d='M362 84.3Q340 112 272 124.5V130H506V84.3ZM389 0H506V19.5H395Z' fill='#a5132c' />
        <path d='M360.5 84.3Q338.5 111 270 124.5' fill='none' stroke='#e79aa7' stroke-width='4' />
        <path d='M384 0h6l6 19.5h-6Z' fill='#e79aa7' />
      </>
    ),
    overGlass: () => (
      <>
        <Lettering x={290.5} y={97} size='13' width={42} fill='#d81f2a' italic>
          COPSA
        </Lettering>
        <path d='M60 103.5h20M96 103.5h20M292 103.5h45' stroke='#fff' stroke-width='2.2' />
        <path d='M60 103.5h20M96 103.5h20M292 103.5h45' stroke='#d9202b' stroke-width='2.2' stroke-dasharray='5' />
      </>
    ),
  },
  codesa: {
    model: 'ankai',
    kind: 'eléctrica',
    body: '#d51224',
    overGlass: () => (
      <>
        <path d='M24 13.6H461' stroke='#fff' stroke-width='0.9' />
        <Lettering x={64} y={12.6} size='6.6' width={226} fill='#fff' italic>
          UNIDAD ECOLÓGICA · AIRE ACONDICIONADO
        </Lettering>
        <Lettering x={300} y={101} size='13' width={54} fill='#fff' italic>
          CODESA
        </Lettering>
        <path d='M31 113C22 106 18 99 19 89q8 3 11.5 10Q32 88 40 79q8 12 7.5 20.5Q46 108 31 113Z' fill='#fff' />
        <path d='M31 113Q30.5 103 26 97M31 113Q35 101 40.5 94' fill='none' stroke='#d51224' stroke-width='1.4' />
        <path d='M21.5 35.5h6M16.5 37.5h16v31h-16Z' fill='none' stroke='#fff' stroke-width='1.5' />
        <For each={[41, 49.5, 58]}>{(y) => <rect x='19' y={y} width='11' height='7' rx='0.8' fill='#fff' />}</For>
      </>
    ),
  },
  solantigua: {
    model: 'torino',
    kind: 'diésel',
    body: '#e2401f',
    overGlass: () => (
      <>
        <path d='M374 85A10 10 0 0 1 394 85' fill='none' stroke='#fff' stroke-width='4.4' stroke-dasharray='1.3 1.44' />
        <Lettering x={362.5} y={91.5} size='6.4' width={43} fill='#fff'>
          SOL ANTIGUA
        </Lettering>
        <path d='M24 106.5H60' stroke='#9c2711' stroke-width='21' stroke-dasharray='1.7' />
      </>
    ),
  },
  zeballos: {
    model: 'ankai',
    kind: 'eléctrica',
    body: '#f4f5f6',
    underGlass: () => (
      <>
        <path d='M0 15H252L240 130H0Z' fill='#1d3fa3' />
        <path d='M252 15H316L304 130H240Z' fill='#f6d21d' />
      </>
    ),
  },
  codeleste: {
    model: 'midi',
    kind: 'eléctrica',
    body: '#f6f7f8',
    roof: BLUE,
    behind: () => <path d='M310 19Q314 9.5 324 9H420Q430 9.5 438 19Z' fill='#dde3e8' />,
    underGlass: () => (
      <>
        <path
          d='M140 18H170V64Q156 55 140 54ZM210 85H436Q420 87 404 95Q388 101 357 99.5Q340 99 322 105H290L272 95Q256 92 238 93Q221 94 210 85Z'
          fill={BLUE}
        />
        <path d='M140 55Q156 56 170 65M192 86.5Q214 97 238 95T276 96' fill='none' stroke={ORANGE} stroke-width='3.4' />
        <path d='M322 106.5Q340 100 357 101T404 96.5Q420 89 438 86' fill='none' stroke={ORANGE} stroke-width='3' />
      </>
    ),
    overGlass: () => (
      <>
        <Lettering x={333} y={42} size='8' width={46} fill='#fff'>
          100% eléctrico
        </Lettering>
        <Lettering x={387} y={42} size='8' width={36} fill='#fff'>
          Aire limpio
        </Lettering>
        <path d='M426 42Q425 34 433 33Q434 40 426 42ZM433 42Q433 37 439 36Q440 41 433 42Z' fill='#4fb04a' />
        <Lettering x={340} y={97.5} size='14' width={47} fill='#fff' italic>
          CodelEst
        </Lettering>
        <Lettering x={387.5} y={97.5} size='14' width={8} fill={ORANGE} italic>
          e
        </Lettering>
        <path
          d='M186 127Q196 120 206 114.5Q213 110 211 106.5Q208 103 202 107.5Q195 114 197.5 119.500Q201 124 212 118'
          fill='none'
          stroke={ORANGE}
          stroke-width='4.4'
        />
      </>
    ),
  },
  turistico: {
    model: 'double',
    kind: 'turística',
    body: '#93cbe6',
    roof: '#a9d8ee',
    behind: () => (
      <>
        <path d='M18 -14L25 -30L31 -26L36 -31L42 -27L48 -32L54 -27L60 -31L64 -25L78 -14Z' fill='#7f858b' />
        <path
          d='M28 -16L31 -26M38 -16L42 -27M50 -16L54 -27M60 -16L64 -25'
          fill='none'
          stroke='#50565c'
          stroke-width='1.6'
        />
      </>
    ),
    underGlass: () => <path d='M0 85H506V130H0Z' fill='#6db6dd' />,
    overGlass: () => (
      <>
        <Lettering x={150} y={37} size='14' width={143} fill='#fff' light>
          DESCUBRÍ MONTEVIDEO
        </Lettering>
        <Lettering x={299} y={37} size='14' width={117} fill='#fff'>
          EN CUERPO Y ALMA
        </Lettering>
        <circle cx='441' cy='33' r='11' fill='none' stroke='#fff' stroke-width='1.2' stroke-dasharray='2.6 0.9' />
        <path d='M440.2 40V34Q433 35 434 30Q435 25.5 441 25.500T448 30Q449 35 441.8 34V40Z' fill='#fff' />
        <path d='M62 33l4-4 4 4-4 4zM71 33l4-4 4 4-4 4zM80 33l4-4 4 4-4 4z' fill='#fff' />
        <Lettering x={91} y={35.6} size='7' width={43} fill='#fff'>
          MONTEVIDEO
        </Lettering>
        <path d='M20 52V80M23 52V80M26 52V80M29 52V80M32 52V80' stroke='#1f2b36' stroke-width='1.5' />
        <path d='M0 124.500V94L26 82L52 94V97H76V124.500Z' fill='#d3c6ae' />
        <path d='M0 97H52M0 121H78' stroke='#a99a7e' stroke-width='2' />
        <path
          d='M8 99V120M16 99V120M24 99V120M32 99V120M40 99V120M48 99V120M58 102V118M66 102V118'
          stroke='#8d7f66'
          stroke-width='3'
        />
        <path
          d='M141 126V84H145V72H148V63Q148 57 153 54L154.5 47L156 54Q161 57 161 63V72H164V84H168V126Z'
          fill='#cbbda3'
        />
        <path d='M145 84H164M148 72H161M148 64H161' stroke='#8d7f66' stroke-width='1.6' />
        <path d='M147 88V98M151 75V98M154.5 66V98M158 75V98M162 88V98' stroke='#75684f' stroke-width='1.3' />
        <path d='M196 126V108H208V104H229V126Z' fill='#b87446' />
        <path d='M200 112V122M205 112V122M212 109V122M217 109V122M222 109V122' stroke='#7c4524' stroke-width='2' />
        <path d='M288 125V80' stroke='#eef2f4' stroke-width='2.4' />
        <ellipse cx='325' cy='109' rx='37' ry='12.5' fill='#e8eef2' />
        <ellipse cx='325' cy='110' rx='30' ry='9.5' fill='#4d9fd0' />
        <ellipse cx='325' cy='111.5' rx='23' ry='6.5' fill='#4f9e4a' />
        <path d='M325 105V118' stroke='#dff0dc' stroke-width='0.9' />
        <path
          d='M280 126Q284 118 291 121Q298 116 305 121.500Q318 119 326 122Q340 118 350 121Q360 116 372 122V126Z'
          fill='#5b7046'
        />
      </>
    ),
  },
};

const FLEETS: Record<string, string[]> = {
  cutcsa: ['cutcsa-electrico', 'cutcsa-diesel'],
  coetc: ['coetc-electrico', 'coetc-hibrido'],
};

const ELECTRIC = /^(E\d+|D1)$/;

export function liveriesOf(company: string | undefined, line: string): string[] {
  if (!company) return [];
  if (company === 'cutcsa' && line.startsWith('BT')) return ['turistico'];
  if (company === 'cutcsa' && ELECTRIC.test(line)) return ['cutcsa-electrico'];
  return FLEETS[company] ?? (company in LIVERIES ? [company] : []);
}
