import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProjects } from '@/hooks/useProjects';
import { getProjectProgress } from '@/types/project';
import { Button } from '@/components/ui/button';
import { Printer, ArrowLeft, Building2, SlidersHorizontal, GripVertical, ArrowUp, ArrowDown, CheckSquare, Square } from 'lucide-react';

// ─── helpers ────────────────────────────────────────────────────────────────

const fmtDate = (dateStr: string) => {
  if (!dateStr) return '—';
  try {
    return new Date(dateStr + 'T12:00:00').toLocaleDateString('pt-BR');
  } catch {
    return dateStr;
  }
};

const STATUS_LABEL: Record<string, string> = {
  not_started: 'Não Iniciado',
  in_progress:  'Em Andamento',
  completed:    'Concluído',
  delayed:      'Atrasado',
  rescheduled:  'Não Iniciado',
};

const STATUS_COLOR: Record<string, string> = {
  not_started: '#64748B',
  in_progress:  '#2563EB',
  completed:    '#16A34A',
  delayed:      '#DC2626',
  rescheduled:  '#64748B',
};

// ─── component ───────────────────────────────────────────────────────────────

export default function RelatorioPlanejamentoGeral() {
  const { projects, getTasksForProject, tasks, loading } = useProjects();
  const navigate = useNavigate();

  const [onlyMaster, setOnlyMaster] = useState(false);
  const [showOrganizer, setShowOrganizer] = useState(false);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [pageBreakPerBlock, setPageBreakPerBlock] = useState(true);
  const [blockOrder, setBlockOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('buddy_project_order');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const dragSourceId = useRef<string | null>(null);

  const rawActiveProjects = projects.filter(p => p.status !== 'archived');

  useEffect(() => {
    if (rawActiveProjects.length === 0) return;
    setBlockOrder(prev => {
      const ids = rawActiveProjects.map(p => p.id);
      const idSet = new Set(ids);
      const kept = prev.filter(id => idSet.has(id));
      const missing = ids.filter(id => !kept.includes(id));
      const merged = [...kept, ...missing];
      if (merged.length === prev.length && merged.every((id, i) => id === prev[i])) return prev;
      return merged;
    });
  }, [rawActiveProjects.length, projects]);

  const persistOrder = (next: string[]) => {
    setBlockOrder(next);
    try {
      localStorage.setItem('buddy_project_order', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center text-slate-500 text-lg font-medium animate-pulse">
          Carregando relatório…
        </div>
      </div>
    );
  }

  const orderedActiveProjects = (() => {
    if (blockOrder.length === 0) return rawActiveProjects;
    const orderMap = new Map(blockOrder.map((id, i) => [id, i]));
    return [...rawActiveProjects].sort((a, b) => {
      const ia = orderMap.has(a.id) ? orderMap.get(a.id)! : 9999;
      const ib = orderMap.has(b.id) ? orderMap.get(b.id)! : 9999;
      return ia - ib;
    });
  })();

  const activeProjects = orderedActiveProjects.filter(p => !hiddenIds.has(p.id));

  const moveBlock = (id: string, dir: -1 | 1) => {
    const ids = orderedActiveProjects.map(p => p.id);
    const idx = ids.indexOf(id);
    const target = idx + dir;
    if (idx === -1 || target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[idx], next[target]] = [next[target], next[idx]];
    persistOrder(next);
  };

  const handleDrop = (overId: string) => {
    const srcId = dragSourceId.current;
    if (!srcId || srcId === overId) {
      setDragOverId(null);
      return;
    }
    const ids = orderedActiveProjects.map(p => p.id);
    const srcIdx = ids.indexOf(srcId);
    const overIdx = ids.indexOf(overId);
    if (srcIdx === -1 || overIdx === -1) {
      setDragOverId(null);
      return;
    }
    const next = [...ids];
    next.splice(srcIdx, 1);
    next.splice(overIdx, 0, srcId);
    persistOrder(next);
    setDragOverId(null);
    dragSourceId.current = null;
  };

  const toggleBlock = (id: string) => {
    setHiddenIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Build per-project task data
  const projectData = activeProjects.map(p => {
    const allTasks = getTasksForProject(p.id);
    const stages   = allTasks.filter(t => !t.parentId).sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
    const subtasks = allTasks.filter(t =>  t.parentId);

    // Planned end = max endDate across ALL tasks of this project
    const allEndDates = allTasks.map(t => t.endDate).filter(Boolean).sort();
    const plannedEnd  = allEndDates.length ? allEndDates[allEndDates.length - 1] : p.endDate;

    // Overall project progress (leaf-weighted)
    const progress = getProjectProgress(allTasks);

    // Build table rows: for each stage, aggregate from its children
    let rowNum = 0;
    type Row = {
      num:         string;
      name:        string;
      startDate:   string;
      endDate:     string;
      duration:    number;
      percent:     number;
      status:      string;
      responsible: string;
      isStage:     boolean;
    };
    const rows: Row[] = [];

    stages.forEach(stage => {
      rowNum += 1;
      const children = subtasks
        .filter(t => t.parentId === stage.id)
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));

      if (children.length > 0) {
        // Aggregate stage row from children
        const childStarts  = children.map(t => t.startDate).filter(Boolean).sort();
        const childEnds    = children.map(t => t.endDate).filter(Boolean).sort();
        const totalDur     = children.reduce((s, t) => s + Math.max(1, t.duration), 0);
        const weightedPct  = children.reduce((s, t) => s + t.percentComplete * Math.max(1, t.duration), 0);
        const aggPct       = totalDur > 0 ? Math.round(weightedPct / totalDur) : 0;

        // Stage status: delayed if any child delayed, completed if all completed, else in_progress/not_started
        let aggStatus = 'not_started';
        if (children.every(t => t.status === 'completed')) {
          aggStatus = 'completed';
        } else if (children.some(t => t.status === 'delayed')) {
          aggStatus = 'delayed';
        } else if (children.some(t => t.status === 'in_progress')) {
          aggStatus = 'in_progress';
        }

        rows.push({
          num:         String(rowNum),
          name:        stage.name.toUpperCase(),
          startDate:   childStarts[0] ?? stage.startDate,
          endDate:     childEnds[childEnds.length - 1] ?? stage.endDate,
          duration:    totalDur,
          percent:     aggPct,
          status:      aggStatus,
          responsible: stage.responsible || '—',
          isStage:     true,
        });

        if (!onlyMaster) {
          let subNum = 0;
          children.forEach(sub => {
            subNum += 1;
            rows.push({
              num:         `${rowNum}.${subNum}`,
              name:        sub.name,
              startDate:   sub.startDate,
              endDate:     sub.endDate,
              duration:    sub.duration,
              percent:     sub.percentComplete,
              status:      sub.status,
              responsible: sub.responsible || '—',
              isStage:     false,
            });
          });
        }
      } else {
        // Standalone stage (no children)
        rows.push({
          num:         String(rowNum),
          name:        stage.name.toUpperCase(),
          startDate:   stage.startDate,
          endDate:     stage.endDate,
          duration:    stage.duration,
          percent:     stage.percentComplete,
          status:      stage.status,
          responsible: stage.responsible || '—',
          isStage:     true,
        });
      }
    });

    return { project: p, allTasks, progress, plannedEnd, rows };
  });

  // Global summary
  const activeProjectTasks = tasks.filter(t => activeProjects.some(p => p.id === t.projectId));
  const totalTasks = activeProjectTasks.length;
  const overallProgress = getProjectProgress(activeProjectTasks);

  const emissionDate = new Date().toLocaleDateString('pt-BR');
  const emissionTs   = new Date().toLocaleString('pt-BR');

  return (
    <div className="min-h-screen bg-background">
      {/* ── print styles injected via <style> ── */}
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: white !important; }
          table { width: 100%; border-collapse: collapse; font-size: 9px; }
          th, td { border: 1px solid #e2e8f0; padding: 3px 6px; }
          .stage-row { background-color: #EFF6FF !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          ${pageBreakPerBlock ? '.project-section { page-break-before: always; break-before: page; } .project-section:first-child { page-break-before: avoid; break-before: avoid; }' : '.project-section { break-inside: avoid; page-break-inside: avoid; }'}
          @page { margin: 12mm; size: A4 landscape; }
        }
      `}</style>

      {/* ── Non-print top bar ── */}
      <div className="no-print border-b bg-card py-4 px-6 sticky top-0 z-50 shadow-sm flex items-center justify-between flex-wrap gap-3 print:hidden">
        <Button variant="ghost" onClick={() => navigate('/')} className="gap-2">
          <ArrowLeft className="w-4 h-4" /> Voltar
        </Button>
        <span className="font-semibold text-slate-700">Relatório de Planejamento — Todas as Obras Ativas</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: '#475569', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={onlyMaster}
              onChange={(e) => setOnlyMaster(e.target.checked)}
              style={{ width: 15, height: 15, cursor: 'pointer' }}
            />
            Apenas Tarefas Mestres
          </label>

          <Button
            variant="outline"
            onClick={() => setShowOrganizer(v => !v)}
            className="gap-2"
          >
            <SlidersHorizontal className="w-4 h-4" /> Organizar Blocos
          </Button>

          <Button onClick={() => window.print()} className="gap-2" disabled={activeProjects.length === 0}>
            <Printer className="w-4 h-4" /> Imprimir / PDF
          </Button>
        </div>
      </div>

      {/* ── Printable content ── */}
      <div className="max-w-[1400px] mx-auto p-8 print:p-0 print:m-0 bg-white min-h-screen text-slate-900">

        {/* ── Block organizer (non-print) ── */}
        {showOrganizer && orderedActiveProjects.length > 0 && (
          <div className="no-print" style={{ background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: 12, padding: '14px 18px', marginBottom: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#1E3A8A' }}>
                Organizar por Bloco (HTML e PDF) — arraste ou use as setas para reordenar
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={pageBreakPerBlock}
                    onChange={(e) => setPageBreakPerBlock(e.target.checked)}
                    style={{ width: 14, height: 14, cursor: 'pointer' }}
                  />
                  1 bloco por página no PDF
                </label>
                <button type="button" onClick={() => setHiddenIds(new Set())} style={{ fontSize: 11, fontWeight: 700, color: '#2563EB', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 6, padding: '4px 8px', cursor: 'pointer' }}>Todos</button>
                <button type="button" onClick={() => setHiddenIds(new Set(rawActiveProjects.map(p => p.id)))} style={{ fontSize: 11, fontWeight: 700, color: '#64748B', background: '#F1F5F9', border: '1px solid #E2E8F0', borderRadius: 6, padding: '4px 8px', cursor: 'pointer' }}>Limpar</button>
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {orderedActiveProjects.map((p, idx) => {
                const isVis = !hiddenIds.has(p.id);
                return (
                  <div
                    key={p.id}
                    draggable
                    onDragStart={() => { dragSourceId.current = p.id; }}
                    onDragOver={(e) => { e.preventDefault(); if (dragSourceId.current !== p.id) setDragOverId(p.id); }}
                    onDrop={() => handleDrop(p.id)}
                    onDragEnd={() => { setDragOverId(null); dragSourceId.current = null; }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 6, padding: '5px 9px', borderRadius: 9,
                      border: dragOverId === p.id ? '2px solid #2563EB' : isVis ? '1px solid #93C5FD' : '1px dashed #CBD5E1',
                      background: isVis ? '#EFF6FF' : 'white', opacity: isVis ? 1 : 0.55, cursor: 'grab'
                    }}
                  >
                    <GripVertical size={13} color="#64748B" />
                    <span style={{ fontSize: 10, fontWeight: 800, color: '#1E40AF', background: 'white', border: '1px solid #BFDBFE', borderRadius: 5, padding: '1px 5px' }}>{idx + 1}</span>
                    <button type="button" onClick={() => toggleBlock(p.id)} style={{ display: 'flex', alignItems: 'center', gap: 5, border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 12, fontWeight: 700, color: '#0F172A', padding: 0 }}>
                      {isVis ? <CheckSquare size={14} color="#2563EB" /> : <Square size={14} color="#94A3B8" />}
                      {p.name}
                    </button>
                    <button type="button" onClick={() => moveBlock(p.id, -1)} disabled={idx === 0} style={{ border: '1px solid #CBD5E1', background: 'white', borderRadius: 4, padding: '2px 3px', cursor: idx === 0 ? 'not-allowed' : 'pointer', opacity: idx === 0 ? 0.35 : 1 }}><ArrowUp size={11} /></button>
                    <button type="button" onClick={() => moveBlock(p.id, 1)} disabled={idx === orderedActiveProjects.length - 1} style={{ border: '1px solid #CBD5E1', background: 'white', borderRadius: 4, padding: '2px 3px', cursor: idx === orderedActiveProjects.length - 1 ? 'not-allowed' : 'pointer', opacity: idx === orderedActiveProjects.length - 1 ? 0.35 : 1 }}><ArrowDown size={11} /></button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Report header ── */}
        <div style={{ borderBottom: '2px solid #CBD5E1', paddingBottom: '20px', marginBottom: '24px', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <img src="/logo.jpg" alt="Logo Buddy Construtora" style={{ width: '56px', height: '56px', objectFit: 'contain' }} />
            <div>
              <h1 style={{ fontSize: '22px', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.5px' }}>
                Relatório de Planejamento — Todas as Obras Ativas
              </h1>
              <p style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '2px', margin: '4px 0 0' }}>
                Buddy Construtora
              </p>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <p style={{ fontSize: '11px', color: '#94A3B8', fontWeight: 600, margin: 0 }}>Data de Emissão</p>
            <p style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A', margin: '2px 0 0' }}>{emissionDate}</p>
          </div>
        </div>

        {/* ── Global summary box ── */}
        <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '20px', marginBottom: '32px' }}>
          <h2 style={{ fontSize: '13px', fontWeight: 800, color: '#1E293B', textTransform: 'uppercase', letterSpacing: '1px', margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Building2 style={{ width: '16px', height: '16px', color: '#2563EB' }} />
            Resumo Consolidado de Todas as Obras
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '32px' }}>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: '11px', color: '#64748B', fontWeight: 600, margin: '0 0 8px' }}>
                Progresso Geral (média ponderada por duração)
              </p>
              <div style={{ background: '#E2E8F0', borderRadius: '99px', height: '14px', overflow: 'hidden', border: '1px solid #CBD5E1' }}>
                <div style={{ width: `${overallProgress}%`, height: '100%', background: '#2563EB', borderRadius: '99px' }} />
              </div>
            </div>
            <div style={{ fontSize: '48px', fontWeight: 900, color: '#2563EB', lineHeight: 1 }}>
              {overallProgress}%
            </div>
          </div>
          <div style={{ display: 'flex', gap: '40px', marginTop: '16px', paddingTop: '16px', borderTop: '1px solid #E2E8F0' }}>
            <div>
              <p style={{ fontSize: '10px', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1px', margin: 0 }}>Obras Ativas</p>
              <p style={{ fontSize: '28px', fontWeight: 900, color: '#0F172A', margin: '2px 0 0' }}>{activeProjects.length}</p>
            </div>
            <div>
              <p style={{ fontSize: '10px', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1px', margin: 0 }}>Total de Tarefas</p>
              <p style={{ fontSize: '28px', fontWeight: 900, color: '#0F172A', margin: '2px 0 0' }}>{totalTasks}</p>
            </div>
          </div>
        </div>

        {/* ── No projects fallback ── */}
        {activeProjects.length === 0 && (
          <div style={{ textAlign: 'center', padding: '60px 0', color: '#94A3B8', fontSize: '15px' }}>
            Nenhuma obra ativa encontrada.
          </div>
        )}

        {/* ── Per-project sections ── */}
        {projectData.map(({ project, allTasks, progress, plannedEnd, rows }, idx) => (
          <div
            key={project.id}
            className="project-section"
            style={{ marginBottom: idx < projectData.length - 1 ? '48px' : '0' }}
          >
            {/* Project section header */}
            <div style={{
              background: 'linear-gradient(135deg, #1E3A8A 0%, #2563EB 100%)',
              borderRadius: '8px 8px 0 0',
              padding: '14px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              WebkitPrintColorAdjust: 'exact',
              printColorAdjust: 'exact',
            } as React.CSSProperties}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Building2 style={{ width: '18px', height: '18px', color: '#BFDBFE', flexShrink: 0 }} />
                <div>
                  <h2 style={{ fontSize: '15px', fontWeight: 900, color: '#FFFFFF', margin: 0 }}>
                    {project.name}
                  </h2>
                  <div style={{ display: 'flex', gap: '16px', marginTop: '4px' }}>
                    <span style={{ fontSize: '10px', color: '#BFDBFE', fontWeight: 600 }}>
                      Início: {fmtDate(project.startDate)}
                    </span>
                    {plannedEnd && (
                      <span style={{ fontSize: '10px', color: '#BFDBFE', fontWeight: 600 }}>
                        Previsão de Término: {fmtDate(plannedEnd)}
                      </span>
                    )}
                    <span style={{ fontSize: '10px', color: '#BFDBFE', fontWeight: 600 }}>
                      Tarefas: {allTasks.length}
                    </span>
                  </div>
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: '32px', fontWeight: 900, color: '#FFFFFF', lineHeight: 1 }}>
                  {progress}%
                </span>
                <div style={{ background: 'rgba(255,255,255,0.2)', borderRadius: '99px', height: '6px', width: '100px', marginTop: '4px', overflow: 'hidden' }}>
                  <div style={{ width: `${progress}%`, height: '100%', background: '#93C5FD', borderRadius: '99px' }} />
                </div>
              </div>
            </div>

            {/* Planning table */}
            {rows.length === 0 ? (
              <div style={{ padding: '20px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderTop: 'none', borderRadius: '0 0 8px 8px', color: '#94A3B8', fontSize: '13px' }}>
                Nenhuma tarefa cadastrada nesta obra.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                  <thead>
                    <tr>
                      {['Nº', 'Nome da Tarefa', 'Início', 'Fim', 'Dur. (d)', '%', 'Status', 'Responsável'].map(h => (
                        <th
                          key={h}
                          style={{
                            border: '1px solid #CBD5E1',
                            padding: '7px 10px',
                            textAlign: h === 'Nº' || h === 'Dur. (d)' || h === '%' ? 'center' : 'left',
                            fontWeight: 800,
                            fontSize: '10px',
                            textTransform: 'uppercase',
                            letterSpacing: '0.6px',
                            color: '#1E40AF',
                            background: '#DBEAFE',
                            whiteSpace: 'nowrap',
                            WebkitPrintColorAdjust: 'exact',
                            printColorAdjust: 'exact',
                          } as React.CSSProperties}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, rIdx) => {
                      const isStage = row.isStage;
                      const statusColor = STATUS_COLOR[row.status] ?? '#64748B';
                      return (
                        <tr
                          key={rIdx}
                          className={isStage ? 'stage-row' : ''}
                          style={{
                            background: isStage ? '#EFF6FF' : rIdx % 2 === 0 ? '#FFFFFF' : '#F8FAFC',
                            WebkitPrintColorAdjust: 'exact',
                            printColorAdjust: 'exact',
                          } as React.CSSProperties}
                        >
                          {/* Nº */}
                          <td style={{ border: '1px solid #E2E8F0', padding: '5px 8px', textAlign: 'center', fontWeight: isStage ? 700 : 400, color: '#475569', whiteSpace: 'nowrap', fontSize: '10px' }}>
                            {row.num}
                          </td>
                          {/* Nome */}
                          <td style={{ border: '1px solid #E2E8F0', padding: '5px 8px', fontWeight: isStage ? 800 : 400, color: isStage ? '#1E3A8A' : '#334155', paddingLeft: isStage ? '8px' : '22px' }}>
                            {!isStage && <span style={{ color: '#94A3B8', marginRight: '4px' }}>└</span>}
                            {row.name}
                          </td>
                          {/* Início */}
                          <td style={{ border: '1px solid #E2E8F0', padding: '5px 8px', whiteSpace: 'nowrap', color: '#475569', fontWeight: isStage ? 600 : 400, fontSize: '10px' }}>
                            {fmtDate(row.startDate)}
                          </td>
                          {/* Fim */}
                          <td style={{ border: '1px solid #E2E8F0', padding: '5px 8px', whiteSpace: 'nowrap', color: '#475569', fontWeight: isStage ? 600 : 400, fontSize: '10px' }}>
                            {fmtDate(row.endDate)}
                          </td>
                          {/* Dur. */}
                          <td style={{ border: '1px solid #E2E8F0', padding: '5px 8px', textAlign: 'center', color: '#475569', fontWeight: isStage ? 600 : 400, fontSize: '10px' }}>
                            {row.duration > 0 ? row.duration : '—'}
                          </td>
                          {/* % with mini progress bar */}
                          <td style={{ border: '1px solid #E2E8F0', padding: '5px 8px', textAlign: 'center', minWidth: '72px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <div style={{ flex: 1, background: '#E2E8F0', borderRadius: '99px', height: '6px', overflow: 'hidden' }}>
                                <div style={{ width: `${row.percent}%`, height: '100%', background: row.percent === 100 ? '#16A34A' : '#2563EB', borderRadius: '99px' }} />
                              </div>
                              <span style={{ fontSize: '9px', fontWeight: 700, color: '#334155', whiteSpace: 'nowrap' }}>{row.percent}%</span>
                            </div>
                          </td>
                          {/* Status badge */}
                          <td style={{ border: '1px solid #E2E8F0', padding: '5px 8px', whiteSpace: 'nowrap' }}>
                            <span style={{ display: 'inline-block', padding: '1px 6px', borderRadius: '99px', fontSize: '9px', fontWeight: 700, color: '#FFFFFF', background: statusColor, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } as React.CSSProperties}>
                              {STATUS_LABEL[row.status] ?? row.status}
                            </span>
                          </td>
                          {/* Responsável */}
                          <td style={{ border: '1px solid #E2E8F0', padding: '5px 8px', color: '#475569', fontWeight: isStage ? 600 : 400, fontSize: '10px' }}>
                            {row.responsible}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Progress summary footer bar under table */}
            <div style={{ border: '1px solid #E2E8F0', borderTop: 'none', borderRadius: '0 0 8px 8px', padding: '8px 16px', background: '#F8FAFC', display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{ fontSize: '10px', color: '#64748B', fontWeight: 600 }}>Progresso da Obra:</span>
              <div style={{ flex: 1, background: '#E2E8F0', borderRadius: '99px', height: '8px', overflow: 'hidden' }}>
                <div style={{ width: `${progress}%`, height: '100%', background: progress === 100 ? '#16A34A' : '#2563EB', borderRadius: '99px' }} />
              </div>
              <span style={{ fontSize: '11px', fontWeight: 900, color: '#2563EB' }}>{progress}%</span>
            </div>
          </div>
        ))}

        {/* ── Footer ── */}
        <div style={{ marginTop: '48px', paddingTop: '16px', borderTop: '1px solid #E2E8F0', textAlign: 'center', fontSize: '10px', color: '#94A3B8', fontWeight: 500 }}>
          Relatório gerado pelo Sistema de Planejamento — Buddy Construtora &nbsp;·&nbsp; {emissionTs}
        </div>

      </div>
    </div>
  );
}
