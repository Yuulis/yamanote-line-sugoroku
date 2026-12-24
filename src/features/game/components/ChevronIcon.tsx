const PATHS = {
  /** Folds open below: points down when closed, and CSS turns it up when open. */
  disclosure: "M3.5 6 8 10.5 12.5 6",
  /** Leads to another screen or dialog. */
  link: "M6 3.5 10.5 8 6 12.5",
} as const;

export function ChevronIcon({ kind = "disclosure" }: { kind?: keyof typeof PATHS }): React.JSX.Element {
  return (
    <svg className={`chevron-icon chevron-icon--${kind}`} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d={PATHS[kind]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
