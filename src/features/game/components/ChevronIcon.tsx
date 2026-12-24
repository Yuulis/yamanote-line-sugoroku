/** Marks a row that opens; CSS turns it when the row is expanded. */
export function ChevronIcon(): React.JSX.Element {
  return (
    <svg className="chevron-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
