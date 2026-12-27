import type { ReactNode } from "react";
import type { ItemKind } from "../../../types/network";

export interface ItemIconProps {
  kind: ItemKind;
  size?: number;
}

type IconDrawing = () => ReactNode;

/** Fixed colours, not currentColor: every host puts the icon on a white or light-green surface, never on the dark red. */
const INK = "#263238";
const PAPER = "#ffffff";
const MUTED = "#a3aaad";
const GOOD = "#2f8f3a";
const BAD = "#c62828";
const LOOP_GREEN = "#80c241";
const HEADLIGHT = "#ffd54a";
const SLEEPY_FACE = "#ffe9a8";
/** Glyphs are strokes, not <text>: no font dependency, and no stray characters in the surrounding text. */
const GLYPH_WIDTH = "3.8";
const PLUS_MINUS = "M15.5 14.5v11M10 20h11M10 31.5h11";
const TIMES = "m10 19.5 10 10M20 19.5l-10 10";
const DIGITS = {
  1: "M28 19l5-3.5V32",
  2: "M27 20a5 5 0 0 1 10 .3c0 4.2-10 6.7-10 11.7h10.5",
  3: "M27 15.5h9.5l-5.5 6.3a5.2 5.2 0 1 1-4.5 8.2",
} as const;

function tile(fill: string, stroke: string, glyphs: string, glyphColor: string): ReactNode {
  return <>
    <rect x="4" y="4" width="40" height="40" rx="10" fill={fill} stroke={stroke} strokeWidth="3.5" />
    <path d={glyphs} stroke={glyphColor} strokeWidth={GLYPH_WIDTH} />
  </>;
}

const rollAdjust = (digit: keyof typeof DIGITS): ReactNode => tile(PAPER, INK, `${PLUS_MINUS}${DIGITS[digit]}`, INK);

/** Front view of a train, scaled to leave the bottom-right corner free for a badge. */
const train = (): ReactNode => <g transform="translate(-4 0) scale(.92)">
  <path d="M14 39 9 45M34 39l5 6" stroke={INK} strokeWidth="4" />
  <rect x="8" y="3" width="32" height="37" rx="9" fill={INK} />
  <rect x="17" y="7" width="14" height="4" rx="2" fill={PAPER} />
  <path d="M13 17a3 3 0 0 1 3-3h6.5v12H13zM25.5 14H32a3 3 0 0 1 3 3v9h-9.5z" fill={PAPER} />
  <circle cx="15.5" cy="33" r="2.8" fill={HEADLIGHT} />
  <circle cx="32.5" cy="33" r="2.8" fill={HEADLIGHT} />
</g>;

