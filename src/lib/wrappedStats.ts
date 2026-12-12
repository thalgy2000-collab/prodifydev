import { Objective, OKRCategory, OKR_CATEGORIES, getCategoryConfig } from '@/types/okr';

export interface QuarterStat {
  q: number;
  label: string;
  shortLabel: string;
  count: number;
  krCount: number;
  completedKRs: number;
  progress: number;
}

export interface CategoryStat {
  value: OKRCategory;
  label: string;
  color: string;
  count: number;
  progress: number;
}

export interface CompletedKRHighlight {
  id: string;
  title: string;
  objectiveTitle: string;
  quarter: string;
  shortQuarter: string;
}

export interface TopObjectiveHighlight {
  id: string;
  title: string;
  quarter: string;
  progress: number;
  categoryLabel: string;
}

export interface WrappedPersona {
  title: string;
  tagline: string;
  badge: string;
  traits: string[];
}

export interface WrappedStats {
  year: number;
  productName: string;
  totalObjectives: number;
  totalKRs: number;
  completedKRs: number;
  completedObjectives: number;
  highPerformanceObjectives: number;
  annualAverage: number;
  quarters: QuarterStat[];
  peakQuarter: QuarterStat | null;
  comeback: { from: QuarterStat; to: QuarterStat; delta: number } | null;
  categories: CategoryStat[];
  strongestCategory: CategoryStat | null;
  mostFocusedCategory: CategoryStat | null;
  completedKRList: CompletedKRHighlight[];
  topObjectives: TopObjectiveHighlight[];
  persona: WrappedPersona;
}

const calcKRPercent = (currentValue: number, targetValue: number): number => {
  if (targetValue <= 0) return 0;
  return Math.min(100, Math.round((currentValue / targetValue) * 100));
};

const calcObjectiveProgress = (obj: Objective): number => {
  if (obj.keyResults.length === 0) return 0;
  const total = obj.keyResults.reduce((acc, kr) => acc + calcKRPercent(kr.currentValue, kr.targetValue), 0);
  return Math.round(total / obj.keyResults.length);
};

