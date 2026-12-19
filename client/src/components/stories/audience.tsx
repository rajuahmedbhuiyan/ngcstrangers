import { GlobeIcon, LockIcon, PeopleIcon } from "@/components/chat/Icons";
import type { Audience } from "@/lib/stories";

export const AUDIENCES: { id: Audience; label: string; note: string; icon: typeof GlobeIcon }[] = [
  { id: "friends", label: "Friends", note: "Only your friends can see it.", icon: PeopleIcon },
  { id: "everyone", label: "Everyone", note: "Public: your friends and any stranger can see it.", icon: GlobeIcon },
  { id: "me", label: "Only me", note: "Hidden from everyone else.", icon: LockIcon },
];

/** The three choices, side by side. Drawn on black, in both themes. */
export function AudiencePicker({ value, onChange }: { value: Audience; onChange: (a: Audience) => void }) {
  return (
    <div>
      <div role="radiogroup" aria-label="Who can see it" className="grid grid-cols-3 gap-1 rounded-full bg-white/12 p-1">
        {AUDIENCES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            onClick={() => onChange(id)}
            className={`flex items-center justify-center gap-1.5 rounded-full py-2.5 text-sm font-semibold transition-colors duration-200 ${
              value === id ? "bg-white text-black" : "text-white/80"
            }`}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-center text-[13px] text-white/70">{AUDIENCES.find((a) => a.id === value)!.note}</p>
    </div>
  );
}
