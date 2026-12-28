interface TibebDividerProps {
  withDiamond?: boolean;
  className?: string;
}

/**
 * Restrained architectural hairline divider inspired by highland Tibeb loom borders.
 * Maximum 1 centered 6x6px diamond glyph per chapter break.
 */
export function TibebDivider({
  withDiamond = true,
  className = '',
}: TibebDividerProps) {
  if (!withDiamond) {
    return <hr className={`border-0 tibeb-rule ${className}`} aria-hidden="true" />;
  }

  return (
    <div
      className={`flex items-center gap-4 ${className}`}
      role="separator"
      aria-hidden="true"
    >
      <span className="flex-1 tibeb-rule" />
      <svg
        width="8"
        height="8"
        viewBox="0 0 8 8"
        fill="none"
        className="shrink-0 text-gold-ink"
        aria-hidden="true"
      >
        <path
          d="M4 0.75L7.25 4L4 7.25L0.75 4L4 0.75Z"
          stroke="currentColor"
          strokeWidth="1"
        />
      </svg>
      <span className="flex-1 tibeb-rule" />
    </div>
  );
}