export const computeWrappedStats = (
  year: number,
  productName: string,
  objectives: Objective[],
): WrappedStats => {
  const yearRegex = new RegExp(`^Q[1-4]\\s+${year}$`);
  const yearObjectives = objectives.filter(o => yearRegex.test(o.quarter));

  const allKRs = yearObjectives.flatMap(o => o.keyResults);
  const totalObjectives = yearObjectives.length;
  const totalKRs = allKRs.length;

  const completedKRList: CompletedKRHighlight[] = [];
  for (const obj of yearObjectives) {
    const shortQuarter = obj.quarter.split(' ')[0];
    for (const kr of obj.keyResults) {
      if (calcKRPercent(kr.currentValue, kr.targetValue) >= 100) {
        completedKRList.push({
          id: kr.id,
          title: kr.title,
          objectiveTitle: obj.title,
          quarter: obj.quarter,
          shortQuarter,
        });
      }
    }
  }

  const completedKRs = completedKRList.length;
  const objProgressList = yearObjectives.map(obj => ({
    obj,
    progress: calcObjectiveProgress(obj),
  }));

  const completedObjectives = objProgressList.filter(item => item.progress >= 100).length;
  const highPerformanceObjectives = objProgressList.filter(item => item.progress >= 70).length;

  const annualAverage =
    totalKRs === 0
      ? 0
      : Math.round(
          allKRs.reduce((acc, kr) => acc + calcKRPercent(kr.currentValue, kr.targetValue), 0) / totalKRs,
        );

  const quarters: QuarterStat[] = [1, 2, 3, 4].map(q => {
    const label = `Q${q} ${year}`;
    const shortLabel = `Q${q}`;
    const qObjs = yearObjectives.filter(o => o.quarter === label);
    const qKRs = qObjs.flatMap(o => o.keyResults);
    const qCompletedKRs = qKRs.filter(kr => calcKRPercent(kr.currentValue, kr.targetValue) >= 100).length;
    const progress =
      qKRs.length === 0
        ? 0
        : Math.round(
            qKRs.reduce((acc, kr) => acc + calcKRPercent(kr.currentValue, kr.targetValue), 0) / qKRs.length,
          );
    return {
      q,
      label,
      shortLabel,
      count: qObjs.length,
      krCount: qKRs.length,
      completedKRs: qCompletedKRs,
      progress,
    };
  });

  const activeQuarters = quarters.filter(q => q.count > 0);
  const peakQuarter =
    activeQuarters.length === 0
      ? null
      : activeQuarters.reduce((best, cur) => (cur.progress > best.progress ? cur : best), activeQuarters[0]);

  let comeback: { from: QuarterStat; to: QuarterStat; delta: number } | null = null;
  for (let i = 0; i < quarters.length - 1; i++) {
    const prev = quarters[i];
    const next = quarters[i + 1];
    if (prev.count > 0 && next.count > 0) {
      const delta = next.progress - prev.progress;
      if (delta >= 15 && (!comeback || delta > comeback.delta)) {
        comeback = { from: prev, to: next, delta };
      }
    }
  }

  const categories: CategoryStat[] = OKR_CATEGORIES.map(cat => {
    const catObjs = yearObjectives.filter(o => o.category === cat.value);
    const catKRs = catObjs.flatMap(o => o.keyResults);
    const progress =
      catKRs.length === 0
        ? 0
        : Math.round(
            catKRs.reduce((acc, kr) => acc + calcKRPercent(kr.currentValue, kr.targetValue), 0) / catKRs.length,
          );
    return {
      value: cat.value,
      label: cat.label,
      color: cat.color,
      count: catObjs.length,
      progress,
    };
  })
    .filter(c => c.count > 0)
    .sort((a, b) => b.progress - a.progress || b.count - a.count);

  const strongestCategory = categories.length > 0 ? categories[0] : null;
  const mostFocusedCategory =
    categories.length === 0
      ? null
      : categories.reduce((best, cur) => (cur.count > best.count ? cur : best), categories[0]);

  const topObjectives: TopObjectiveHighlight[] = [...objProgressList]
    .sort((a, b) => b.progress - a.progress)
    .slice(0, 5)
    .map(({ obj, progress }) => ({
      id: obj.id,
      title: obj.title,
      quarter: obj.quarter,
      progress,
      categoryLabel: getCategoryConfig(obj.category).label,
    }));

  let persona: WrappedPersona;
  if (comeback && comeback.delta >= 20) {
    persona = {
      title: 'O Fênix Estratégico',
      tagline: `Você soube recalcular a rota no meio do ano e entregou uma virada de +${comeback.delta} pontos entre ${comeback.from.shortLabel} e ${comeback.to.shortLabel}.`,
      badge: `Virada +${comeback.delta} pts`,
      traits: ['Resiliência', 'Recalibragem rápida', 'Retomada forte'],
    };
  } else if (annualAverage >= 75) {
    persona = {
      title: 'O Executor Implacável',
      tagline: 'Consistência cirúrgica trimestre após trimestre, mantendo a régua lá no alto o ano inteiro.',
      badge: `${annualAverage}% de média anual`,
      traits: ['Alta consistência', 'Disciplina', 'Foco em entrega'],
    };
  } else if (completedKRs >= 6) {
    persona = {
      title: 'O Caçador de Metas',
      tagline: `Transformou planos ambiciosos em ${completedKRs} resultados-chave cravados em 100%.`,
      badge: `${completedKRs} metas em 100%`,
      traits: ['Orientado a resultado', 'Fechamento de ciclo', 'Objetividade'],
    };
  } else if (totalObjectives >= 14) {
    persona = {
      title: 'O Visionário Ambicioso',
      tagline: 'Múltiplas frentes estratégicas em paralelo e energia constante para evoluir em todas as áreas.',
      badge: `${totalObjectives} objetivos no ano`,
      traits: ['Visão 360°', 'Ambição equilibrada', 'Evolução contínua'],
    };
  } else {
    persona = {
      title: 'O Construtor em Ascensão',
      tagline: 'Estruturou clareza de foco e construiu os alicerces para acelerar no próximo ciclo.',
      badge: `Base ${year} estruturada`,
      traits: ['Clareza de prioridades', 'Consistência inicial', 'Visão de longo prazo'],
    };
  }

  return {
    year,
    productName,
    totalObjectives,
    totalKRs,
    completedKRs,
    completedObjectives,
    highPerformanceObjectives,
    annualAverage,
    quarters,
    peakQuarter,
    comeback,
    categories,
    strongestCategory,
    mostFocusedCategory,
    completedKRList,
    topObjectives,
    persona,
  };
};

