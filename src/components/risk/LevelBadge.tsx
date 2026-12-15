import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import type { Level } from "@/lib/scoring";

const cls: Record<Level, string> = {
  bajo: "bg-level-bajo text-foreground",
  medio: "bg-level-medio text-foreground",
  alto: "bg-level-alto text-foreground",
  critico: "bg-level-critico text-primary-foreground",
};
export const levelBg = cls;

export function LevelBadge({ level, score }: { level: Level; score?: number }) {
  const { t } = useI18n();
  return (
    <span className={cn("inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap", cls[level])}>
      {t(`level_${level}`)}
      {score !== undefined && <span className="opacity-80">· {score.toFixed(1)}</span>}
    </span>
  );
}
