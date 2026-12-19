import { menuRow } from "@/components/MenuPopover";
import { Toggle } from "@/components/Toggle";

/** A row with an on/off switch, for menus and settings. */
export function SwitchRow({
  icon: Icon,
  label,
  note,
  on,
  disabled,
  onClick,
}: {
  icon: (p: { className?: string }) => React.ReactNode;
  label: string;
  note?: string;
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      className={`${menuRow} disabled:opacity-45`}
      onClick={onClick}
    >
      <Icon className="size-5 shrink-0 text-muted" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span>{label}</span>
        {note && <span className="text-[13px] font-normal text-muted">{note}</span>}
      </span>
      <Toggle on={on} />
    </button>
  );
}
