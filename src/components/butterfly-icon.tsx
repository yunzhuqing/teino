export function ButterflyIcon({
  className = "size-4",
  strokeWidth = 1.7,
}: {
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`${className} fill-none stroke-current`}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 12C9.5 6.5 4.5 5 3.5 8.5c-.8 2.8 1.5 5.2 4.5 5.5-2.2.8-3.2 3-1.8 4.8 1.4 1.8 4.4.4 5.8-3.8 1.4 4.2 4.4 5.6 5.8 3.8 1.4-1.8.4-4-1.8-4.8 3-.3 5.3-2.7 4.5-5.5C19.5 5 14.5 6.5 12 12Z" />
    </svg>
  );
}