export const buildWrappedShareText = (stats: WrappedStats): string => {
  const lines: string[] = [
    `✨ Meu Prodify Wrapped ${stats.year} — ${stats.productName}`,
    ``,
    `🔥 Persona do ano: ${stats.persona.title}`,
    `🎯 Objetivos acompanhados: ${stats.totalObjectives} (${stats.totalKRs} KRs)`,
    `🏆 Metas cravadas em 100%: ${stats.completedKRs}`,
    `📈 Média anual: ${stats.annualAverage}%`,
  ];

  if (stats.peakQuarter) {
    lines.push(`👑 Melhor trimestre: ${stats.peakQuarter.label} (${stats.peakQuarter.progress}%)`);
  }
  if (stats.comeback) {
    lines.push(`🚀 Maior virada: +${stats.comeback.delta} pts (${stats.comeback.from.shortLabel} → ${stats.comeback.to.shortLabel})`);
  }
  if (stats.strongestCategory) {
    lines.push(`⚡ Pilar destaque: ${stats.strongestCategory.label} (${stats.strongestCategory.progress}%)`);
  }

  const topHighlights = stats.completedKRList.slice(0, 3);
  if (topHighlights.length > 0) {
    lines.push('', '🏅 Destaques 100%:');
    for (const item of topHighlights) {
      lines.push(`• [${item.shortQuarter}] ${item.title}`);
    }
  }

  return lines.join('\n');
};

const wrapText = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] => {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }

  if (current && lines.length < maxLines) {
    // Append remaining text truncated with ellipsis if needed
    lines.push(current);
  }

  if (lines.length === maxLines) {
    let last = lines[maxLines - 1];
    while (last.length > 3 && ctx.measureText(`${last}...`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    if (words.join(' ') !== lines.join(' ')) {
      lines[maxLines - 1] = `${last}...`;
    }
  }

  return lines;
};

const drawRoundedRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
};

