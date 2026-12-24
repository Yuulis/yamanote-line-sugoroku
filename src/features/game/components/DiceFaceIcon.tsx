import { dicePipCells, isDiceFace } from "./DiceTumble";

const FACE_SIZE = 36;
const PIP_OFFSETS = [10, 18, 26] as const;
const PIP_RADIUS = 3;
const SINGLE_PIP_RADIUS = 5;

/** One flat die face, drawn like the tumbling dice. Decorative: the caller words the roll for assistive technology. */
export function DiceFaceIcon({ face, size = 32 }: { face: number; size?: number }): React.JSX.Element {
  if (!isDiceFace(face)) return <span className="dice-face dice-face--text" aria-hidden="true">{face}</span>;
  return (
    <svg className="dice-face" data-face={face} width={size} height={size} viewBox={`0 0 ${FACE_SIZE} ${FACE_SIZE}`} aria-hidden="true" focusable="false">
      <rect className="dice-face__body" x="1.5" y="1.5" width="33" height="33" rx="7" />
      {dicePipCells(face).map((cell) => (
        <circle
          key={cell}
          className={`dice-face__pip${face === 1 ? " dice-face__pip--single" : ""}`}
          cx={PIP_OFFSETS[(cell - 1) % 3]}
          cy={PIP_OFFSETS[Math.floor((cell - 1) / 3)]}
          r={face === 1 ? SINGLE_PIP_RADIUS : PIP_RADIUS}
        />
      ))}
    </svg>
  );
}
