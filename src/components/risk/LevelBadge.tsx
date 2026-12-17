import { useI18n } from "@/lib/i18n";
import { levelDef, textOn, type LevelKey, type ScaleSet } from "@/lib/scoring";

/** Background and readable text colour of a risk level, from the company's scale set. */
export const levelStyle = (scale: ScaleSet, key: LevelKey) => {
  const color = levelDef(scale, key).color;
  return { backgroundColor: color, color: textOn(color) };
};

export function LevelBadge({ scale, level, detail }: { scale: ScaleSet; level: LevelKey; detail?: string | undefined }) {
  const { loc } = useI18n();
  return (
    <span data-level={level} className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap" style={levelStyle(scale, level)}>
      {loc(levelDef(scale, level).name)}
      {detail && <span className="opacity-80">· {detail}</span>}
    </span>
  );
}
