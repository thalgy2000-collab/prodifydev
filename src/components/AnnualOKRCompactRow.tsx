import { Objective, getCategoryConfig } from '@/types/okr';
import { ChevronDown, ArrowUpRight } from 'lucide-react';

interface Props {
  objective: Objective;
  progress: number;
  showQuarterBadge?: boolean;
  expanded: boolean;
  onToggle: () => void;
  onOpenInQuarter: (quarter: string, objectiveId: string) => void;
}

const getProgressBadgeClass = (progress: number) => {
  if (progress >= 70) return 'bg-success/10 text-success';
  if (progress >= 40) return 'bg-warning/10 text-warning';
  return 'bg-destructive/10 text-destructive';
};

const getProgressBarClass = (progress: number) => {
  if (progress >= 70) return 'bg-success';
  if (progress >= 40) return 'bg-warning';
  return 'bg-destructive';
};

const AnnualOKRCompactRow = ({
  objective,
  progress,
  showQuarterBadge = false,
  expanded,
  onToggle,
  onOpenInQuarter,
}: Props) => {
  const category = getCategoryConfig(objective.category);
  const shortQuarter = objective.quarter.split(' ')[0];
  const krCount = objective.keyResults.length;

  return (
    <div className="rounded-lg border border-border/80 bg-secondary/25 hover:bg-secondary/50 transition-colors overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="w-full text-left"
        aria-expanded={expanded}
      >
        <div className="px-3 py-2.5 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <span
              className="h-2 w-2 rounded-full mt-1.5 shrink-0"
              style={{ backgroundColor: `hsl(${category.color})` }}
            />
            <span className="text-xs sm:text-sm font-medium text-foreground leading-snug line-clamp-2 break-words text-left">
              {objective.title}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {showQuarterBadge && (
              <span className="rounded px-1.5 py-0.5 text-[11px] font-medium bg-background border border-border text-muted-foreground">
                {shortQuarter}
              </span>
            )}
            <span className={`rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${getProgressBadgeClass(progress)}`}>
              {progress}%
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${expanded ? 'rotate-180' : ''}`}
            />
          </div>
        </div>
        <div className="px-3 pb-2 flex items-center gap-2">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-background">
            <div
              className={`h-full rounded-full transition-all duration-300 ${getProgressBarClass(progress)}`}
              style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
            />
          </div>
          <span className="text-[11px] text-muted-foreground shrink-0">
            {krCount} {krCount === 1 ? 'KR' : 'KRs'}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-border/70 bg-background/50 px-3 py-2.5 space-y-2">
          {objective.keyResults.map(kr => {
            const pct = kr.targetValue > 0
              ? Math.min(100, Math.round((kr.currentValue / kr.targetValue) * 100))
              : 0;
            return (
              <div key={kr.id} className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs text-foreground/90 leading-snug min-w-0 flex-1 break-words">{kr.title}</span>
                  <span className="font-mono text-[11px] text-muted-foreground shrink-0">{pct}%</span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${getProgressBarClass(pct)}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={() => onOpenInQuarter(objective.quarter, objective.id)}
              className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1"
            >
              Editar em {objective.quarter}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AnnualOKRCompactRow;
