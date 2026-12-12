import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Objective } from '@/types/okr';
import {
  computeWrappedStats,
  buildWrappedShareText,
  downloadWrappedCardPng,
  shareWrappedCardToInstagram,
} from '@/lib/wrappedStats';
import {
  Sparkles,
  Trophy,
  Crown,
  Flame,
  Play,
  Pause,
  X,
  ChevronLeft,
  ChevronRight,
  Download,
  Copy,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onClose: () => void;
  year: number;
  productName: string;
  objectives: Objective[];
}

const SLIDE_COUNT = 7;
const SLIDE_DURATION_MS = 7000;

const SLIDE_GRADIENTS = [
  'bg-gradient-to-br from-[#1e1b4b] via-[#6d28d9] to-[#db2777]',
  'bg-gradient-to-br from-[#022c22] via-[#047857] to-[#0f172a]',
  'bg-gradient-to-br from-[#0c4a6e] via-[#1d4ed8] to-[#1e1b4b]',
  'bg-gradient-to-br from-[#7c2d12] via-[#ea580c] to-[#be123c]',
  'bg-gradient-to-br from-[#3b0764] via-[#9333ea] to-[#1e1b4b]',
  'bg-gradient-to-br from-[#09090b] via-[#14532d] to-[#052e16]',
  'bg-gradient-to-br from-[#09090b] via-[#1e1b4b] to-[#064e3b]',
];