const ITEM_ICON_DRAWINGS: Readonly<Record<ItemKind, IconDrawing>> = {
  // A fork in the line with one branch chosen.
  "route-ticket": () => <>
    <path d="M11 24h7c7 0 6-14 13-14h7M11 24h7c7 0 6 14 13 14h7" stroke={MUTED} strokeWidth="5" />
    <path d="M11 24h7c7 0 6-14 13-14h6" stroke={GOOD} strokeWidth="6" />
    <circle cx="38" cy="10" r="6" fill={PAPER} stroke={GOOD} strokeWidth="4.5" />
    <circle cx="38" cy="38" r="4.5" fill={MUTED} />
    <circle cx="10" cy="24" r="6" fill={PAPER} stroke={INK} strokeWidth="4.5" />
  </>,
  // Two directions with one chosen.
  "direction-ticket": () => <>
    <path d="M7 16h30M29 6l11 10-11 10" stroke={GOOD} strokeWidth="6" />
    <path d="M41 36H13M19 29l-8 7 8 7" stroke={MUTED} strokeWidth="4.5" />
  </>,
  "roll-adjust": () => rollAdjust(1),
  "roll-adjust-2": () => rollAdjust(2),
  "roll-adjust-3": () => rollAdjust(3),
  double: () => tile(GOOD, GOOD, `${TIMES}${DIGITS[2]}`, PAPER),
  // A jump over the small stops.
  rapid: () => <>
    <path d="M6 39h36" stroke={INK} strokeWidth="4" />
    <circle cx="19" cy="39" r="3.2" fill={PAPER} stroke={MUTED} strokeWidth="2.5" />
    <circle cx="29" cy="39" r="3.2" fill={PAPER} stroke={MUTED} strokeWidth="2.5" />
    <circle cx="7.5" cy="39" r="5.5" fill={PAPER} stroke={INK} strokeWidth="4" />
    <circle cx="40.5" cy="39" r="5.5" fill={PAPER} stroke={INK} strokeWidth="4" />
    <path d="M8 26C12 5 34 5 39 23" stroke={GOOD} strokeWidth="6" />
    <path d="m30 20 9.5 6.5L45 16" stroke={GOOD} strokeWidth="5.5" />
  </>,
  // A train back to the Yamanote loop.
  deadhead: () => <>
    {train()}
    <circle cx="35" cy="34" r="12.5" fill={PAPER} />
    <circle cx="35" cy="34" r="8" fill={PAPER} stroke={LOOP_GREEN} strokeWidth="5.5" />
  </>,
  // A document with a shield.
  "delay-certificate": () => <>
    <path d="M9 3h20l9 9v30H9z" fill={PAPER} stroke={INK} strokeWidth="3.5" />
    <path d="M28 3v10h10" stroke={INK} strokeWidth="3" />
    <path d="M15 13h8M15 20h14M15 27h6" stroke={MUTED} strokeWidth="3" />
    <path d="m34 20 11.5 4v8c0 7-5 11.5-11.5 14.5C27.5 43.5 22.5 39 22.5 32v-8z" fill={GOOD} stroke={PAPER} strokeWidth="2.5" />
    <path d="m28.5 32.5 4 4 7.5-8" stroke={PAPER} strokeWidth="3.5" />
  </>,
  // A die inside a turning arrow.
  reroll: () => <>
    <path d="M40.5 17A18.5 18.5 0 1 0 42.5 25" stroke={GOOD} strokeWidth="5.5" />
    <path d="M43 5v13H30" stroke={GOOD} strokeWidth="5.5" />
    <rect x="14.5" y="15.5" width="19" height="19" rx="5" fill={PAPER} stroke={INK} strokeWidth="3.5" />
    <circle cx="20" cy="21" r="2" fill={INK} />
    <circle cx="28" cy="29" r="2" fill={INK} />
  </>,
  // The line at the next stop leads onto the Yamanote loop.
  "transfer-guide": () => <>
    <path d="M3 24h13" stroke={INK} strokeWidth="5" />
    <path d="m11 16 8 8-8 8" stroke={GOOD} strokeWidth="5" />
    <circle cx="32" cy="24" r="11" fill={PAPER} stroke={LOOP_GREEN} strokeWidth="6.5" />
    <path d="m27.5 24.5 3.3 3.3 6-6.8" stroke={INK} strokeWidth="3.5" />
  </>,
  // One short hop to the very next stop.
  local: () => <>
    <path d="M6 37h36" stroke={INK} strokeWidth="4" />
    <circle cx="11" cy="37" r="5.5" fill={PAPER} stroke={INK} strokeWidth="4" />
    <circle cx="37" cy="37" r="5.5" fill={GOOD} stroke={INK} strokeWidth="4" />
    <path d="M11 24C14 12 32 12 36 22" stroke={GOOD} strokeWidth="5.5" />
    <path d="m27.5 20.5 9 4.5 4-9.5" stroke={GOOD} strokeWidth="5" />
  </>,
  delay: () => <>
    <circle cx="21" cy="22" r="17" fill={PAPER} stroke={INK} strokeWidth="4" />
    <path d="M21 12v11l7 4" stroke={INK} strokeWidth="4" />
    <circle cx="36" cy="35" r="11" fill={BAD} stroke={PAPER} strokeWidth="2.5" />
    <path d="M36 29v7" stroke={PAPER} strokeWidth="4" />
    <circle cx="36" cy="41" r="2.2" fill={PAPER} />
  </>,
  suspension: () => <>
    {train()}
    <circle cx="35" cy="34" r="12" fill={BAD} stroke={PAPER} strokeWidth="2.5" />
    <path d="m30.5 29.5 9 9M39.5 29.5l-9 9" stroke={PAPER} strokeWidth="4" />
  </>,
  // The straight way is left for another one.
  detour: () => <>
    <path d="M19 38h24" stroke={MUTED} strokeWidth="4.5" strokeDasharray="1 8" />
    <path d="M8 38h7c12 0 3-25 16-25h8" stroke={BAD} strokeWidth="6" />
    <path d="m32 4 10 9-10 9" stroke={BAD} strokeWidth="5.5" />
    <circle cx="8" cy="38" r="5.5" fill={PAPER} stroke={INK} strokeWidth="4" />
  </>,
  oversleep: () => <>
    <circle cx="20" cy="28" r="16" fill={SLEEPY_FACE} stroke={INK} strokeWidth="3.5" />
    <path d="M9.5 26c1.5 3 5 3 6.5 0M22 26c1.5 3 5 3 6.5 0" stroke={INK} strokeWidth="3" />
    <ellipse cx="19.5" cy="36" rx="3" ry="2.5" fill={INK} />
    <path d="M33 4h11L33 17h11" stroke={PAPER} strokeWidth="9" />
    <path d="M34 4h10L34 16h10" stroke={BAD} strokeWidth="4.5" />
  </>,
};

export function ItemIcon({ kind, size = 24 }: ItemIconProps): React.JSX.Element {
  const drawing: IconDrawing = ITEM_ICON_DRAWINGS[kind];
  return (
    <svg
      className="item-icon"
      width={size}
      height={size}
      viewBox="-1 -1 50 50"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {drawing()}
    </svg>
  );
}
