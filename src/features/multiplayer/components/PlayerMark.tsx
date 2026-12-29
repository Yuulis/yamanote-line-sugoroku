const SHAPES = [
  <circle key="circle" cx="12" cy="12" r="8.5" />,
  <rect key="square" x="4" y="4" width="16" height="16" rx="2" />,
  <path key="diamond" d="M12 2.5 21.5 12 12 21.5 2.5 12z" />,
  <path key="triangle" d="M12 3 21.5 20h-19z" />,
];

/** A player's sign, by their place in the room: the shape alone tells them apart, the colour helps. */
export function PlayerMark({ index }: { index: number }): React.JSX.Element {
  return (
    <svg className={`player-mark player-mark--${index % SHAPES.length}`} viewBox="0 0 24 24" aria-hidden="true">
      {SHAPES[index % SHAPES.length]}
    </svg>
  );
}
