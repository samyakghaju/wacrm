import { initialsOf } from "@/components/dashboard/initials";
import { cn } from "@/lib/utils";

const TONES = ["#f7a9c4", "#9fdcbc", "#a9bdfb", "#f6cf7c", "#cdb4f6", "#f5b395"];

/** The same person always gets the same colour. */
export function toneFor(key: string): string {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return TONES[hash % TONES.length];
}

export function InitialsAvatar({
  id,
  name,
  src,
  className,
}: {
  /** Decides the colour, so pass something stable such as the row id. */
  id: string;
  name?: string | null;
  src?: string | null;
  className?: string;
}) {
  const base = cn("size-6 shrink-0 rounded-full", className);
  if (src) {
    // Remote customer picture of unknown origin, so not next/image.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={cn(base, "object-cover")} />;
  }
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex items-center justify-center text-[10px] font-semibold text-black/75",
        base,
      )}
      style={{ backgroundColor: toneFor(id) }}
    >
      {initialsOf(name)}
    </span>
  );
}
