import { friendHue } from "@/lib/friends";

export function FriendAvatar({
  id,
  name,
  online,
  size = "md",
}: {
  id: string;
  name: string;
  online?: boolean;
  size?: "md" | "lg";
}) {
  const hue = friendHue(id);
  const dim = size === "lg" ? "size-11 text-lg" : "size-10 text-base";
  return (
    <span className="relative shrink-0">
      <span
        className={`flex ${dim} items-center justify-center rounded-full font-bold text-white`}
        style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 55%), hsl(${(hue + 50) % 360} 75% 45%))` }}
        aria-hidden
      >
        {name.startsWith("Friend from") ? "F" : name.trim().charAt(0).toUpperCase() || "F"}
      </span>
      {online !== undefined && (
        <span
          className={`absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-2 border-surface ${
            online ? "bg-emerald-400" : "bg-surface-3"
          }`}
          title={online ? "Online" : "Offline"}
        />
      )}
    </span>
  );
}
