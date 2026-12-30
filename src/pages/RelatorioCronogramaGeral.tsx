import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProjects } from '@/hooks/useProjects';
import { Button } from '@/components/ui/button';
import {
  ArrowLeft,
  Printer,
  Building2,
  LayoutGrid,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Download,
  SlidersHorizontal,
  CheckSquare,
  Square,
  RotateCcw,
} from 'lucide-react';
import { safeParseDate, getProjectProgress } from '@/types/project';

interface StageTimelineItem {
  name: string;
  startDate: string;
  endDate: string;
  percent: number;
  status: string;
  duration: number;
}

interface ProjectCronogramaData {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  progress: number;
  taskCount: number;
  stages: StageTimelineItem[];
  months: { label: string; year: string }[];
  projStartTs: number;
  projEndTs: number;
  projDuration: number;
}

type SortMode = 'manual' | 'name' | 'startDate' | 'progress';

const ORDER_STORAGE_KEY = 'buddy_project_order';

export default function RelatorioCronogramaGeral() {
  const { projects, tasks, getTasksForProject, loading } = useProjects();
  const navigate = useNavigate();

  const [sortMode, setSortMode] = useState<SortMode>('manual');
  const [blockOrder, setBlockOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(ORDER_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [pageBreakPerBlock, setPageBreakPerBlock] = useState(false);
  const [showOrganizer, setShowOrganizer] = useState(true);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const dragSourceId = useRef<string | null>(null);

  const activeProjects = useMemo(() => {
    return projects.filter(p => p.status !== 'archived');
  }, [projects]);

  // Keep blockOrder synced with newly added projects
  useEffect(() => {
    if (activeProjects.length === 0) return;
    setBlockOrder(prev => {
      const activeIds = activeProjects.map(p => p.id);
      const activeSet = new Set(activeIds);
      const kept = prev.filter(id => activeSet.has(id));
      const missing = activeIds.filter(id => !kept.includes(id));
      const merged = [...kept, ...missing];
      if (merged.length === prev.length && merged.every((id, i) => id === prev[i])) {
        return prev;
      }
      return merged;
    });
  }, [activeProjects]);

  const persistOrder = (newOrder: string[]) => {
    setBlockOrder(newOrder);
    try {
      localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(newOrder));
    } catch {
      // ignore storage quota errors
    }
  };

  // Build cronograma data per project
  const allProjectCronogramas = useMemo<ProjectCronogramaData[]>(() => {
    return activeProjects.map(p => {
      const allTasks = getTasksForProject(p.id);
      const stages = allTasks
        .filter(t => !t.parentId)
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));

      const stageTimelineData: StageTimelineItem[] = stages.map(stage => {
        const subs = allTasks.filter(t => t.parentId === stage.id);
        if (subs.length === 0) {
          return {
            name: stage.name,
            startDate: stage.startDate,
            endDate: stage.endDate,
            percent: stage.percentComplete,
            status: stage.status,
            duration: stage.duration || 0,
          };
        }

        const dates = subs.map(s => safeParseDate(s.startDate)).filter(d => !isNaN(d) && d > 0);
        const endDates = subs.map(s => safeParseDate(s.endDate)).filter(d => !isNaN(d) && d > 0);

        const startTs = dates.length > 0 ? Math.min(...dates) : safeParseDate(stage.startDate);
        const endTs = endDates.length > 0 ? Math.max(...endDates) : safeParseDate(stage.endDate);

        const totalWeight = subs.reduce((acc, curr) => acc + Math.max(1, curr.duration || 1), 0);
        const doneWeight = subs.reduce(
          (acc, curr) => acc + (curr.percentComplete || 0) * Math.max(1, curr.duration || 1),
          0
        );
        const percent = totalWeight > 0 ? Math.round(doneWeight / totalWeight) : stage.percentComplete;

        const hasDelayed = subs.some(s => s.status === 'delayed');
        const hasInProgress = subs.some(s => s.status === 'in_progress');
        const derivedStatus =
          percent >= 100
            ? 'completed'
            : hasDelayed
            ? 'delayed'
            : hasInProgress || percent > 0
            ? 'in_progress'
            : 'not_started';

        return {
          name: stage.name,
          startDate: startTs ? new Date(startTs).toISOString().split('T')[0] : stage.startDate,
          endDate: endTs ? new Date(endTs).toISOString().split('T')[0] : stage.endDate,
          percent,
          status: derivedStatus,
          duration: startTs && endTs ? Math.max(0, Math.round((endTs - startTs) / 86400000)) : stage.duration || 0,
        };
      });

      const projStartDates = stageTimelineData
        .map(s => safeParseDate(s.startDate))
        .filter(d => !isNaN(d) && d > 0);
      const projEndDates = stageTimelineData
        .map(s => safeParseDate(s.endDate))
        .filter(d => !isNaN(d) && d > 0);
      const rawMinDate =
        projStartDates.length > 0 ? new Date(Math.min(...projStartDates)) : new Date(p.startDate || new Date());
      const rawMaxDate =
        projEndDates.length > 0 ? new Date(Math.max(...projEndDates)) : new Date(p.endDate || new Date());

      const timelineStart = new Date(rawMinDate.getFullYear(), rawMinDate.getMonth(), 1);
      const timelineEnd = new Date(rawMaxDate.getFullYear(), rawMaxDate.getMonth() + 1, 0);

      const projStartTs = timelineStart.getTime();
      const projEndTs = timelineEnd.getTime();
      const projDuration = projEndTs - projStartTs;

      // Months list
      const monthsList: { label: string; year: string }[] = [];
      const curr = new Date(timelineStart.getFullYear(), timelineStart.getMonth(), 1);
      let limit = 0;
      while (curr <= timelineEnd && limit < 48) {
        const lbl = curr.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
        const yr = curr.toLocaleDateString('pt-BR', { year: '2-digit' });
        monthsList.push({
          label: lbl.charAt(0).toUpperCase() + lbl.slice(1),
          year: yr,
        });
        curr.setMonth(curr.getMonth() + 1);
        limit++;
      }

      // Consistent duration-weighted project progress across leaf tasks
      const overallProgress = getProjectProgress(allTasks);

      return {
        id: p.id,
        name: p.name,
        startDate: p.startDate,
        endDate: p.endDate,
        progress: overallProgress,
        taskCount: allTasks.length,
        stages: stageTimelineData,
        months: monthsList,
        projStartTs,
        projEndTs,
        projDuration,
      };
    });
  }, [activeProjects, getTasksForProject]);

  // Apply selected ordering mode
  const orderedCronogramas = useMemo(() => {
    const list = [...allProjectCronogramas];
    if (sortMode === 'name') {
      return list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    }
    if (sortMode === 'startDate') {
      return list.sort((a, b) => (a.startDate || '9999-12-31').localeCompare(b.startDate || '9999-12-31'));
    }
    if (sortMode === 'progress') {
      return list.sort((a, b) => b.progress - a.progress || a.name.localeCompare(b.name, 'pt-BR'));
    }
    const orderMap = new Map(blockOrder.map((id, i) => [id, i]));
    return list.sort((a, b) => {
      const ia = orderMap.has(a.id) ? orderMap.get(a.id)! : 9999;
      const ib = orderMap.has(b.id) ? orderMap.get(b.id)! : 9999;
      return ia - ib;
    });
  }, [allProjectCronogramas, sortMode, blockOrder]);

  const visibleCronogramas = useMemo(
    () => orderedCronogramas.filter(p => !hiddenIds.has(p.id)),
    [orderedCronogramas, hiddenIds]
  );

  // Progresso Geral (duration-weighted across all leaf tasks of visible blocks — matches Dashboard / Relatório Geral)
  const generalProgress = useMemo(() => {
    const visibleIds = new Set(visibleCronogramas.map(p => p.id));
    const visibleTasks = tasks.filter(t => visibleIds.has(t.projectId));
    return getProjectProgress(visibleTasks);
  }, [visibleCronogramas, tasks]);

  const totalVisibleTasks = useMemo(() => {
    const visibleIds = new Set(visibleCronogramas.map(p => p.id));
    return tasks.filter(t => visibleIds.has(t.projectId)).length;
  }, [visibleCronogramas, tasks]);

  // Block organization actions
  const moveBlock = (id: string, direction: -1 | 1) => {
    const currentIds = orderedCronogramas.map(p => p.id);
    const idx = currentIds.indexOf(id);
    const targetIdx = idx + direction;
    if (idx === -1 || targetIdx < 0 || targetIdx >= currentIds.length) return;
    const next = [...currentIds];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    setSortMode('manual');
    persistOrder(next);
  };

  const handleDragStart = (id: string) => {
    dragSourceId.current = id;
  };

  const handleDragOver = (e: React.DragEvent, overId: string) => {
    e.preventDefault();
    if (dragSourceId.current !== overId) {
      setDragOverId(overId);
    }
  };

  const handleDrop = (overId: string) => {
    const srcId = dragSourceId.current;
    if (!srcId || srcId === overId) {
      setDragOverId(null);
      return;
    }
    const currentIds = orderedCronogramas.map(p => p.id);
    const srcIdx = currentIds.indexOf(srcId);
    const overIdx = currentIds.indexOf(overId);
    if (srcIdx === -1 || overIdx === -1) {
      setDragOverId(null);
      return;
    }
    const next = [...currentIds];
    next.splice(srcIdx, 1);
    next.splice(overIdx, 0, srcId);
    setSortMode('manual');
    persistOrder(next);
    setDragOverId(null);
    dragSourceId.current = null;
  };

  const handleDragEnd = () => {
    setDragOverId(null);
    dragSourceId.current = null;
  };

  const toggleBlockVisibility = (id: string) => {
    setHiddenIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllBlocks = () => setHiddenIds(new Set());
  const clearAllBlocks = () => setHiddenIds(new Set(activeProjects.map(p => p.id)));

  const applySortToManual = (mode: SortMode) => {
    setSortMode(mode);
    if (mode !== 'manual') {
      const sorted = [...allProjectCronogramas];
      if (mode === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      if (mode === 'startDate') sorted.sort((a, b) => (a.startDate || '9999-12-31').localeCompare(b.startDate || '9999-12-31'));
      if (mode === 'progress') sorted.sort((a, b) => b.progress - a.progress || a.name.localeCompare(b.name, 'pt-BR'));
      persistOrder(sorted.map(p => p.id));
    }
  };

  const resetOrder = () => {
    setSortMode('manual');
    setHiddenIds(new Set());
    persistOrder(activeProjects.map(p => p.id));
  };

  const fmtDate = (d?: string | null) =>
    d ? new Date(d + 'T12:00:00').toLocaleDateString('pt-BR') : '—';

  // Standalone HTML download organized exactly as displayed
  const handleDownloadHTML = () => {
    const todayLong = new Date().toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
    const escapeHtml = (str: string) =>
      String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const blocksHtml = visibleCronogramas
      .map((p, idx) => {
        const monthHeaders = p.months
          .map(
            (m, mi) =>
              `<div style="flex:1;border-left:${mi > 0 ? '1px solid rgba(255,255,255,0.15)' : 'none'};font-size:8px;line-height:1.25;color:#E0F2FE;text-align:center"><b>${escapeHtml(m.label)}</b><br/>${escapeHtml(m.year)}</div>`
          )
          .join('');

        const rowsHtml =
          p.stages.length === 0
            ? `<div style="padding:20px 0;text-align:center;color:#6A6358;font-size:12px;font-style:italic">Nenhuma etapa cadastrada para esta obra.</div>`
            : `<div style="border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;background:white">
                <div style="display:flex;align-items:center;background:#1E3A8A;border-bottom:2px solid #E2E8F0;padding:8px 14px;font-size:10px;font-weight:600;color:#FFFFFF;text-transform:uppercase;letter-spacing:0.05em">
                  <div style="width:220px;flex-shrink:0">Etapa da Obra</div>
                  <div style="flex:1;display:flex;position:relative">${monthHeaders}</div>
                </div>
                ${p.stages
                  .map((s, si) => {
                    const startTs = safeParseDate(s.startDate);
                    const endTs = safeParseDate(s.endDate);
                    let left = 0;
                    let width = 100;
                    if (p.projDuration > 0 && !isNaN(startTs) && !isNaN(endTs)) {
                      left = Math.max(0, Math.min(100, ((startTs - p.projStartTs) / p.projDuration) * 100));
                      width = Math.max(3, Math.min(100 - left, ((endTs - startTs) / p.projDuration) * 100));
                    }
                    const barColor =
                      s.status === 'completed'
                        ? '#10B981'
                        : s.status === 'delayed'
                        ? '#EF4444'
                        : s.status === 'in_progress'
                        ? '#3B82F6'
                        : '#94A3B8';
                    const gridLines = p.months
                      .map(
                        (_, mi) =>
                          `<div style="flex:1;border-left:${mi > 0 ? '1px solid rgba(226,232,240,0.5)' : 'none'}"></div>`
                      )
                      .join('');
                    return `<div style="display:flex;align-items:center;padding:10px 14px;border-bottom:${si < p.stages.length - 1 ? '1px solid #E2E8F0' : 'none'};background:${si % 2 === 0 ? 'white' : '#F8FAFC'}">
                      <div style="width:220px;flex-shrink:0;padding-right:12px">
                        <div style="font-size:12px;font-weight:700;color:#0F172A;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(s.name)}</div>
                        <div style="font-size:9px;color:#475569;font-family:monospace;margin-top:2px">${fmtDate(s.startDate)} a ${fmtDate(s.endDate)}</div>
                      </div>
                      <div style="flex:1;height:24px;background:#F1F5F9;border-radius:6px;position:relative;display:flex;align-items:center;border:1px solid #E2E8F0">
                        <div style="position:absolute;inset:0;display:flex;pointer-events:none">${gridLines}</div>
                        <div style="position:absolute;left:${left.toFixed(1)}%;width:${width.toFixed(1)}%;height:100%;background:${barColor};border-radius:4px;display:flex;align-items:center;justify-content:center;overflow:hidden;font-size:9px;font-weight:bold;color:#FFFFFF">
                          <div style="height:100%;width:${s.percent}%;background:rgba(0,0,0,0.12);position:absolute;left:0;top:0"></div>
                          <span style="position:relative;z-index:10;padding:0 8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${s.percent}% (${s.duration}d)</span>
                        </div>
                      </div>
                    </div>`;
                  })
                  .join('')}
              </div>`;

        return `<div class="project-card${pageBreakPerBlock && idx > 0 ? ' block-page-break' : ''}" style="background:white;border:1px solid #E2E8F0;border-radius:14px;padding:24px;margin-bottom:24px">
          <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #F1F5F9;padding-bottom:12px;margin-bottom:16px">
            <div>
              <h2 style="font-size:20px;font-weight:800;color:#1E3A8A;margin:0;font-family:Archivo,sans-serif">📁 ${escapeHtml(p.name)}</h2>
              <div style="font-size:11px;color:#475569;margin-top:4px;display:flex;gap:16px">
                <span>Início: <b>${fmtDate(p.startDate)}</b></span>
                <span>Previsão de Término: <b>${fmtDate(p.endDate)}</b></span>
              </div>
            </div>
            <div style="text-align:right">
              <span style="font-size:20px;font-weight:900;color:#1E3A8A">${p.progress}%</span>
              <div style="font-size:10px;color:#475569;text-transform:uppercase;font-weight:600">Concluído</div>
            </div>
          </div>
          ${rowsHtml}
        </div>`;
      })
      .join('');

    const htmlDoc = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Cronograma Macro das Obras — Buddy Construtora</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800;900&family=Archivo:wght@700;800;900&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; background: #F8FAFC; font-family: Inter, sans-serif; color: #0F172A; padding-bottom: 48px; }
    .wrap { max-width: 1200px; margin: 0 auto; padding: 24px 20px; }
    @media print {
      .no-print { display: none !important; }
      * { box-shadow: none !important; text-shadow: none !important; }
      body { background: white !important; margin: 0 !important; }
      .wrap { max-width: 100% !important; padding: 0 !important; }
      .project-card { break-inside: avoid; page-break-inside: avoid; border: 1px solid #E2E8F0 !important; margin-bottom: 20px !important; }
      .block-page-break { break-before: page; page-break-before: always; }
      @page { margin: 8mm; size: A4 landscape; }
    }
  </style>
</head>
<body>
  <div class="no-print" style="padding:12px 24px;background:white;border-bottom:1px solid #E2E8F0;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:50">
    <span style="font-weight:800;font-size:14px;color:#1E3A8A">Cronograma Macro das Obras — Buddy Construtora</span>
    <button onclick="window.print()" style="background:#2563EB;color:white;border:0;border-radius:8px;padding:8px 16px;font-weight:700;font-size:13px;cursor:pointer">Imprimir / PDF</button>
  </div>
  <div class="wrap">
    <div style="background:linear-gradient(135deg,#1E3A8A 0%,#3B82F6 100%);color:#FFFFFF;border-radius:14px;padding:28px 32px;position:relative;overflow:hidden;margin-bottom:24px">
      <div style="position:absolute;top:16px;right:18px;font-family:monospace;font-size:10px;letter-spacing:.18em;border:1px solid rgba(255,255,255,0.3);padding:4px 10px;border-radius:999px;color:#DBEAFE">Buddy Construtora</div>
      <h1 style="font-size:32px;font-weight:900;color:#FFFFFF;margin:0;font-family:Archivo,sans-serif">Cronograma Macro das Obras</h1>
      <div style="color:#E0F2FE;font-size:13px;margin-top:6px">Acompanhamento integrado de cronograma executivo · ${todayLong}</div>
    </div>
    <div style="display:grid;grid-template-columns:220px 1fr;gap:14px;margin-bottom:24px">
      <div style="background:white;border:1px solid #E2E8F0;border-radius:12px;padding:16px 18px">
        <div style="font-size:28px;font-weight:800;color:#1E3A8A;font-family:Archivo,sans-serif">${visibleCronogramas.length}</div>
        <div style="font-size:11px;color:#475569;margin-top:4px;text-transform:uppercase;letter-spacing:.05em;font-weight:600">Obras / Blocos Ativos</div>
      </div>
      <div style="background:white;border:1px solid #E2E8F0;border-radius:12px;padding:16px 20px;display:flex;align-items:center;gap:20px">
        <div style="flex:1">
          <div style="font-size:11px;color:#475569;text-transform:uppercase;letter-spacing:.05em;font-weight:700;margin-bottom:8px">Progresso Geral</div>
          <div style="background:#E2E8F0;border-radius:999px;height:12px;overflow:hidden">
            <div style="width:${generalProgress}%;height:100%;background:#2563EB;border-radius:999px"></div>
          </div>
          <div style="font-size:10px;color:#64748B;margin-top:6px">Consolidado por duração das tarefas (${totalVisibleTasks} tarefas)</div>
        </div>
        <div style="font-size:34px;font-weight:900;color:#1E3A8A;font-family:Archivo,sans-serif;line-height:1">${generalProgress}%</div>
      </div>
    </div>
    ${blocksHtml}
  </div>
</body>
</html>`;

    const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateSlug = new Date().toISOString().split('T')[0];
    a.href = url;
    a.download = `cronograma-macro-obras-${dateSlug}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'sans-serif',
          color: '#64748b',
        }}
      >
        <p>Carregando cronograma geral das obras...</p>
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#F8FAFC',
        fontFamily: "'Inter', sans-serif",
        color: '#0F172A',
        paddingBottom: 60,
      }}
    >
      <style>{`
        :root {
          --blue-dark: #1E3A8A;
          --blue-light: #3B82F6;
          --slate-bg: #F8FAFC;
          --paper: #FFFFFF;
          --slate-900: #0F172A;
          --slate-600: #475569;
          --slate-400: #94A3B8;
          --slate-200: #E2E8F0;
          --slate-100: #F1F5F9;

          --gantt-completed: #10B981;
          --gantt-delayed: #EF4444;
          --gantt-in-progress: #3B82F6;
          --gantt-not-started: #94A3B8;
        }
        * {
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        @media print {
          .no-print { display: none !important; }
          * { box-shadow: none !important; text-shadow: none !important; }
          body { background: white !important; margin: 0 !important; }
          .wrap { max-width: 100% !important; padding: 0 !important; }
          .project-card { break-inside: avoid; page-break-inside: avoid; border: 1px solid var(--slate-200) !important; margin-bottom: 20px !important; }
          .block-page-break { break-before: page; page-break-before: always; }
          @page { margin: 8mm; size: A4 landscape; }
        }
      `}</style>

      {/* Toolbar */}
      <div
        className="no-print"
        style={{
          padding: '12px 24px',
          background: 'white',
          borderBottom: '1px solid #E2E8F0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          position: 'sticky',
          top: 0,
          zIndex: 50,
          boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
        }}
      >
        <Button variant="ghost" onClick={() => navigate(-1)} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ArrowLeft size={16} /> Voltar
        </Button>

        <span style={{ fontWeight: 800, fontSize: 14, color: '#1E3A8A', display: 'flex', alignItems: 'center', gap: 6 }}>
          <LayoutGrid size={16} /> Cronograma Geral de Obras — Todas as Obras Ativas
        </span>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Button
            variant="outline"
            onClick={() => setShowOrganizer(v => !v)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              borderColor: showOrganizer ? '#2563EB' : '#CBD5E1',
              color: showOrganizer ? '#1E40AF' : '#334155',
              background: showOrganizer ? '#EFF6FF' : 'white',
            }}
          >
            <SlidersHorizontal size={15} /> Organizar Blocos
          </Button>
          <Button
            variant="outline"
            onClick={handleDownloadHTML}
            disabled={visibleCronogramas.length === 0}
            style={{ display: 'flex', alignItems: 'center', gap: 6, borderColor: '#CBD5E1', color: '#1E3A8A' }}
          >
            <Download size={15} /> Baixar HTML
          </Button>
          <Button
            onClick={() => window.print()}
            disabled={visibleCronogramas.length === 0}
            style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#2563EB', color: 'white' }}
          >
            <Printer size={16} /> Imprimir / PDF
          </Button>
        </div>
      </div>

      <div className="wrap" style={{ maxWidth: 1200, margin: '0 auto', padding: '24px 20px' }}>
        {/* Block Organizer Panel (HTML & PDF) */}
        {showOrganizer && activeProjects.length > 0 && (
          <div
            className="no-print"
            style={{
              background: 'white',
              border: '1px solid #CBD5E1',
              borderRadius: 14,
              padding: '16px 20px',
              marginBottom: 20,
              boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
                paddingBottom: 12,
                marginBottom: 12,
                borderBottom: '1px solid #E2E8F0',
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: '#1E3A8A', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <SlidersHorizontal size={14} /> Organizar por Bloco (HTML e PDF)
                </div>
                <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                  Arraste ou use as setas para definir a ordem dos blocos e marque quais deseja exibir no HTML e imprimir no PDF.
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>Ordenar:</span>
                  <select
                    value={sortMode}
                    onChange={e => applySortToManual(e.target.value as SortMode)}
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: '#0F172A',
                      background: '#F8FAFC',
                      border: '1px solid #CBD5E1',
                      borderRadius: 8,
                      padding: '5px 10px',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="manual">Ordem Manual (arrastar)</option>
                    <option value="name">Nome do Bloco (A–Z)</option>
                    <option value="startDate">Data de Início</option>
                    <option value="progress">Maior Progresso</option>
                  </select>
                </div>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    color: '#334155',
                    background: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    borderRadius: 8,
                    padding: '5px 10px',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={pageBreakPerBlock}
                    onChange={e => setPageBreakPerBlock(e.target.checked)}
                    style={{ width: 14, height: 14, cursor: 'pointer' }}
                  />
                  1 bloco por página no PDF
                </label>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    onClick={selectAllBlocks}
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: '#2563EB',
                      background: '#EFF6FF',
                      border: '1px solid #BFDBFE',
                      borderRadius: 7,
                      padding: '5px 9px',
                      cursor: 'pointer',
                    }}
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={clearAllBlocks}
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: '#64748B',
                      background: '#F1F5F9',
                      border: '1px solid #E2E8F0',
                      borderRadius: 7,
                      padding: '5px 9px',
                      cursor: 'pointer',
                    }}
                  >
                    Limpar
                  </button>
                  <button
                    type="button"
                    onClick={resetOrder}
                    title="Restaurar ordem padrão"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 11,
                      fontWeight: 700,
                      color: '#475569',
                      background: 'white',
                      border: '1px solid #CBD5E1',
                      borderRadius: 7,
                      padding: '5px 9px',
                      cursor: 'pointer',
                    }}
                  >
                    <RotateCcw size={12} /> Resetar
                  </button>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {orderedCronogramas.map((p, idx) => {
                const isVisible = !hiddenIds.has(p.id);
                const isDragOver = dragOverId === p.id;
                return (
                  <div
                    key={p.id}
                    draggable
                    onDragStart={() => handleDragStart(p.id)}
                    onDragOver={e => handleDragOver(e, p.id)}
                    onDrop={() => handleDrop(p.id)}
                    onDragEnd={handleDragEnd}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '6px 10px',
                      borderRadius: 10,
                      border: isDragOver
                        ? '2px solid #2563EB'
                        : isVisible
                        ? '1px solid #93C5FD'
                        : '1px dashed #CBD5E1',
                      background: isVisible ? '#EFF6FF' : '#F8FAFC',
                      opacity: isVisible ? 1 : 0.6,
                      cursor: 'grab',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <GripVertical size={14} color="#64748B" />
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        color: '#1E40AF',
                        background: 'white',
                        border: '1px solid #BFDBFE',
                        borderRadius: 6,
                        padding: '1px 6px',
                      }}
                    >
                      {idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleBlockVisibility(p.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        cursor: 'pointer',
                        color: '#0F172A',
                        fontSize: 12,
                        fontWeight: 700,
                      }}
                    >
                      {isVisible ? (
                        <CheckSquare size={15} color="#2563EB" />
                      ) : (
                        <Square size={15} color="#94A3B8" />
                      )}
                      <span>{p.name}</span>
                      <span style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>({p.progress}%)</span>
                    </button>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
                      <button
                        type="button"
                        onClick={() => moveBlock(p.id, -1)}
                        disabled={idx === 0}
                        title="Mover bloco para cima"
                        style={{
                          border: '1px solid #CBD5E1',
                          background: 'white',
                          borderRadius: 5,
                          padding: '2px 4px',
                          cursor: idx === 0 ? 'not-allowed' : 'pointer',
                          opacity: idx === 0 ? 0.35 : 1,
                          display: 'flex',
                          alignItems: 'center',
                        }}
                      >
                        <ArrowUp size={12} color="#334155" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveBlock(p.id, 1)}
                        disabled={idx === orderedCronogramas.length - 1}
                        title="Mover bloco para baixo"
                        style={{
                          border: '1px solid #CBD5E1',
                          background: 'white',
                          borderRadius: 5,
                          padding: '2px 4px',
                          cursor: idx === orderedCronogramas.length - 1 ? 'not-allowed' : 'pointer',
                          opacity: idx === orderedCronogramas.length - 1 ? 0.35 : 1,
                          display: 'flex',
                          alignItems: 'center',
                        }}
                      >
                        <ArrowDown size={12} color="#334155" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Header Hero */}
        <div
          style={{
            background: 'linear-gradient(135deg, #1E3A8A 0%, #3B82F6 100%)',
            color: '#FFFFFF',
            borderRadius: 14,
            padding: '28px 32px',
            position: 'relative',
            overflow: 'hidden',
            marginBottom: 24,
            boxShadow: '0 4px 6px -1px rgba(59, 130, 246, 0.1)',
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: 16,
              right: 18,
              fontFamily: 'monospace',
              fontSize: 10,
              letterSpacing: '.18em',
              border: '1px solid rgba(255,255,255,0.3)',
              padding: '4px 10px',
              borderRadius: 999,
              color: '#DBEAFE',
            }}
          >
            Buddy Construtora
          </div>
          <h1 style={{ fontSize: 32, fontWeight: 900, color: '#FFFFFF', margin: 0, fontFamily: 'Archivo, sans-serif' }}>
            Cronograma Macro das Obras
          </h1>
          <div style={{ color: '#E0F2FE', fontSize: 13, marginTop: 6 }}>
            Acompanhamento integrado de cronograma executivo de todas as obras ativas ·{' '}
            {new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })}
          </div>
        </div>

        {/* Global Summary Stats (visible in HTML and PDF) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(200px, 260px) 1fr',
            gap: 14,
            marginBottom: 24,
          }}
        >
          <div
            style={{
              background: 'white',
              border: '1px solid #E2E8F0',
              borderRadius: 12,
              padding: '16px 18px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            }}
          >
            <div style={{ fontSize: 28, fontWeight: 800, color: '#1E3A8A', fontFamily: 'Archivo, sans-serif' }}>
              {visibleCronogramas.length}
              {visibleCronogramas.length !== activeProjects.length && (
                <span style={{ fontSize: 13, fontWeight: 600, color: '#64748B', marginLeft: 6 }}>
                  de {activeProjects.length}
                </span>
              )}
            </div>
            <div
              style={{
                fontSize: 11,
                color: '#475569',
                marginTop: 4,
                textTransform: 'uppercase',
                letterSpacing: '.05em',
                fontWeight: 600,
              }}
            >
              Obras / Blocos Ativos
            </div>
          </div>

          <div
            style={{
              background: 'white',
              border: '1px solid #E2E8F0',
              borderRadius: 12,
              padding: '16px 20px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              alignItems: 'center',
              gap: 20,
            }}
          >
            <div style={{ flex: 1 }}>
              <div
                style={{
                  fontSize: 11,
                  color: '#475569',
                  textTransform: 'uppercase',
                  letterSpacing: '.05em',
                  fontWeight: 700,
                  marginBottom: 8,
                }}
              >
                Progresso Geral
              </div>
              <div
                style={{
                  width: '100%',
                  background: '#E2E8F0',
                  borderRadius: 999,
                  height: 12,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${generalProgress}%`,
                    height: '100%',
                    background: '#2563EB',
                    borderRadius: 999,
                    transition: 'width 0.4s ease',
                  }}
                />
              </div>
              <div style={{ fontSize: 10, color: '#64748B', marginTop: 6 }}>
                Progresso consolidado ponderado pela duração das tarefas ({totalVisibleTasks} tarefas)
              </div>
            </div>
            <div
              style={{
                fontSize: 34,
                fontWeight: 900,
                color: '#1E3A8A',
                fontFamily: 'Archivo, sans-serif',
                lineHeight: 1,
                flexShrink: 0,
              }}
            >
              {generalProgress}%
            </div>
          </div>
        </div>

        {/* Projects / Blocks list */}
        {visibleCronogramas.length === 0 ? (
          <div
            style={{
              background: 'white',
              border: '1px solid #E2E8F0',
              borderRadius: 12,
              padding: 40,
              textAlign: 'center',
            }}
          >
            <Building2 size={48} color="#94A3B8" style={{ margin: '0 auto 16px' }} />
            <h3 style={{ margin: 0, fontWeight: 700 }}>
              {activeProjects.length === 0
                ? 'Nenhuma obra ativa encontrada.'
                : 'Nenhum bloco selecionado para exibição.'}
            </h3>
            {activeProjects.length > 0 && (
              <Button variant="outline" onClick={selectAllBlocks} style={{ marginTop: 14 }}>
                Exibir todos os blocos
              </Button>
            )}
          </div>
        ) : (
          visibleCronogramas.map((p, visibleIdx) => {
            const fullIdx = orderedCronogramas.findIndex(item => item.id === p.id);
            return (
              <div
                key={p.id}
                draggable
                onDragStart={() => handleDragStart(p.id)}
                onDragOver={e => handleDragOver(e, p.id)}
                onDrop={() => handleDrop(p.id)}
                onDragEnd={handleDragEnd}
                className={`project-card${pageBreakPerBlock && visibleIdx > 0 ? ' block-page-break' : ''}`}
                style={{
                  background: 'white',
                  border: dragOverId === p.id ? '2px solid #2563EB' : '1px solid #E2E8F0',
                  borderRadius: 14,
                  padding: 24,
                  marginBottom: 24,
                  boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.02)',
                }}
              >
                {/* Project Card Header */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderBottom: '2px solid #F1F5F9',
                    paddingBottom: 12,
                    marginBottom: 16,
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      className="no-print"
                      title="Arraste para reordenar bloco"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 2,
                        cursor: 'grab',
                        color: '#94A3B8',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => moveBlock(p.id, -1)}
                        disabled={fullIdx <= 0}
                        title="Mover bloco para cima"
                        style={{
                          border: '1px solid #E2E8F0',
                          background: '#F8FAFC',
                          borderRadius: 4,
                          padding: '1px 3px',
                          cursor: fullIdx <= 0 ? 'not-allowed' : 'pointer',
                          opacity: fullIdx <= 0 ? 0.3 : 1,
                          display: 'flex',
                        }}
                      >
                        <ArrowUp size={11} color="#475569" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveBlock(p.id, 1)}
                        disabled={fullIdx === orderedCronogramas.length - 1}
                        title="Mover bloco para baixo"
                        style={{
                          border: '1px solid #E2E8F0',
                          background: '#F8FAFC',
                          borderRadius: 4,
                          padding: '1px 3px',
                          cursor: fullIdx === orderedCronogramas.length - 1 ? 'not-allowed' : 'pointer',
                          opacity: fullIdx === orderedCronogramas.length - 1 ? 0.3 : 1,
                          display: 'flex',
                        }}
                      >
                        <ArrowDown size={11} color="#475569" />
                      </button>
                    </div>
                    <div>
                      <h2
                        style={{
                          fontSize: 20,
                          fontWeight: 800,
                          color: '#1E3A8A',
                          margin: 0,
                          fontFamily: 'Archivo, sans-serif',
                        }}
                      >
                        📁 {p.name}
                      </h2>
                      <div style={{ fontSize: 11, color: '#475569', marginTop: 4, display: 'flex', gap: 16 }}>
                        <span>
                          Início: <b>{fmtDate(p.startDate)}</b>
                        </span>
                        <span>
                          Previsão de Término: <b>{fmtDate(p.endDate)}</b>
                        </span>
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span style={{ fontSize: 20, fontWeight: 900, color: '#1E3A8A' }}>{p.progress}%</span>
                    <div style={{ fontSize: 10, color: '#475569', textTransform: 'uppercase', fontWeight: 600 }}>
                      Concluído
                    </div>
                  </div>
                </div>

                {/* Gantt Timeline */}
                {p.stages.length === 0 ? (
                  <div
                    style={{
                      padding: '20px 0',
                      textAlign: 'center',
                      color: '#6A6358',
                      fontSize: 12,
                      fontStyle: 'italic',
                    }}
                  >
                    Nenhuma etapa cadastrada para esta obra.
                  </div>
                ) : (
                  <div style={{ border: '1px solid #E2E8F0', borderRadius: 12, overflow: 'hidden', background: 'white' }}>
                    {/* Gantt Header */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        background: '#1E3A8A',
                        borderBottom: '2px solid #E2E8F0',
                        padding: '8px 14px',
                        fontSize: 10,
                        fontWeight: 600,
                        color: '#FFFFFF',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                      }}
                    >
                      <div style={{ width: 220, flexShrink: 0 }}>Etapa da Obra</div>
                      <div style={{ flex: 1, display: 'flex', position: 'relative' }}>
                        {p.months.map((m, mi) => (
                          <div
                            key={mi}
                            style={{
                              flex: 1,
                              borderLeft: mi > 0 ? '1px solid rgba(255, 255, 255, 0.15)' : 'none',
                              fontSize: 8,
                              lineHeight: 1.25,
                              color: '#E0F2FE',
                              textAlign: 'center',
                            }}
                          >
                            <b>{m.label}</b>
                            <br />
                            {m.year}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Gantt Rows */}
                    {p.stages.map((s, si) => {
                      const startTs = safeParseDate(s.startDate);
                      const endTs = safeParseDate(s.endDate);
                      let left = 0;
                      let width = 100;
                      if (p.projDuration > 0 && !isNaN(startTs) && !isNaN(endTs)) {
                        left = Math.max(0, Math.min(100, ((startTs - p.projStartTs) / p.projDuration) * 100));
                        width = Math.max(3, Math.min(100 - left, ((endTs - startTs) / p.projDuration) * 100));
                      }

                      const barColor =
                        s.status === 'completed'
                          ? '#10B981'
                          : s.status === 'delayed'
                          ? '#EF4444'
                          : s.status === 'in_progress'
                          ? '#3B82F6'
                          : '#94A3B8';
                      const textColor = '#FFFFFF';

                      return (
                        <div
                          key={si}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            padding: '10px 14px',
                            borderBottom: si < p.stages.length - 1 ? '1px solid #E2E8F0' : 'none',
                            background: si % 2 === 0 ? 'white' : '#F8FAFC',
                          }}
                        >
                          <div style={{ width: 220, flexShrink: 0, paddingRight: 12 }}>
                            <div
                              style={{
                                fontSize: 12,
                                fontWeight: 700,
                                color: '#0F172A',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {s.name}
                            </div>
                            <div style={{ fontSize: 9, color: '#475569', fontFamily: 'monospace', marginTop: 2 }}>
                              {fmtDate(s.startDate)} a {fmtDate(s.endDate)}
                            </div>
                          </div>

                          {/* Bar container with vertical grid lines */}
                          <div
                            style={{
                              flex: 1,
                              height: 24,
                              background: '#F1F5F9',
                              borderRadius: 6,
                              position: 'relative',
                              display: 'flex',
                              alignItems: 'center',
                              border: '1px solid #E2E8F0',
                            }}
                          >
                            {/* Grid background lines */}
                            <div style={{ position: 'absolute', inset: 0, display: 'flex', pointerEvents: 'none' }}>
                              {p.months.map((_, mi) => (
                                <div
                                  key={mi}
                                  style={{
                                    flex: 1,
                                    borderLeft: mi > 0 ? '1px solid rgba(226, 232, 240, 0.5)' : 'none',
                                  }}
                                />
                              ))}
                            </div>

                            {/* Progress bar fill */}
                            <div
                              style={{
                                position: 'absolute',
                                left: `${left}%`,
                                width: `${width}%`,
                                height: '100%',
                                backgroundColor: barColor,
                                borderRadius: 4,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                                fontSize: 9,
                                fontWeight: 'bold',
                                color: textColor,
                                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.15), 0 2px 4px rgba(0,0,0,0.1)',
                              }}
                            >
                              <div
                                style={{
                                  height: '100%',
                                  width: `${s.percent}%`,
                                  background: 'rgba(0,0,0,0.12)',
                                  position: 'absolute',
                                  left: 0,
                                  top: 0,
                                }}
                              />
                              <span
                                style={{
                                  position: 'relative',
                                  zIndex: 10,
                                  padding: '0 8px',
                                  whiteSpace: 'nowrap',
                                  textOverflow: 'ellipsis',
                                  overflow: 'hidden',
                                }}
                              >
                                {s.percent}% ({s.duration}d)
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
