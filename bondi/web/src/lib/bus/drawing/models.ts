// 1 unit = 2.5 cm, front to the right
export type Box = [x: number, y: number, width: number, height: number];
export type Door = [x: number, width: number, top: number];
export type Hump = [from: number, to: number, top: number];

interface WindowRow {
  top: number;
  height: number;
  panes: [x: number, width: number][];
}

export interface Model {
  shell: string;
  rear?: number;
  above?: number;
  roof: number;
  humps: Hump[];
  glass: string;
  band?: string;
  seams?: string;
  windows: WindowRow[];
  framed?: boolean;
  underSign?: Box;
  sign: Box;
  wheels: number[];
  markers: number[];
  doors: Door[];
  front: Door;
  rail: string;
  mirror?: number;
}

const YUTONG =
  'M6 118V30Q6 13 22 13H456Q463 13 466.5 18.5L474 33Q481 58 483.5 90L484 113Q484 124.5 475 124.5H58L10 121.5Q6 121 6 118Z';

const TORINO =
  'M6 118V25Q6 10 20 10H452Q467 10 471.5 20L478.5 60Q484.5 84 484 106L482.5 119.5Q482 124.5 476 124.5H60L9 121.5Q6 121.2 6 118Z';

export const MODELS = {
  byd: {
    shell: 'M6 124.5V30Q6 4 34 4H450Q473 4 477 25L484 84Q486 101 485 112L483.5 122Q483 124.5 480 124.5Z',
    roof: 25,
    humps: [],
    glass: 'M9.5 25H477L484 84.5V92Q484 97 479 97H474V85.3H9.5Z',
    seams: 'M50 25V85M108 25V85M170 25V85M211 25V38M265.5 25V85M305.5 25V85M343 25V85M419 25V42',
    windows: [
      {
        top: 29,
        height: 52,
        panes: [
          [12, 34],
          [108, 60],
          [171, 38],
          [268, 36],
          [307, 35],
        ],
      },
    ],
    underSign: [345, 53, 72, 28],
    sign: [347, 33, 64, 18],
    wheels: [146.2, 379.1],
    markers: [188.2, 337.1],
    doors: [
      [47.9, 57.6, 38.5],
      [211, 54.5, 38.5],
    ],
    front: [419.4, 54.8, 42],
    rail: '#eab42c',
  },
  yutong: {
    shell: YUTONG,
    roof: 19.5,
    humps: [
      [20, 135, 9],
      [241, 343, 9.5],
    ],
    glass: 'M14.4 84.3L12.5 33Q12.5 19.5 25 19.5H467L474 33Q481 58 483.2 90L483.8 106H474V84.3Z',
    band: 'M13 28.4H471.5L476 42H13Z',
    seams: 'M43 28V84M111.8 42V84M167.3 42V84M310.9 42V84M348.6 42V84M14 70H412',
    windows: [
      {
        top: 42,
        height: 26.5,
        panes: [
          [46.5, 62],
          [113.8, 51.6],
          [169.2, 37],
          [278.7, 30],
          [313.8, 32.2],
          [351.5, 58.8],
        ],
      },
    ],
    sign: [352.5, 43, 57, 17],
    wheels: [141.5, 376],
    markers: [183.5, 334],
    doors: [[214.4, 56.3, 42]],
    front: [415.4, 54.1, 44],
    rail: '#dfe3e7',
  },
  yutongHybrid: {
    shell: YUTONG,
    roof: 20,
    humps: [[225, 440, 8.5]],
    glass: 'M9 20H467L474 33Q481 58 483.2 86H9Z',
    seams: 'M94 20V85M161 20V85M219 20V85M280.5 20V85M345 20V85M9 70H412M9 33H470',
    windows: [
      {
        top: 36,
        height: 31,
        panes: [
          [54, 37],
          [97, 61],
          [229, 49],
          [283, 60],
          [348, 62],
        ],
      },
    ],
    sign: [350.5, 38, 57, 17],
    wheels: [119, 376],
    markers: [257, 334],
    doors: [[163.5, 53, 36]],
    front: [415.5, 53, 36],
    rail: '#eab42c',
  },
  ankai: {
    shell:
      'M6 124.5V26Q6 5 24 5H447Q457 5 463 10.5L471 19Q475 23.5 476 31L483.5 104Q484.5 114 484 120Q483.5 124.5 479.5 124.5Z',
    roof: 15,
    humps: [],
    glass: 'M14 27Q14 15 25 15H454Q461 15 466 20.5L470.5 25.5Q473.5 29 474.2 35L479 85H14Z',
    seams: 'M52 24V85M117 24V85M181 24V85M320 24V85M371 24V85M14 24H470',
    windows: [
      {
        top: 26,
        height: 56,
        panes: [
          [16, 34],
          [54, 61],
          [119, 60],
          [183, 36],
          [281, 37],
          [322, 47],
        ],
      },
    ],
    underSign: [373, 57, 49, 25],
    sign: [358, 28, 62, 18],
    wheels: [127, 394],
    markers: [169, 352],
    doors: [[222, 56, 27]],
    front: [424, 47, 27],
    rail: '#eab42c',
  },
  torino: {
    shell: TORINO,
    roof: 28,
    humps: [],
    glass: 'M14 28H473.5L481 75H14Z',
    windows: [
      {
        top: 30.5,
        height: 41.5,
        panes: [
          [19, 48],
          [124.5, 27],
          [155.5, 60],
          [219.5, 60],
          [283.5, 60],
          [347.5, 64],
        ],
      },
    ],
    framed: true,
    sign: [350, 33, 59, 17],
    wheels: [149.8, 383],
    markers: [191.8, 341],
    doors: [[74, 44, 32]],
    front: [417.5, 47, 32],
    rail: '#dfe3e7',
  },
  lowEntry: {
    shell: TORINO,
    roof: 28,
    humps: [[216, 372, 3]],
    glass: 'M463 21H490V84H478L471.5 60Z',
    windows: [
      {
        top: 31,
        height: 41,
        panes: [
          [17, 26],
          [95, 46],
          [143.5, 60],
          [205.5, 12],
        ],
      },
      {
        top: 31,
        height: 52,
        panes: [
          [274, 62],
          [339, 64],
        ],
      },
    ],
    framed: true,
    sign: [341, 34, 60, 17],
    wheels: [118.5, 383],
    markers: [156, 338],
    doors: [
      [45.5, 45, 42],
      [219, 48, 42],
    ],
    front: [418.5, 47, 42],
    rail: '#dfe3e7',
  },
  midi: {
    shell:
      'M145 120V28Q146 18.5 157 18.5H466Q474 18.5 476 26L483 84Q485 101 484 112L482.5 121Q482 124.5 478 124.5H149.5Q145 124.5 145 120Z',
    rear: 145,
    roof: 24,
    humps: [],
    glass: 'M190 86Q166 85 162 62L158.5 32Q158 24 166 24H476L483.5 86Z',
    seams: 'M214 24V86M268.5 24V86M324.5 24V86M383 24V86M445 24V86',
    windows: [
      {
        top: 34,
        height: 44,
        panes: [
          [168, 44],
          [217, 48],
          [327, 54],
          [386, 57],
        ],
      },
    ],
    sign: [385, 50, 57, 17],
    wheels: [243, 420],
    markers: [166, 377],
    doors: [[271, 52, 36]],
    front: [446, 32, 36],
    rail: '#eab42c',
  },
  double: {
    shell:
      'M6 121L18 -11Q19 -18 27 -18H440Q451 -18 456 -7L470 24Q475 36 476 50L477 88Q484 93 484.5 102V117Q484 124.5 477 124.5H10Q6 124.5 6 121Z',
    above: 34,
    roof: -15,
    humps: [],
    glass: 'M24 -14.8H441L459 17.9H22ZM111 48.4H470V85H111ZM452 -14H476V48H469.5L465.5 26ZM470.5 48H490V89H471.5Z',
    seams:
      'M49.2 -15V18M112.6 -15V18M167.5 -15V18M223 -15V18M280.8 -15V18M324.3 -15V18M371.8 -15V18M421.2 -15V18M168.5 48V85M326 48V85M371 48V85',
    windows: [
      {
        top: 51.5,
        height: 30,
        panes: [
          [113.5, 53],
          [170.5, 56],
          [282, 42],
          [328, 41],
          [373, 47],
        ],
      },
      {
        top: -11.8,
        height: 26.5,
        panes: [
          [26, 21.5],
          [51, 60],
          [114.5, 51.5],
          [169.5, 51.5],
          [225, 54],
          [283, 39.5],
          [326.3, 43.7],
          [373.7, 45.7],
          [423, 21],
        ],
      },
    ],
    sign: [357, 54, 58, 17],
    wheels: [106.2, 169.4, 391.5],
    markers: [209, 356],
    doors: [[229, 50.5, 48.4]],
    front: [423, 45.5, 48.4],
    rail: '#eab42c',
    mirror: 21,
  },
} satisfies Record<string, Model>;

export function signSize(line: string): number {
  return Math.min(15.5, 79 / line.length);
}
