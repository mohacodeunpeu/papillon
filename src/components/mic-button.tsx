interface Props {
  label: string;
  recording: boolean;
  level: number;
  busy?: boolean;
  disabled: boolean;
  onClick: () => void;
}

/** The ring follows the real microphone level. */
export function MicButton({ label, recording, level, busy = false, disabled, onClick }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`grid size-14 shrink-0 place-items-center rounded-full transition-colors disabled:opacity-60 ${
        recording ? "bg-alarm text-night" : "bg-ink text-night hover:bg-white"
      } ${busy ? "animate-pulse" : ""}`}
      style={{ boxShadow: recording ? `0 0 0 ${3 + level * 16}px #ff9a8b44` : undefined }}
    >
      <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true">
        {recording ? (
          <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor" />
        ) : (
          <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
            <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
          </g>
        )}
      </svg>
    </button>
  );
}
