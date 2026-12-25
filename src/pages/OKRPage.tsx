import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useProduct } from '@/contexts/ProductContext';
import { useUndoStack } from '@/hooks/useUndoStack';
import { useOKRStore } from '@/hooks/useOKRStore';
import { KeyResult, OKRCategory, Objective } from '@/types/okr';
import OKRCard from '@/components/OKRCard';
import AnnualOKRCompactRow from '@/components/AnnualOKRCompactRow';
import AnnualOKRWrappedModal from '@/components/AnnualOKRWrappedModal';
import CreateOKRDialog from '@/components/CreateOKRDialog';
import ImportOKRDialog from '@/components/ImportOKRDialog';
import GenerateOKRWithAIDialog from '@/components/GenerateOKRWithAIDialog';
import { getCurrentQuarter, OKR_CATEGORIES } from '@/types/okr';
import QuarterSelector from '@/components/QuarterSelector';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Target, Search, CalendarDays, Layers, ArrowRight, ChevronsUpDown, Sparkles } from 'lucide-react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useFeatureTour } from '@/hooks/useFeatureTour';
import { okrTourSteps } from '@/lib/featureTours';

const OKRPage = () => {
  const { user } = useAuth();
  const { activeProduct } = useProduct();
  const { push, undoLast } = useUndoStack(5);
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuarter = searchParams.get('quarter');
  const highlightId = searchParams.get('highlight');

  const [selectedQuarter, setSelectedQuarter] = usePersistedState('okr_quarter', getCurrentQuarter());

  useEffect(() => {
    if (urlQuarter && urlQuarter !== selectedQuarter) {
      setSelectedQuarter(urlQuarter);
      setSearchParams(prev => {
        prev.delete('quarter');
        return prev;
      });
    }
  }, [urlQuarter, selectedQuarter, setSelectedQuarter, setSearchParams]);

  const [highlightedItem, setHighlightedItem] = useState<string | null>(null);

  useEffect(() => {
    if (highlightId) {
      setHighlightedItem(highlightId);
      const element = document.getElementById(`okr-${highlightId}`);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      const timer = setTimeout(() => {
        setHighlightedItem(null);
        setSearchParams(prev => {
          prev.delete('highlight');
          return prev;
        });
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [highlightId, setSearchParams]);
  const [searchText, setSearchText] = useState('');
  const [progressFilter, setProgressFilter] = useState<'all' | 'low' | 'medium' | 'high'>('all');
  const [annualGroupBy, setAnnualGroupBy] = usePersistedState<'quarter' | 'category'>('okr_annual_group_by', 'quarter');
  const [expandedAnnualIds, setExpandedAnnualIds] = useState<Record<string, boolean>>({});
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const dragSourceCategory = useRef<string | null>(null);

  const { objectives, loading, addObjective, updateObjective, updateKeyResult, deleteObjective, reorderObjectives, getObjectivesByQuarter, getObjectiveProgress, refetch } = useOKRStore();

  // Ctrl+Z is handled globally by UndoProvider


  const handleAddObjective = useCallback(async (title: string, quarter: string, category: OKRCategory, keyResults: Omit<KeyResult, 'id'>[]) => {
    if (!user || !activeProduct) return;
    const { data: obj } = await (supabase.from('objectives') as any)
      .insert({ title, quarter, category, user_id: user.id, product_id: activeProduct.id })
      .select().single();
    if (obj && keyResults.length > 0) {
      await (supabase.from('key_results') as any).insert(keyResults.map(kr => ({
        title: kr.title, unit: kr.unit, objective_id: obj.id, user_id: user.id, product_id: activeProduct.id,
        current_value: kr.currentValue, target_value: kr.targetValue,
      })));
    }
    await refetch();
    if (obj) {
      push({
        description: `Objetivo criado: ${title}`,
        undo: async () => {
          await (supabase.from('key_results') as any).delete().eq('objective_id', obj.id);
          await (supabase.from('objectives') as any).delete().eq('id', obj.id);
          await refetch();
        },
      });
      toast.success('Objetivo criado', {
        duration: 8000,
        action: { label: '↩ Desfazer', onClick: () => undoLast() },
      });
    }
  }, [user, activeProduct, refetch, push, undoLast]);

  const handleDeleteObjective = useCallback(async (id: string) => {
    const snapshot = objectives.find(o => o.id === id);
    if (!snapshot) return;
    await deleteObjective(id);
    push({
      description: `Objetivo excluído: ${snapshot.title}`,
      undo: async () => {
        if (!user || !activeProduct) return;
        await (supabase.from('objectives') as any).insert({
          id: snapshot.id, title: snapshot.title, quarter: snapshot.quarter,
          category: snapshot.category, user_id: user.id, product_id: activeProduct.id,
          sort_order: snapshot.sortOrder ?? 0,
        });
        if (snapshot.keyResults.length > 0) {
          await (supabase.from('key_results') as any).insert(snapshot.keyResults.map(kr => ({
            id: kr.id, title: kr.title, unit: kr.unit, objective_id: snapshot.id,
            user_id: user.id, product_id: activeProduct.id,
            current_value: kr.currentValue, target_value: kr.targetValue,
          })));
        }
        await refetch();
      },
    });
    toast.success('Objetivo excluído', {
      duration: 8000,
      action: { label: '↩ Desfazer', onClick: () => undoLast() },
    });
  }, [objectives, deleteObjective, user, activeProduct, refetch, push, undoLast]);

  const handleUpdateObjective = useCallback(async (id: string, updates: { title?: string; category?: OKRCategory; keyResults?: Omit<KeyResult, 'id'>[] }) => {
    const snapshot = objectives.find(o => o.id === id);
    await updateObjective(id, updates);
    if (snapshot) {
      push({
        description: `Objetivo editado: ${snapshot.title}`,
        undo: async () => {
          await updateObjective(id, {
            title: snapshot.title,
            category: snapshot.category,
            keyResults: snapshot.keyResults.map(({ id: _i, ...rest }) => rest),
          });
        },
      });
      toast.success('Objetivo atualizado', {
        duration: 8000,
        action: { label: '↩ Desfazer', onClick: () => undoLast() },
      });
    }
  }, [objectives, updateObjective, push, undoLast]);

  const handleUpdateKR = useCallback(async (objectiveId: string, krId: string, value: number) => {
    const obj = objectives.find(o => o.id === objectiveId);
    const prev = obj?.keyResults.find(k => k.id === krId)?.currentValue;
    await updateKeyResult(objectiveId, krId, value);
    if (prev !== undefined && prev !== value) {
      push({
        description: `KR atualizado`,
        undo: async () => { await updateKeyResult(objectiveId, krId, prev); },
      });
    }
  }, [objectives, updateKeyResult, push]);

  const annualMatch = selectedQuarter.match(/^ALL\s+(\d{4})$/);
  const isAnnualView = !!annualMatch;
  const selectedYear = annualMatch
    ? parseInt(annualMatch[1])
    : (() => {
        const m = selectedQuarter.match(/^Q\d\s+(\d{4})$/);
        return m ? parseInt(m[1]) : new Date().getFullYear();
      })();
  const dialogQuarter = isAnnualView ? getCurrentQuarter() : selectedQuarter;

  const filtered = useMemo(() => {
    if (!isAnnualView) return getObjectivesByQuarter(selectedQuarter);
    const quarterOrder: Record<string, number> = {
      [`Q1 ${selectedYear}`]: 1,
      [`Q2 ${selectedYear}`]: 2,
      [`Q3 ${selectedYear}`]: 3,
      [`Q4 ${selectedYear}`]: 4,
    };
    return objectives
      .filter(o => quarterOrder[o.quarter] !== undefined)
      .sort((a, b) => (quarterOrder[a.quarter] - quarterOrder[b.quarter]) || ((a.sortOrder ?? 0) - (b.sortOrder ?? 0)));
  }, [isAnnualView, selectedQuarter, selectedYear, objectives, getObjectivesByQuarter]);

  const filteredAndSearched = filtered.filter(obj => {
    const progress = getObjectiveProgress(obj);
    const matchesSearch = obj.title.toLowerCase().includes(searchText.toLowerCase());
    const matchesProgress =
      progressFilter === 'all' ? true :
      progressFilter === 'low' ? progress < 40 :
      progressFilter === 'medium' ? progress >= 40 && progress < 70 :
      progress >= 70;
    return matchesSearch && matchesProgress;
  });

  const overallProgress = useMemo(() => {
    const allKRs = filteredAndSearched.flatMap(o => o.keyResults);
    if (allKRs.length === 0) return 0;
    const total = allKRs.reduce((acc, kr) => acc + (kr.targetValue > 0 ? Math.min(100, (kr.currentValue / kr.targetValue) * 100) : 0), 0);
    return Math.round(total / allKRs.length);
  }, [filteredAndSearched]);

  const quarterSummaries = useMemo(() => {
    if (!isAnnualView) return [];
    return [1, 2, 3, 4].map(q => {
      const label = `Q${q} ${selectedYear}`;
      const qObjs = filteredAndSearched.filter(o => o.quarter === label);
      const qKRs = qObjs.flatMap(o => o.keyResults);
      const progress = qKRs.length === 0
        ? 0
        : Math.round(qKRs.reduce((acc, kr) => acc + (kr.targetValue > 0 ? Math.min(100, (kr.currentValue / kr.targetValue) * 100) : 0), 0) / qKRs.length);
      return { q, label, count: qObjs.length, progress, objectives: qObjs };
    });
  }, [isAnnualView, selectedYear, filteredAndSearched]);

  const toggleAnnualRow = useCallback((id: string) => {
    setExpandedAnnualIds(prev => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const allAnnualExpanded = filteredAndSearched.length > 0 && filteredAndSearched.every(o => !!expandedAnnualIds[o.id]);

  const toggleExpandAllAnnual = useCallback(() => {
    if (allAnnualExpanded) {
      setExpandedAnnualIds({});
    } else {
      setExpandedAnnualIds(Object.fromEntries(filteredAndSearched.map(o => [o.id, true])));
    }
  }, [allAnnualExpanded, filteredAndSearched]);

  const handleOpenInQuarter = useCallback((quarter: string, objectiveId: string) => {
    setSelectedQuarter(quarter);
    setSearchParams({ highlight: objectiveId });
  }, [setSelectedQuarter, setSearchParams]);

  const hasYearObjectives = useMemo(() => {
    const yearRegex = new RegExp(`^Q[1-4]\\s+${selectedYear}$`);
    return objectives.some(o => yearRegex.test(o.quarter));
  }, [objectives, selectedYear]);

  const showRetrospectiveButton = hasYearObjectives && selectedYear <= 2026;

  const { TourElement } = useFeatureTour('okrs', okrTourSteps);

  if (loading) {
    return <div className="flex items-center justify-center py-20 text-muted-foreground">Carregando OKRs...</div>;
  }

  return (
    <div className="space-y-6">
      {TourElement}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">OKRs</h1>
          <p className="text-sm text-muted-foreground">Gerencie seus objetivos e resultados-chave</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {showRetrospectiveButton && (
            <button
              type="button"
              onClick={() => setWrappedOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 via-fuchsia-600 to-emerald-500 px-3.5 text-xs sm:text-sm font-semibold text-white shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              Retrospectiva {selectedYear}
            </button>
          )}
          <span data-tour-feature="okr-generate-ai"><GenerateOKRWithAIDialog onImported={refetch} quarter={dialogQuarter} /></span>
          <span data-tour-feature="okr-import"><ImportOKRDialog onImported={refetch} quarter={dialogQuarter} /></span>
          <span data-tour-feature="okr-create"><CreateOKRDialog quarter={dialogQuarter} onAdd={handleAddObjective} /></span>
        </div>
      </div>

      <div data-tour-feature="okr-quarter">
        <QuarterSelector selectedQuarter={selectedQuarter} onQuarterChange={setSelectedQuarter} showAnnual />
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar objetivo..."
            value={searchText}
            onChange={e => setSearchText(e.target.value)}
            className="pl-9"
          />
        </div>

        <Select value={progressFilter} onValueChange={v => setProgressFilter(v as 'all' | 'low' | 'medium' | 'high')}>
          <SelectTrigger className="w-full sm:w-[180px]">
            <SelectValue placeholder="Filtrar por progresso" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos</SelectItem>
            <SelectItem value="low">Baixo (abaixo de 40%)</SelectItem>
            <SelectItem value="medium">Médio (40% a 70%)</SelectItem>
            <SelectItem value="high">Alto (acima de 70%)</SelectItem>
          </SelectContent>
        </Select>

        {isAnnualView && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="inline-flex flex-1 sm:flex-none rounded-lg border border-border bg-secondary/50 p-1">
              <button
                type="button"
                onClick={() => setAnnualGroupBy('quarter')}
                className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  annualGroupBy === 'quarter'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                Por Trimestre
              </button>
              <button
                type="button"
                onClick={() => setAnnualGroupBy('category')}
                className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  annualGroupBy === 'category'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                Por Categoria
              </button>
            </div>
            <button
              type="button"
              onClick={toggleExpandAllAnnual}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-secondary/50 px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary whitespace-nowrap transition-colors"
            >
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0" />
              {allAnnualExpanded ? 'Recolher KRs' : 'Expandir KRs'}
            </button>
          </div>
        )}
      </div>

      {/* Barra de progresso geral */}
      {filteredAndSearched.length > 0 && (
        <div data-tour-feature="okr-overall" className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <p className="text-sm text-muted-foreground">
                {isAnnualView ? `Progresso geral — Ano ${selectedYear}` : `Progresso geral — ${selectedQuarter}`}
              </p>
              {isAnnualView && showRetrospectiveButton && (
                <button
                  type="button"
                  onClick={() => setWrappedOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-violet-600 via-fuchsia-600 to-emerald-500 px-3 py-1 text-xs font-semibold text-white whitespace-nowrap hover:opacity-95 transition-opacity"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  Ver Retrospectiva {selectedYear}
                </button>
              )}
            </div>
            <div className="flex items-end justify-between mb-3">
              <span className="text-3xl font-bold text-foreground">{overallProgress}%</span>
              <span className="text-sm font-medium text-muted-foreground">
                {filteredAndSearched.length} {filteredAndSearched.length === 1 ? 'objetivo' : 'objetivos'}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className={`h-full rounded-full transition-all duration-500 ${overallProgress >= 70 ? 'bg-success' : overallProgress >= 40 ? 'bg-warning' : 'bg-destructive'}`}
                style={{ width: `${overallProgress}%` }}
              />
            </div>
          </div>

          {/* Comparativo dos 4 trimestres no modo anual */}
          {isAnnualView && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-border">
              {quarterSummaries.map(qs => (
                <button
                  key={qs.label}
                  type="button"
                  onClick={() => setSelectedQuarter(qs.label)}
                  className="text-left rounded-lg border border-border bg-secondary/40 p-3 transition-colors hover:border-primary/50 hover:bg-secondary/70"
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-foreground">{qs.label}</span>
                    <span className={`font-mono text-xs font-semibold ${
                      qs.count === 0 ? 'text-muted-foreground' :
                      qs.progress >= 70 ? 'text-success' :
                      qs.progress >= 40 ? 'text-warning' :
                      'text-destructive'
                    }`}>
                      {qs.count === 0 ? '—' : `${qs.progress}%`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-background mb-1.5">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        qs.progress >= 70 ? 'bg-success' : qs.progress >= 40 ? 'bg-warning' : 'bg-destructive'
                      }`}
                      style={{ width: `${qs.count === 0 ? 0 : qs.progress}%` }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {qs.count} {qs.count === 1 ? 'objetivo' : 'objetivos'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {filteredAndSearched.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-16 text-center">
          <Target className="mb-3 h-10 w-10 text-muted-foreground/50" />
          <p className="font-medium text-muted-foreground">Nenhum objetivo encontrado</p>
          <p className="mt-1 text-sm text-muted-foreground/70">
            {isAnnualView ? `Nenhum objetivo encontrado para o ano ${selectedYear}` : 'Crie seu primeiro objetivo para este trimestre'}
          </p>
        </div>
      ) : isAnnualView ? (
        annualGroupBy === 'quarter' ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {quarterSummaries
              .filter(qs => qs.objectives.length > 0)
              .map(qs => (
                <div key={qs.label} className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <h2 className="text-base font-semibold text-foreground whitespace-nowrap">{qs.label}</h2>
                      <span className={`rounded-full px-2 py-0.5 font-mono text-xs font-medium shrink-0 ${
                        qs.progress >= 70 ? 'bg-success/10 text-success' :
                        qs.progress >= 40 ? 'bg-warning/10 text-warning' :
                        'bg-destructive/10 text-destructive'
                      }`}>
                        {qs.progress}%
                      </span>
                      <span className="text-xs text-muted-foreground whitespace-nowrap">
                        {qs.count} {qs.count === 1 ? 'objetivo' : 'objetivos'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedQuarter(qs.label)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary whitespace-nowrap transition-colors"
                    >
                      <span className="sm:hidden">Ver Q{qs.q}</span>
                      <span className="hidden sm:inline">Ver só {qs.label}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                    </button>
                  </div>
                  <div className="space-y-2">
                    {qs.objectives.map(obj => (
                      <AnnualOKRCompactRow
                        key={obj.id}
                        objective={obj}
                        progress={getObjectiveProgress(obj)}
                        showQuarterBadge={false}
                        expanded={!!expandedAnnualIds[obj.id]}
                        onToggle={() => toggleAnnualRow(obj.id)}
                        onOpenInQuarter={handleOpenInQuarter}
                      />
                    ))}
                  </div>
                </div>
              ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {OKR_CATEGORIES.reduce((acc, cat) => {
              const items = filteredAndSearched.filter(o => o.category === cat.value);
              if (items.length > 0) acc.push({ category: cat, items });
              return acc;
            }, [] as { category: typeof OKR_CATEGORIES[number]; items: typeof filteredAndSearched }[]).map(({ category, items }) => (
              <div key={category.value} className="rounded-xl border border-border bg-card p-4 space-y-3">
                <div className="flex items-center gap-2 border-b border-border pb-2.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: `hsl(${category.color})` }}
                  />
                  <h2 className="text-base font-semibold text-foreground">{category.label}</h2>
                  <span className="text-xs text-muted-foreground">
                    ({items.length} {items.length === 1 ? 'objetivo' : 'objetivos'})
                  </span>
                </div>
                <div className="space-y-2">
                  {items.map(obj => (
                    <AnnualOKRCompactRow
                      key={obj.id}
                      objective={obj}
                      progress={getObjectiveProgress(obj)}
                      showQuarterBadge
                      expanded={!!expandedAnnualIds[obj.id]}
                      onToggle={() => toggleAnnualRow(obj.id)}
                      onOpenInQuarter={handleOpenInQuarter}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-8">
          {(() => {
            const grouped = OKR_CATEGORIES.reduce((acc, cat) => {
              const items = filteredAndSearched.filter(o => o.category === cat.value);
              if (items.length > 0) acc.push({ category: cat, items });
              return acc;
            }, [] as { category: typeof OKR_CATEGORIES[number]; items: typeof filteredAndSearched }[]);

            const dragEnabled = searchText.trim() === '' && progressFilter === 'all';

            const handleDrop = (categoryValue: string, targetId: string, items: typeof filteredAndSearched) => {
              if (!draggingId || draggingId === targetId) return;
              if (dragSourceCategory.current !== categoryValue) return;
              const ids = items.map(i => i.id);
              const fromIdx = ids.indexOf(draggingId);
              const toIdx = ids.indexOf(targetId);
              if (fromIdx < 0 || toIdx < 0) return;
              const next = [...ids];
              next.splice(fromIdx, 1);
              next.splice(toIdx, 0, draggingId);
              reorderObjectives(next);
            };

            return grouped.map(({ category, items }) => (
              <div key={category.value} className="space-y-4">
                {items.map(obj => (
                  <div 
                    key={obj.id} 
                    id={`okr-${obj.id}`}
                    className={highlightedItem === obj.id ? 'ring-2 ring-primary ring-offset-2 ring-offset-background rounded-xl animate-pulse-border' : ''}
                  >
                    <OKRCard
                      objective={obj}
                      progress={getObjectiveProgress(obj)}
                      onUpdateKR={handleUpdateKR}
                      onDelete={handleDeleteObjective}
                      onEdit={handleUpdateObjective}
                      dragHandlers={dragEnabled ? {
                        draggable: true,
                        isDragging: draggingId === obj.id,
                        isDragOver: dragOverId === obj.id && draggingId !== obj.id,
                        onDragStart: (e) => {
                          setDraggingId(obj.id);
                          dragSourceCategory.current = category.value;
                          e.dataTransfer.effectAllowed = 'move';
                        },
                        onDragOver: (e) => {
                          if (dragSourceCategory.current === category.value && draggingId && draggingId !== obj.id) {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            setDragOverId(obj.id);
                          }
                        },
                        onDrop: (e) => {
                          e.preventDefault();
                          handleDrop(category.value, obj.id, items);
                          setDragOverId(null);
                        },
                        onDragEnd: () => {
                          setDraggingId(null);
                          setDragOverId(null);
                          dragSourceCategory.current = null;
                        },
                      } : undefined}
                    />
                  </div>
                ))}
              </div>
            ));
          })()}
        </div>
      )}

      <AnnualOKRWrappedModal
        open={wrappedOpen}
        onClose={() => setWrappedOpen(false)}
        year={selectedYear}
        productName={activeProduct?.name || 'Prodify'}
        objectives={objectives}
      />
    </div>
  );
};

export default OKRPage;
