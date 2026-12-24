/** Stroke icons beside a written label: menu rows and the clear screen's buttons share one set. */
const STROKES = {
  rules: "M8 4C6.4 2.8 4.4 2.6 2 2.8v9.6c2.4-.2 4.4 0 6 1.2 1.6-1.2 3.6-1.4 6-1.2V2.8C11.6 2.6 9.6 2.8 8 4Zm0 0v9.6",
  title: "M2 3.5h12v3a1.5 1.5 0 0 0 0 3v3H2v-3a1.5 1.5 0 0 0 0-3zM10 4v8",
  newGame: "M13 8a5 5 0 1 1-1.5-3.5M13 2v3h-3",
  history: "M2.5 4h1M6 4h7.5M2.5 8h1M6 8h7.5M2.5 12h1M6 12h7.5",
  copy: "M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3",
  share: "M8 10V2M5 4.8 8 2l3 2.8M5 7H3v7h10V7h-2",
  save: "M8 2v7.5M4.8 6.5 8 9.7l3.2-3.2M2.5 11v2.5h11V11",
} as const;

/** The X logo is a filled shape. */
const X_LOGO = "M12.2 1.7h2.1L9.7 7l5.4 7.3h-4.2L7.5 9.9l-3.8 4.4H1.6l4.9-5.6L1.2 1.7h4.4l3 4zm-.7 11.4h1.1L5 2.9H3.7z";

export type ActionIconKind = keyof typeof STROKES | "x";

export function ActionIcon({ kind, className = "menu-row__icon" }: { kind: ActionIconKind; className?: string }): React.JSX.Element {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {kind === "x"
        ? <path d={X_LOGO} fill="currentColor" fillRule="evenodd" />
        : <path d={STROKES[kind]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}
