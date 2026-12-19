/** The on/off switch drawn inside a `role="switch"` button. */
export function Toggle({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${on ? "bg-violet-600" : "bg-surface-3"}`}
    >
      <span
        className={`absolute top-1 left-1 size-5 rounded-full bg-white shadow transition-transform duration-200 ease-out ${
          on ? "translate-x-5" : ""
        }`}
      />
    </span>
  );
}
