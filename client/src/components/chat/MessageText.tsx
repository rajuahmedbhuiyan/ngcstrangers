import { splitLinks } from "@/lib/links";

/** Message text with its links clickable. Links always open in a new tab, so the chat stays open. */
export function MessageText({ text }: { text: string }) {
  return splitLinks(text).map((part, i) =>
    part.href ? (
      <a
        key={i}
        href={part.href}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
        onClick={(e) => e.stopPropagation()} // don't open the reaction bar too
        className="font-medium wrap-anywhere underline decoration-current/50 underline-offset-2 transition-opacity hover:opacity-80"
      >
        {part.text}
      </a>
    ) : (
      part.text
    ),
  );
}