function useCountUp(target: number, active: boolean, durationMs = 700) {
  const [val, setVal] = useState(0);

  useEffect(() => {
    if (!active) {
      setVal(0);
      return;
    }
    if (target <= 0) {
      setVal(0);
      return;
    }
    let start: number | null = null;
    let rafId = 0;

    const tick = (now: number) => {
      if (start === null) start = now;
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(Math.round(eased * target));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, active, durationMs]);

  return val;
}

const AnnualOKRWrappedModal = ({ open, onClose, year, productName, objectives }: Props) => {
  const stats = useMemo(
    () => computeWrappedStats(year, productName, objectives),
    [year, productName, objectives],
  );

  const [slideIndex, setSlideIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [sharing, setSharing] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipedRef = useRef(false);

  // Reset story when opened
  useEffect(() => {
    if (open) {
      setSlideIndex(0);
      setIsPaused(false);
      setProgress(0);
      setSharing(false);
    }
  }, [open, year]);

  // Lock background body scroll while open
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const goNext = useCallback(() => {
    setSlideIndex(prev => {
      if (prev >= SLIDE_COUNT - 1) return prev;
      setProgress(0);
      return prev + 1;
    });
  }, []);

  const goPrev = useCallback(() => {
    setSlideIndex(prev => {
      if (prev <= 0) {
        setProgress(0);
        return 0;
      }
      setProgress(0);
      return prev - 1;
    });
  }, []);

  const handleReplay = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setSlideIndex(0);
    setProgress(0);
    setIsPaused(false);
  }, []);

  // Auto-advance timer (StrictMode-safe: never calls another setter inside state updater)
  useEffect(() => {
    if (!open || isPaused) return;
    const stepMs = 50;
    const increment = (stepMs / SLIDE_DURATION_MS) * 100;

    const timer = window.setInterval(() => {
      setProgress(prev => Math.min(100, prev + increment));
    }, stepMs);

    return () => window.clearInterval(timer);
  }, [open, isPaused, slideIndex]);

  useEffect(() => {
    if (!open || isPaused || progress < 100) return;
    if (slideIndex < SLIDE_COUNT - 1) {
      setSlideIndex(idx => Math.min(SLIDE_COUNT - 1, idx + 1));
      setProgress(0);
    }
  }, [open, isPaused, progress, slideIndex]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPaused(p => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, goNext, goPrev]);

  const animAvg = useCountUp(stats.annualAverage, open && slideIndex === 1);
  const animObjs = useCountUp(stats.totalObjectives, open && slideIndex === 1);
  const animKRs = useCountUp(stats.totalKRs, open && slideIndex === 1);
  const animDone = useCountUp(stats.completedKRs, open && slideIndex === 1);

  if (!open) return null;

  const handleCardTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (swipedRef.current) {
      swipedRef.current = false;
      return;
    }
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    if (clickX < rect.width * 0.28) {
      goPrev();
    } else {
      goNext();
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    swipedRef.current = false;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = e.changedTouches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      swipedRef.current = true;
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  const handleDownloadPng = (e: React.MouseEvent) => {
    e.stopPropagation();
    downloadWrappedCardPng(stats);
    toast.success('Cartão salvo em PNG!');
  };

  const handleShareInstagram = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (sharing) return;
    setSharing(true);
    try {
      const result = await shareWrappedCardToInstagram(stats);
      if (result === 'downloaded') {
        toast.success('Imagem 9:16 salva! Abra o Instagram e publique nos Stories.');
      } else if (result === 'error') {
        toast.error('Não foi possível gerar a imagem para compartilhar.');
      }
    } finally {
      setSharing(false);
    }
  };

  const handleCopySummary = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(buildWrappedShareText(stats));
      toast.success('Resumo copiado!');
    } catch {
      toast.error('Não foi possível copiar o resumo.');
    }
  };

  const gradientClass = SLIDE_GRADIENTS[slideIndex] || SLIDE_GRADIENTS[0];

  return createPortal(
    <div
      className="fixed inset-0 z-[100] h-[100dvh] w-full flex items-center justify-center bg-black/90 backdrop-blur-md p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Prodify Wrapped ${year}`}
    >
      {/* Desktop Left Navigation Arrow */}
      <button
        type="button"
        onClick={goPrev}
        disabled={slideIndex === 0}
        aria-label="Slide anterior"
        className="hidden sm:flex mr-4 h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-25 disabled:pointer-events-none transition-colors"
      >
        <ChevronLeft className="h-6 w-6" />
      </button>

      {/* Main Story Frame */}
      <div
        onClick={handleCardTap}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`relative w-full h-full sm:h-[min(860px,92dvh)] sm:max-w-[440px] sm:rounded-3xl overflow-hidden shadow-2xl border-0 sm:border sm:border-white/15 flex flex-col select-none text-white transition-colors duration-500 ${gradientClass}`}
      >
        {/* Floating Ambient Blurred Orbs */}
        <div className="pointer-events-none absolute -top-20 -left-16 h-64 w-64 rounded-full bg-white/15 blur-3xl animate-wrapped-float" />
        <div
          className="pointer-events-none absolute -bottom-24 -right-16 h-72 w-72 rounded-full bg-emerald-400/20 blur-3xl animate-wrapped-float"
          style={{ animationDelay: '-3.5s' }}
        />

        {/* Top Progress Bars + Controls */}
        <div className="relative z-20 shrink-0">
          <div className="flex gap-1.5 px-4 pt-[max(0.875rem,env(safe-area-inset-top))]">
            {Array.from({ length: SLIDE_COUNT }).map((_, i) => {
              const fill = i < slideIndex ? 100 : i === slideIndex ? progress : 0;
              return (
                <div key={i} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
                  <div
                    className="h-full bg-white rounded-full transition-[width] duration-75"
                    style={{ width: `${fill}%` }}
                  />
                </div>
              );
            })}
          </div>

          <div className="px-4 pt-3 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-black/30 backdrop-blur-sm px-3 py-1 text-xs font-medium text-white/90 border border-white/10 min-w-0">
              <Sparkles className="h-3.5 w-3.5 text-amber-300 shrink-0" />
              <span className="truncate max-w-[180px] sm:max-w-[200px]">
                {productName} • {year}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setIsPaused(p => !p);
                }}
                aria-label={isPaused ? 'Retomar apresentação' : 'Pausar apresentação'}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-black/35 hover:bg-black/55 text-white transition-colors"
              >
                {isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onClose();
                }}
                aria-label="Fechar retrospectiva"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-black/35 hover:bg-black/55 text-white transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Slide Body */}
        <div
          key={slideIndex}
          className="relative z-10 flex-1 min-h-0 flex flex-col justify-between px-4 sm:px-6 py-4 sm:py-5 overflow-y-auto overscroll-contain"
        >
          {/* SLIDE 0: Capa */}
          {slideIndex === 0 && (
            <div className="my-auto space-y-6 text-left animate-wrapped-pop">
              <span className="inline-block rounded-full bg-white/15 border border-white/20 px-3.5 py-1 text-xs font-bold tracking-widest uppercase">
                PRODIFY WRAPPED {year}
              </span>
              <h2 className="font-['Outfit'] text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.08]">
                Sua Retrospectiva {year}
              </h2>
              <p className="text-base text-white/85 leading-relaxed">
                <strong className="text-white">{productName}</strong> • Um ano de decisões, entregas e evolução contínua.
              </p>
              <div className="inline-flex items-center gap-2 rounded-2xl bg-black/25 backdrop-blur-md border border-white/15 px-4 py-3 text-sm font-medium">
                <Sparkles className="h-4 w-4 text-amber-300 shrink-0" />
                <span>
                  {stats.totalObjectives} objetivos • {stats.totalKRs} KRs acompanhados
                </span>
              </div>
            </div>
          )}

          {/* SLIDE 1: Os Grandes Números */}
          {slideIndex === 1 && (
            <div className="my-auto space-y-6 animate-wrapped-pop">
              <div>
                <span className="text-xs font-bold tracking-widest uppercase text-emerald-300">
                  EM NÚMEROS
                </span>
                <div className="mt-2 font-['Outfit'] text-6xl sm:text-7xl font-extrabold tracking-tight">
                  {animAvg}%
                </div>
                <p className="text-sm text-white/80 mt-1">média de atingimento anual em {year}</p>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-4 flex items-center justify-between">
                  <span className="text-sm text-white/85">Objetivos definidos</span>
                  <span className="font-['Outfit'] text-3xl font-bold">{animObjs}</span>
                </div>
                <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-4 flex items-center justify-between">
                  <span className="text-sm text-white/85">Key Results rastreados</span>
                  <span className="font-['Outfit'] text-3xl font-bold">{animKRs}</span>
                </div>
                <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-4 flex items-center justify-between">
                  <span className="text-sm text-white/85">Metas cravadas em 100%</span>
                  <span className="font-['Outfit'] text-3xl font-bold text-emerald-300">{animDone}</span>
                </div>
              </div>
            </div>
          )}

          {/* SLIDE 2: A Curva do Seu Ano */}
          {slideIndex === 2 && (
            <div className="my-auto space-y-5 animate-wrapped-pop">
              <div>
                <span className="text-xs font-bold tracking-widest uppercase text-sky-300">
                  SUA TRAJETÓRIA TRIMESTRAL
                </span>
                <h2 className="mt-1 font-['Outfit'] text-3xl font-extrabold tracking-tight leading-tight">
                  {stats.peakQuarter
                    ? `Seu auge foi o ${stats.peakQuarter.label}`
                    : `Evolução de ${year}`}
                </h2>
                {stats.peakQuarter && (
                  <p className="text-sm text-white/80 mt-1">
                    Atingindo <strong className="text-white">{stats.peakQuarter.progress}%</strong> de execução média nesse trimestre.
                  </p>
                )}
              </div>

              <div className="rounded-2xl bg-black/25 backdrop-blur-md border border-white/15 p-4 sm:p-5">
                <div className="grid grid-cols-4 gap-2 sm:gap-3 items-end pt-2">
                  {stats.quarters.map((qStat, idx) => {
                    const isPeak = stats.peakQuarter?.q === qStat.q && qStat.count > 0;
                    const barHeightPct = qStat.count === 0 ? 6 : Math.max(10, qStat.progress);
                    return (
                      <div key={qStat.label} className="flex flex-col items-center justify-end gap-1.5">
                        <div className="min-h-[36px] flex flex-col items-center justify-end">
                          {isPeak && <Crown className="h-4 w-4 text-amber-300 mb-0.5" />}
                          <span className="font-mono text-xs font-bold">
                            {qStat.count === 0 ? '—' : `${qStat.progress}%`}
                          </span>
                        </div>
                        <div className="w-full h-28 flex items-end">
                          <div
                            className={`w-full rounded-t-xl animate-wrapped-bar-y ${
                              isPeak
                                ? 'bg-gradient-to-t from-emerald-500 to-lime-300 shadow-[0_0_20px_rgba(163,230,53,0.45)]'
                                : 'bg-white/35'
                            }`}
                            style={{
                              height: `${barHeightPct}%`,
                              animationDelay: `${idx * 110}ms`,
                            }}
                          />
                        </div>
                        <div className="text-center">
                          <div className={`text-xs font-bold ${isPeak ? 'text-lime-300' : 'text-white'}`}>
                            {qStat.shortLabel}
                          </div>
                          <div className="text-[11px] text-white/65">{qStat.count} obj</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {stats.comeback && (
                <div className="rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 px-4 py-3 text-sm font-medium">
                  🚀 Maior virada: <strong>+{stats.comeback.delta} pts</strong> de{' '}
                  {stats.comeback.from.shortLabel} para {stats.comeback.to.shortLabel}!
                </div>
              )}
            </div>
          )}

          {/* SLIDE 3: Hall da Fama */}
          {slideIndex === 3 && (
            <div className="my-auto space-y-4 animate-wrapped-pop">
              <div>
                <span className="text-xs font-bold tracking-widest uppercase text-amber-200">
                  HALL DA FAMA • 100%
                </span>
                <h2 className="mt-1 font-['Outfit'] text-3xl font-extrabold tracking-tight leading-tight">
                  Suas maiores vitórias do ano
                </h2>
              </div>

              <div className="space-y-2.5">
                {stats.completedKRList.length > 0 ? (
                  stats.completedKRList.slice(0, 5).map((item, i) => (
                    <div
                      key={item.id}
                      className="animate-wrapped-pop flex items-start justify-between gap-2.5 rounded-xl bg-black/25 backdrop-blur-md border border-white/15 p-3"
                      style={{ animationDelay: `${i * 90}ms` }}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Trophy className="h-4 w-4 text-amber-300 mt-0.5 shrink-0" />
                        <span className="text-xs sm:text-sm font-medium leading-snug line-clamp-2">
                          {item.title}
                        </span>
                      </div>
                      <span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-bold">
                        {item.shortQuarter}
                      </span>
                    </div>
                  ))
                ) : stats.topObjectives.length > 0 ? (
                  stats.topObjectives.map((obj, i) => (
                    <div
                      key={obj.id}
                      className="animate-wrapped-pop flex items-start justify-between gap-2.5 rounded-xl bg-black/25 backdrop-blur-md border border-white/15 p-3"
                      style={{ animationDelay: `${i * 90}ms` }}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Trophy className="h-4 w-4 text-amber-300 mt-0.5 shrink-0" />
                        <span className="text-xs sm:text-sm font-medium leading-snug line-clamp-2">
                          {obj.title}
                        </span>
                      </div>
                      <span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 font-mono text-[11px] font-bold">
                        {obj.progress}%
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-white/80">
                    Continue atualizando seus KRs para preencher seu Hall da Fama!
                  </p>
                )}

                {stats.completedKRList.length > 5 && (
                  <p className="text-xs font-semibold text-amber-200 text-center pt-1">
                    +{stats.completedKRList.length - 5} outras metas cravadas em 100%!
                  </p>
                )}
              </div>
            </div>
          )}

          {/* SLIDE 4: Pilares do Ano */}
          {slideIndex === 4 && (
            <div className="my-auto space-y-5 animate-wrapped-pop">
              <div>
                <span className="text-xs font-bold tracking-widest uppercase text-fuchsia-200">
                  ONDE FOI SUA ENERGIA
                </span>
                <h2 className="mt-1 font-['Outfit'] text-3xl font-extrabold tracking-tight leading-tight">
                  {stats.strongestCategory
                    ? `Destaque em ${stats.strongestCategory.label}`
                    : 'Seus Pilares no Ano'}
                </h2>
                {stats.strongestCategory && (
                  <p className="text-sm text-white/80 mt-1">
                    Média de <strong className="text-white">{stats.strongestCategory.progress}%</strong> nos objetivos dessa área.
                  </p>
                )}
              </div>

              <div className="space-y-3 rounded-2xl bg-black/25 backdrop-blur-md border border-white/15 p-4">
                {stats.categories.map(cat => (
                  <div key={cat.value} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs sm:text-sm">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: `hsl(${cat.color})` }}
                        />
                        <span className="font-semibold">{cat.label}</span>
                        <span className="text-xs text-white/65">({cat.count} obj)</span>
                      </div>
                      <span className="font-mono font-bold">{cat.progress}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{
                          width: `${cat.progress}%`,
                          backgroundColor: `hsl(${cat.color})`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SLIDE 5: Sua Persona */}
          {slideIndex === 5 && (
            <div className="my-auto space-y-6 text-center animate-wrapped-pop">
              <span className="text-xs font-bold tracking-widest uppercase text-lime-300">
                SUA PERSONA EM {year}
              </span>

              <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-lime-400/20 border-2 border-lime-400/50 shadow-[0_0_40px_rgba(163,230,53,0.35)]">
                <Flame className="h-12 w-12 text-lime-300" />
              </div>

              <div className="space-y-3">
                <h2 className="font-['Outfit'] text-3xl sm:text-4xl font-extrabold tracking-tight text-lime-300">
                  {stats.persona.title}
                </h2>
                <p className="text-sm sm:text-base text-white/85 leading-relaxed">
                  {stats.persona.tagline}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {stats.persona.traits.map(trait => (
                  <span
                    key={trait}
                    className="rounded-full border border-lime-400/40 bg-lime-400/10 px-3 py-1 text-xs font-semibold text-lime-200"
                  >
                    {trait}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* SLIDE 6: Cartão Final Compartilhável */}
          {slideIndex === 6 && (
            <div className="my-auto space-y-3 animate-wrapped-pop">
              <div className="rounded-2xl bg-black/45 backdrop-blur-xl border border-white/20 p-4 sm:p-5 space-y-3.5 shadow-xl">
                <div className="flex items-center justify-between text-xs text-white/75">
                  <span className="font-bold tracking-wider uppercase text-emerald-300">
                    Prodify Wrapped {year}
                  </span>
                  <span className="truncate max-w-[160px]">{productName}</span>
                </div>

                <div>
                  <h2 className="font-['Outfit'] text-2xl font-extrabold tracking-tight">
                    {stats.persona.title}
                  </h2>
                  <span className="mt-1 inline-block rounded-full bg-lime-400/15 border border-lime-400/35 px-2.5 py-0.5 text-[11px] font-semibold text-lime-200">
                    {stats.persona.badge}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-white/10 p-3">
                    <p className="text-[11px] text-white/70">Média Anual</p>
                    <p className="font-['Outfit'] text-2xl font-bold text-violet-300">{stats.annualAverage}%</p>
                  </div>
                  <div className="rounded-xl bg-white/10 p-3">
                    <p className="text-[11px] text-white/70">Metas 100%</p>
                    <p className="font-['Outfit'] text-2xl font-bold text-emerald-300">{stats.completedKRs}</p>
                  </div>
                  <div className="rounded-xl bg-white/10 p-3">
                    <p className="text-[11px] text-white/70">Melhor Quarter</p>
                    <p className="font-['Outfit'] text-xl font-bold text-sky-300">
                      {stats.peakQuarter ? `${stats.peakQuarter.shortLabel} (${stats.peakQuarter.progress}%)` : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/10 p-3">
                    <p className="text-[11px] text-white/70">Objetivos</p>
                    <p className="font-['Outfit'] text-2xl font-bold text-pink-300">{stats.totalObjectives}</p>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 pt-1">
                  {stats.quarters.map(qStat => (
                    <div key={qStat.shortLabel} className="space-y-1 text-center">
                      <div className="font-mono text-[11px] font-semibold text-white">
                        {qStat.progress}%
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                        <div
                          className="h-full rounded-full bg-emerald-400"
                          style={{ width: `${qStat.progress}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-white/75">{qStat.shortLabel}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={sharing}
                  onClick={handleShareInstagram}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#f09433] via-[#dc2743] to-[#bc1888] hover:opacity-95 disabled:opacity-60 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-[0_4px_20px_rgba(220,39,67,0.35)] transition-opacity"
                >
                  {sharing ? (
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  ) : (
                    <svg
                      className="h-4 w-4 shrink-0"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                    </svg>
                  )}
                  {sharing ? 'Preparando imagem...' : 'Compartilhar nos Stories'}
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadPng}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-white text-zinc-950 hover:bg-white/90 px-3 py-2.5 text-xs sm:text-sm font-bold whitespace-nowrap transition-colors"
                  >
                    <Download className="h-4 w-4 shrink-0" />
                    Baixar PNG
                  </button>
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 px-3 py-2.5 text-xs sm:text-sm font-semibold text-white whitespace-nowrap transition-colors"
                  >
                    <Copy className="h-4 w-4 shrink-0" />
                    Copiar Resumo
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleReplay}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-black/30 hover:bg-black/45 border border-white/15 px-4 py-2.5 text-xs font-medium text-white/85 transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Rever retrospectiva
                </button>
              </div>
            </div>
          )}

          {/* Footer hint */}
          <div className="pt-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] flex items-center justify-between text-xs text-white/60 shrink-0">
            <span>{slideIndex + 1} / {SLIDE_COUNT}</span>
            <span>{slideIndex < SLIDE_COUNT - 1 ? 'Toque ou deslize →' : 'Prodify Wrapped'}</span>
          </div>
        </div>
      </div>

      {/* Desktop Right Navigation Arrow */}
      <button
        type="button"
        onClick={goNext}
        disabled={slideIndex === SLIDE_COUNT - 1}
        aria-label="Próximo slide"
        className="hidden sm:flex ml-4 h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-25 disabled:pointer-events-none transition-colors"
      >
        <ChevronRight className="h-6 w-6" />
      </button>
    </div>,
    document.body,
  );
};

export default AnnualOKRWrappedModal;
