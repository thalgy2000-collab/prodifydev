import { Button } from '@/components/ui/button';
import { CalendarRange, ChevronLeft, ChevronRight } from 'lucide-react';

interface Props {
  selectedQuarter: string;
  onQuarterChange: (quarter: string) => void;
  showAnnual?: boolean;
}

const QuarterSelector = ({ selectedQuarter, onQuarterChange, showAnnual = false }: Props) => {
  const annualMatch = selectedQuarter.match(/^ALL\s+(\d{4})$/);
  const quarterMatch = selectedQuarter.match(/^Q(\d)\s+(\d{4})$/);
  const isAnnual = !!annualMatch;
  const activeQ = quarterMatch ? parseInt(quarterMatch[1]) : 1;
  const year = annualMatch
    ? parseInt(annualMatch[1])
    : quarterMatch
      ? parseInt(quarterMatch[2])
      : new Date().getFullYear();

  const changeYear = (delta: number) => {
    const nextYear = year + delta;
    onQuarterChange(isAnnual ? `ALL ${nextYear}` : `Q${activeQ} ${nextYear}`);
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" onClick={() => changeYear(-1)}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="text-sm font-semibold text-foreground min-w-[3rem] text-center">{year}</span>
        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" onClick={() => changeYear(1)}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid grid-cols-4 gap-1.5 sm:gap-2 w-full max-w-2xl">
        {[1, 2, 3, 4].map(q => {
          const isActive = !isAnnual && q === activeQ;
          return (
            <button
              key={q}
              onClick={() => onQuarterChange(`Q${q} ${year}`)}
              className={`rounded-lg px-1.5 sm:px-5 py-2 sm:py-2.5 text-xs sm:text-sm font-medium whitespace-nowrap transition-colors border ${
                isActive
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-secondary text-muted-foreground border-border hover:text-foreground hover:bg-secondary/80'
              }`}
            >
              Q{q} {year}
            </button>
          );
        })}
      </div>
      {showAnnual && (
        <button
          onClick={() => onQuarterChange(`ALL ${year}`)}
          className={`w-full max-w-2xl flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-medium transition-colors border ${
            isAnnual
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-secondary/60 text-muted-foreground border-border hover:text-foreground hover:bg-secondary'
          }`}
          title={`Ver todos os OKRs de ${year}`}
        >
          <CalendarRange className="h-4 w-4 shrink-0" />
          <span>Visão Anual — {year}</span>
        </button>
      )}
    </div>
  );
};

export default QuarterSelector;