const renderWrappedCardCanvas = (stats: WrappedStats): HTMLCanvasElement | null => {
  const width = 1080;
  const height = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Base background
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, width, height);

  // Violet radial glow top-left
  const glow1 = ctx.createRadialGradient(220, 260, 40, 220, 260, 720);
  glow1.addColorStop(0, 'rgba(124, 58, 237, 0.55)');
  glow1.addColorStop(1, 'rgba(9, 9, 11, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  // Emerald radial glow bottom-right
  const glow2 = ctx.createRadialGradient(860, 1620, 40, 860, 1620, 760);
  glow2.addColorStop(0, 'rgba(16, 185, 129, 0.45)');
  glow2.addColorStop(1, 'rgba(9, 9, 11, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  const padX = 88;
  const contentWidth = width - padX * 2;

  // Top badge
  drawRoundedRect(ctx, padX, 96, 360, 52, 26);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fill();
  ctx.fillStyle = '#e4e4e7';
  ctx.font = '700 22px Inter, system-ui, sans-serif';
  ctx.fillText(`PRODIFY WRAPPED • ${stats.year}`, padX + 28, 130);

  // Product name
  ctx.fillStyle = '#a1a1aa';
  ctx.font = '500 32px Inter, system-ui, sans-serif';
  ctx.fillText(stats.productName, padX, 208);

  // Persona headline
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 72px Outfit, Inter, system-ui, sans-serif';
  const personaLines = wrapText(ctx, stats.persona.title, contentWidth, 2);
  let y = 296;
  for (const line of personaLines) {
    ctx.fillText(line, padX, y);
    y += 82;
  }

  // Persona tagline
  ctx.fillStyle = '#d4d4d8';
  ctx.font = '400 28px Inter, system-ui, sans-serif';
  const tagLines = wrapText(ctx, stats.persona.tagline, contentWidth, 3);
  y += 10;
  for (const line of tagLines) {
    ctx.fillText(line, padX, y);
    y += 40;
  }

  // 2x2 KPI tiles
  const gridTop = Math.max(y + 44, 520);
  const gap = 24;
  const tileW = (contentWidth - gap) / 2;
  const tileH = 178;
  const kpis = [
    { label: 'MÉDIA ANUAL', value: `${stats.annualAverage}%`, accent: '#a78bfa' },
    { label: 'METAS EM 100%', value: `${stats.completedKRs}`, accent: '#34d399' },
    { label: 'MELHOR QUARTER', value: stats.peakQuarter ? `${stats.peakQuarter.shortLabel} • ${stats.peakQuarter.progress}%` : '—', accent: '#38bdf8' },
    { label: 'OBJETIVOS NO ANO', value: `${stats.totalObjectives}`, accent: '#f472b6' },
  ];

  kpis.forEach((kpi, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const tx = padX + col * (tileW + gap);
    const ty = gridTop + row * (tileH + gap);

    drawRoundedRect(ctx, tx, ty, tileW, tileH, 24);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#a1a1aa';
    ctx.font = '600 22px Inter, system-ui, sans-serif';
    ctx.fillText(kpi.label, tx + 28, ty + 52);

    ctx.fillStyle = kpi.accent;
    ctx.font = '800 52px Outfit, Inter, system-ui, sans-serif';
    ctx.fillText(kpi.value, tx + 28, ty + 132);
  });

  // Q1-Q4 Bar Chart section
  const chartTop = gridTop + tileH * 2 + gap + 64;
  ctx.fillStyle = '#e4e4e7';
  ctx.font = '700 26px Inter, system-ui, sans-serif';
  ctx.fillText('EVOLUÇÃO POR TRIMESTRE', padX, chartTop);

  const barBoxTop = chartTop + 28;
  const barBoxH = 310;
  drawRoundedRect(ctx, padX, barBoxTop, contentWidth, barBoxH, 24);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fill();

  const barSlotW = contentWidth / 4;
  const barW = 92;
  const maxBarH = 180;
  const barBaseY = barBoxTop + barBoxH - 58;

  stats.quarters.forEach((qStat, idx) => {
    const cx = padX + idx * barSlotW + barSlotW / 2;
    const bx = cx - barW / 2;
    const filledH = Math.max(12, Math.round((qStat.progress / 100) * maxBarH));
    const isPeak = stats.peakQuarter?.q === qStat.q;

    // Background track
    drawRoundedRect(ctx, bx, barBaseY - maxBarH, barW, maxBarH, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fill();

    // Filled bar
    drawRoundedRect(ctx, bx, barBaseY - filledH, barW, filledH, 16);
    ctx.fillStyle = isPeak ? '#34d399' : '#8b5cf6';
    ctx.fill();

    // Pct label
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 24px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${qStat.progress}%`, cx, barBaseY - filledH - 16);

    // Quarter label
    ctx.fillStyle = isPeak ? '#34d399' : '#a1a1aa';
    ctx.font = '700 24px Inter, system-ui, sans-serif';
    ctx.fillText(qStat.shortLabel, cx, barBaseY + 34);
  });
  ctx.textAlign = 'left';

  // Top 3 achievements
  const achTop = barBoxTop + barBoxH + 64;
  ctx.fillStyle = '#e4e4e7';
  ctx.font = '700 26px Inter, system-ui, sans-serif';
  ctx.fillText('PRINCIPAIS CONQUISTAS', padX, achTop);

  const highlights: string[] =
    stats.completedKRList.length > 0
      ? stats.completedKRList.slice(0, 3).map(k => `[${k.shortQuarter}] ${k.title}`)
      : stats.topObjectives.slice(0, 3).map(o => `[${o.quarter.split(' ')[0]}] ${o.title} (${o.progress}%)`);

  let itemY = achTop + 34;
  for (const h of highlights) {
    drawRoundedRect(ctx, padX, itemY, contentWidth, 94, 18);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fill();

    ctx.fillStyle = '#34d399';
    ctx.font = '700 26px Inter, system-ui, sans-serif';
    ctx.fillText('✓', padX + 24, itemY + 56);

    ctx.fillStyle = '#f4f4f5';
    ctx.font = '500 24px Inter, system-ui, sans-serif';
    const wrapped = wrapText(ctx, h, contentWidth - 88, 2);
    if (wrapped.length === 1) {
      ctx.fillText(wrapped[0], padX + 64, itemY + 56);
    } else {
      ctx.fillText(wrapped[0], padX + 64, itemY + 40);
      ctx.fillText(wrapped[1], padX + 64, itemY + 72);
    }
    itemY += 110;
  }

  // Footer
  ctx.fillStyle = '#71717a';
  ctx.font = '600 24px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`prodify • retrospectiva anual de OKRs ${stats.year}`, width / 2, height - 72);
  ctx.textAlign = 'left';

  return canvas;
};

export const downloadWrappedCardPng = (stats: WrappedStats): void => {
  const canvas = renderWrappedCardCanvas(stats);
  if (!canvas) return;
  const link = document.createElement('a');
  link.download = `prodify-retrospectiva-${stats.year}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
};

const triggerBlobDownload = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export type WrappedShareResult = 'shared' | 'downloaded' | 'cancelled' | 'error';

export const shareWrappedCardToInstagram = async (
  stats: WrappedStats,
): Promise<WrappedShareResult> => {
  const canvas = renderWrappedCardCanvas(stats);
  if (!canvas) return 'error';

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png'),
  );
  if (!blob) return 'error';

  const filename = `prodify-retrospectiva-${stats.year}.png`;
  const file = new File([blob], filename, { type: 'image/png' });

  const canShareFile =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    (() => {
      try {
        return navigator.canShare({ files: [file] });
      } catch {
        return false;
      }
    })();

  if (canShareFile) {
    try {
      // Pass only { files } so mobile share sheets surface Instagram Stories reliably
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }

  triggerBlobDownload(blob, filename);
  return 'downloaded';
};
