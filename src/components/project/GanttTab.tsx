import { useState, useMemo, useRef, useEffect, Fragment } from 'react';
import { Project, Task, ServiceFront, getCriticalTaskIds, safeParseDate, calculateSCurve, getProjectProgress } from '@/types/project';
import { useProjects } from '@/hooks/useProjects';
import { Button } from '@/components/ui/button';
import { Calendar, ChevronDown, ChevronRight, Users, Download, ZoomIn, ZoomOut, Briefcase, Maximize2, Minimize2 } from 'lucide-react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { toast } from 'sonner';

type ViewMode = 'diario' | 'semanal' | 'mensal';

function getWeekNumber(d: Date): string {
  const date = new Date(d.getTime());
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 3 - (date.getDay() + 6) % 7);
  const week1 = new Date(date.getFullYear(), 0, 4);
  const week = Math.round(((date.getTime() - week1.getTime()) / 86400000 - 3 + (week1.getDay() + 6) % 7) / 7 + 1);
  return 'S' + week.toString().padStart(2, '0');
}

export default function GanttTab({ project }: { project: Project }) {
  const [viewMode, setViewMode] = useState<ViewMode>('semanal');
  const { getTasksForProject } = useProjects();
  const allTasks = useMemo(() => 
    getTasksForProject(project.id)
  , [getTasksForProject, project.id]);
  
  const [sortMode, setSortMode] = useState<'manual' | 'chronological'>('manual');
  const [showCriticalPath, setShowCriticalPath] = useState(false);
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [collapsedTasks, setCollapsedTasks] = useState<Set<string>>(() => {
    // Collect all task IDs that act as parents (have subtasks) to keep them collapsed by default
    const parentIds = allTasks.filter(t => t.parentId).map(t => t.parentId!);
    return new Set(parentIds);
  });
  const [clickedBars, setClickedBars] = useState<Set<string>>(new Set());
  const [todayHovered, setTodayHovered] = useState(false);
  const [filterStart, setFilterStart] = useState('');
  const [filterEnd, setFilterEnd] = useState('');
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<HTMLDivElement>(null);
  const [scrollFraction, setScrollFraction] = useState(0);
  const [zoomLevel, setZoomLevel] = useState<number>(1.0);
  const [showFrentesInGantt, setShowFrentesInGantt] = useState(false);
  const [containerWidth, setContainerWidth] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggleFullscreen = () => {
    const el = document.getElementById('gantt-chart-container');
    if (!el) return;
    
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(err => {
        console.error("Erro ao entrar em tela cheia:", err);
      });
    } else {
      document.exitFullscreen();
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (!timelineRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (let entry of entries) {
        setContainerWidth(entry.contentRect.width);
      }
    });
    observer.observe(timelineRef.current);
    return () => observer.disconnect();
  }, []);

  const hasFilter = filterStart !== '' || filterEnd !== '';

  // CPM critical path set
  const criticalSet = useMemo(() => getCriticalTaskIds(allTasks), [allTasks]);

  // S-Curve: planned vs actual progress up to today
  const { plannedToday, actualToday } = useMemo(() => {
    const curve = calculateSCurve(allTasks, project);
    if (curve.length === 0) return { plannedToday: 0, actualToday: 0 };
    const todayTs = new Date().setHours(12, 0, 0, 0);
    // Find the point at or just before today
    const points = curve.filter(p => p.timestamp <= todayTs);
    if (points.length === 0) return { plannedToday: 0, actualToday: curve[curve.length - 1]?.realizado ?? 0 };
    const latest = points[points.length - 1];
    return { plannedToday: latest.planejado, actualToday: latest.realizado };
  }, [allTasks, project]);

  const { visibleTasks, hasChildrenMap, depthMap, computedBounds, computedProgress, wbsMap } = useMemo(() => {
    const map = new Map<string | undefined, Task[]>();
    allTasks.forEach(t => {
      const pId = t.parentId || undefined;
      if (!map.has(pId)) map.set(pId, []);
      map.get(pId)!.push(t);
    });

    const hasChildrenMap = new Map<string, boolean>();
    const depth = new Map<string, number>();
    const bounds = new Map<string, { start: string, end: string }>();
    const progress = new Map<string, number>();
    
    // Compute dynamic bounds for summary tasks based on children (MS Project style)
    const computeBounds = (taskId: string): { start: number, end: number, avgProgress: number } | null => {
      const children = map.get(taskId) || [];
      if (children.length === 0) {
        const t = allTasks.find(x => x.id === taskId);
        return t ? { 
          start: safeParseDate(t.startDate), 
          end: safeParseDate(t.endDate),
          avgProgress: t.percentComplete
        } : null;
      }
      
      let minStart = Infinity;
      let maxEnd = -Infinity;
      let totalProg = 0;
      let count = 0;
      
      children.forEach(c => {
        const cbounds = computeBounds(c.id);
        if (cbounds) {
          minStart = Math.min(minStart, cbounds.start);
          maxEnd = Math.max(maxEnd, cbounds.end);
          totalProg += cbounds.avgProgress;
          count++;
        }
      });
      
      const avg = count > 0 ? Math.round(totalProg / count) : 0;
      
      if (minStart !== Infinity && maxEnd !== -Infinity) {
        const sStr = new Date(minStart).toISOString().split('T')[0];
        const eStr = new Date(maxEnd).toISOString().split('T')[0];
        bounds.set(taskId, {
          start: sStr,
          end: eStr
        });
        progress.set(taskId, avg);
        return { start: minStart, end: maxEnd, avgProgress: avg };
      }
      return null;
    };

    allTasks.forEach(t => {
      const childList = map.get(t.id) || [];
      const childIsParent = childList.length > 0;
      hasChildrenMap.set(t.id, childIsParent);
      if (childIsParent) {
        computeBounds(t.id);
      }
    });

    // Build WBS map based on fixed manual order (Planning order)
    const wbsMap = new Map<string, string>();
    const generateWBS = (parentId: string | undefined, parentNumber?: string) => {
      const children = map.get(parentId) || [];
      children.sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
      children.forEach((child, index) => {
        const myNumber = parentNumber ? `${parentNumber}.${index + 1}` : `${index + 1}`;
        wbsMap.set(child.id, myNumber);
        generateWBS(child.id, myNumber);
      });
    };
    generateWBS(undefined);

    // Build visible list based on sortMode
    const visible: Task[] = [];
    
    if (sortMode === 'chronological') {
      // Flat hierarchical view: Keep parent-child grouping but sort siblings by date
      const traverseCrono = (parentId: string | undefined, currentDepth: number) => {
        const children = map.get(parentId) || [];
        children.sort((a, b) => (a.startDate || '9999').localeCompare(b.startDate || '9999'));

        children.forEach((child) => {
          depth.set(child.id, currentDepth);
          visible.push(child);
          if (hasChildrenMap.get(child.id) && !collapsedTasks.has(child.id)) {
            traverseCrono(child.id, currentDepth + 1);
          }
        });
      };
      traverseCrono(undefined, 0);
    } else {
      // Manual EAP logic (Synchronized with Planning)
      const traverseManual = (parentId: string | undefined, currentDepth: number) => {
        const children = map.get(parentId) || [];
        children.sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));

        children.forEach((child) => {
          depth.set(child.id, currentDepth);
          visible.push(child);
          if (hasChildrenMap.get(child.id) && !collapsedTasks.has(child.id)) {
            traverseManual(child.id, currentDepth + 1);
          }
        });
      };
      traverseManual(undefined, 0);
    }

    return { visibleTasks: visible, hasChildrenMap, depthMap: depth, computedBounds: bounds, computedProgress: progress, wbsMap };
  }, [allTasks, collapsedTasks, sortMode]);

  // Project-level summary bar (OBRA)
  const projectSummary = useMemo(() => {
    if (allTasks.length === 0) return null;
    const leafTasks = allTasks.filter(t => !hasChildrenMap.get(t.id));
    if (leafTasks.length === 0) return null;
    const starts = leafTasks.map(t => safeParseDate(t.startDate)).filter(v => v > 0);
    const ends   = leafTasks.map(t => safeParseDate(t.endDate)).filter(v => v > 0);
    if (starts.length === 0 || ends.length === 0) return null;
    const startStr = new Date(Math.min(...starts)).toISOString().split('T')[0];
    const endStr   = new Date(Math.max(...ends)).toISOString().split('T')[0];
    const totalProgress = getProjectProgress(allTasks);
    return { startStr, endStr, totalProgress };
  }, [allTasks, hasChildrenMap]);

  const filteredTasks = visibleTasks;

  const ganttRows = useMemo(() => {
    const rows: Array<{
      id: string;
      type: 'task' | 'frente';
      task: Task;
      frente?: ServiceFront;
      depth: number;
      wbs: string;
    }> = [];
    
    filteredTasks.forEach(task => {
      const depth = depthMap.get(task.id) || 0;
      const wbs = wbsMap.get(task.id) || '';
      rows.push({
        id: task.id,
        type: 'task',
        task,
        depth,
        wbs
      });
      if (showFrentesInGantt && task.frentes && task.frentes.length > 0) {
        task.frentes.forEach((frente, fIdx) => {
          rows.push({
            id: `${task.id}-frente-${frente.id}`,
            type: 'frente',
            task,
            frente,
            depth: depth + 1,
            wbs: `${wbs}.${fIdx + 1}`
          });
        });
      }
    });
    return rows;
  }, [filteredTasks, depthMap, wbsMap, showFrentesInGantt]);

  const toggleCollapse = (taskId: string) => {
    setCollapsedTasks(prev => {
      const next = new Set(prev);
      if (next.has(taskId)) {
        next.delete(taskId);
      } else {
        next.add(taskId);
      }
      return next;
    });
  };

  const toggleBarClick = (taskId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setClickedBars(prev => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  };

  const { minDate, maxDate, totalDays } = useMemo(() => {
    if (allTasks.length === 0) {
      const s = new Date(project.startDate);
      const e = new Date(project.endDate);
      return { minDate: s.getTime(), maxDate: e.getTime(), totalDays: 30 };
    }

    let taskDates = allTasks.flatMap(t => {
      const b = computedBounds.get(t.id) || { start: t.startDate, end: t.endDate };
      return [safeParseDate(b.start), safeParseDate(b.end)];
    }).filter(d => d > 0);

    if (taskDates.length === 0) {
      taskDates = [safeParseDate(project.startDate), safeParseDate(project.endDate)].filter(d => d > 0);
      if (taskDates.length === 0) taskDates = [Date.now()];
    }
    const validProjectStart = safeParseDate(project.startDate);
    const validProjectEnd = safeParseDate(project.endDate);
    
    let start = Math.min(...taskDates, validProjectStart > 0 ? validProjectStart : taskDates[0]);
    let end = Math.max(...taskDates, validProjectEnd > 0 ? validProjectEnd : taskDates[0]);

    // Add padding to timeline (1 week before, 4 weeks after)
    const startDate = new Date(start);
    startDate.setDate(startDate.getDate() - 7);
    start = startDate.getTime();

    const endDate = new Date(end);
    endDate.setDate(endDate.getDate() + 30);
    end = endDate.getTime();

    return { 
      minDate: start, 
      maxDate: end, 
      totalDays: Math.ceil((end - start) / 86400000)
    };
  }, [allTasks, computedBounds, project]);

  const ticks = useMemo(() => {
    const list: Date[] = [];
    const current = new Date(minDate);
    
    if (viewMode === 'diario') {
      while (current.getTime() <= maxDate) {
        list.push(new Date(current));
        current.setDate(current.getDate() + 1);
      }
    } else if (viewMode === 'semanal') {
      // Align to start of week (Sunday)
      current.setDate(current.getDate() - current.getDay());
      while (current.getTime() <= maxDate) {
        list.push(new Date(current));
        current.setDate(current.getDate() + 7);
      }
    } else {
      current.setDate(1);
      while (current.getTime() <= maxDate) {
        list.push(new Date(current));
        current.setMonth(current.getMonth() + 1);
      }
    }
    return list;
  }, [minDate, maxDate, viewMode]);

  const daysPerTick = viewMode === 'diario' ? 1 : viewMode === 'semanal' ? 7 : 30;

  const pixelsPerDay = useMemo(() => {
    const basePixels = (viewMode === 'diario' ? 45 : viewMode === 'semanal' ? 12 : 4) * zoomLevel;
    // Sidebar is w-80 = 320px. Plus some scrollbars/borders margins.
    const minTimelineWidth = containerWidth > 350 ? containerWidth - 350 : 600;
    const calculatedWidth = ticks.length * basePixels * daysPerTick;
    if (zoomLevel >= 1.0 && calculatedWidth < minTimelineWidth) {
      return minTimelineWidth / (ticks.length * daysPerTick);
    }
    return basePixels;
  }, [viewMode, zoomLevel, containerWidth, ticks, daysPerTick]);

  const timelineWidth = ticks.length * (viewMode === 'diario' ? pixelsPerDay : viewMode === 'semanal' ? pixelsPerDay * 7 : pixelsPerDay * 30);
  const tickWidth = viewMode === 'diario' ? pixelsPerDay : viewMode === 'semanal' ? pixelsPerDay * 7 : pixelsPerDay * 30;

  const timelineStartDate = useMemo(() => {
    return ticks[0] ? ticks[0].getTime() : minDate;
  }, [ticks, minDate]);

  const getPosition = (dateStr: string) => {
    const date = safeParseDate(dateStr);
    return ((date - timelineStartDate) / 86400000) * pixelsPerDay;
  };

  const today = new Date().toISOString().split('T')[0];
  const todayPos = getPosition(today);

  // Auto-scroll to "Today" on mount
  useEffect(() => {
    if (timelineRef.current && todayPos > 0) {
      timelineRef.current.scrollLeft = Math.max(0, todayPos - 300);
    }
  }, [todayPos]);

  const handleExportVisualPDF = async () => {
    const el = document.getElementById('gantt-chart-container');
    if (!el) return;

    toast.loading('Gerando PDF do cronograma completo... (Isso pode levar alguns segundos)', { id: 'pdf-export' });
    try {
      const approxWidth = Math.max(el.scrollWidth, el.clientWidth, 1200);
      const approxHeight = Math.max(el.scrollHeight, el.clientHeight, 600);
      const renderScale = approxWidth * approxHeight > 4_000_000 ? 1.25 : 1.5;

      const canvas = await html2canvas(el, {
        scale: renderScale,
        useCORS: true,
        backgroundColor: '#ffffff',
        onclone: (doc) => {
          const clonedEl = doc.getElementById('gantt-chart-container');
          if (clonedEl) {
             // Let timeline unroll horizontally
             const flexTimelineContainer = clonedEl.querySelector('.overflow-x-visible') as HTMLElement;
             if (flexTimelineContainer) {
                flexTimelineContainer.style.overflow = 'visible';
                flexTimelineContainer.style.width = 'max-content';
             }
             
             // Avoid html2canvas bug shifting coordinates based on scroll state
             const allElements = clonedEl.querySelectorAll('*');
             allElements.forEach((el: any) => {
                 if (el.scrollLeft !== undefined) el.scrollLeft = 0;
                 if (el.scrollTop !== undefined) el.scrollTop = 0;
             });
             
             // Unroll vertical hidden elements (sidebar list, etc) to prevent cropping
             const hiddenOverflows = clonedEl.querySelectorAll('.overflow-y-hidden, .overflow-hidden, .overflow-x-auto');
             hiddenOverflows.forEach((el: any) => {
                el.style.overflow = 'visible';
             });
             
             // The user requested to hide the dependency arrows ONLY in the PDF 
             // because html2canvas has inherent bugs accurately positioning SVG coordinates over large scaled DOMs.
             const svgArrows = clonedEl.querySelector('.pdf-hide-arrows') as HTMLElement;
             if (svgArrows) {
                 svgArrows.style.display = 'none';
             }

             // Hide controls bar in PDF
             const controls = clonedEl.querySelector('.pdf-hide-controls') as HTMLElement;
             if (controls) {
                 controls.style.display = 'none';
             }
             
             // Remove flex truncation that causes html2canvas to slice text in half vertically
             const truncates = clonedEl.querySelectorAll('.truncate');
             truncates.forEach((el: any) => {
                el.classList.remove('truncate');
                el.style.whiteSpace = 'nowrap';
             });
             
             clonedEl.style.width = 'max-content';
             clonedEl.style.height = 'max-content';
             clonedEl.style.overflow = 'visible';
             clonedEl.style.backgroundColor = '#ffffff';
             
             // Ensure parent flex containers stretch to hold their fully unrolled children
             const innerFlexes = clonedEl.querySelectorAll('.flex-1');
             innerFlexes.forEach((el: any) => {
                el.style.width = 'max-content';
                el.style.height = 'max-content';
             });
          }
        }
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.84);

      // Calculate real PDF dimensions based on CSS pixels (assuming 96 dpi -> 1px = ~0.264583 mm)
      const pxToMm = 0.2645833333;
      const cssWidth = canvas.width / renderScale;
      const cssHeight = canvas.height / renderScale;

      const widthMm = cssWidth * pxToMm;
      const heightMm = cssHeight * pxToMm;

      const marginMm = 10;
      const titleHeightMm = 15;

      // Creates a dynamic custom page size fitting the full continuous graph with stream compression
      const pdf = new jsPDF({
        orientation: widthMm > heightMm ? 'landscape' : 'portrait',
        unit: 'mm',
        format: [widthMm + (marginMm * 2), heightMm + (marginMm * 2) + titleHeightMm],
        compress: true,
      });

      pdf.setFontSize(16);
      pdf.text(`Cronograma Completo: ${project.name}`, marginMm, marginMm + 6);
      pdf.addImage(imgData, 'JPEG', marginMm, marginMm + titleHeightMm, widthMm, heightMm, 'gantt-visual', 'FAST');
      
      pdf.save(`Cronograma_${project.name}_Completo.pdf`);
      toast.success('Cronograma Completo exportado com sucesso!', { id: 'pdf-export' });
    } catch(err) {
      console.error(err);
      toast.error('Erro ao gerar PDF completo.', { id: 'pdf-export' });
    }
  };

  return (
    <div className="space-y-5">
      <div 
        className={`rounded-[var(--radius)] overflow-hidden border border-border/30 shadow-[0_8px_30px_rgb(0,0,0,0.04)] flex flex-col transition-all duration-300 bg-background dark:bg-card ${
          isFullscreen ? 'w-full h-full p-6 z-50' : 'p-5'
        }`} 
        id="gantt-chart-container"
      >
        {/* Controls Bar inside the container */}
        <div className="flex justify-between items-center flex-wrap gap-4 mb-4 pb-4 border-b border-border/40 pdf-hide-controls shrink-0">
          <div>
            <h2 className="font-display font-bold text-lg text-foreground">Cronograma (Gantt)</h2>
          </div>
          
          <div className="flex items-center flex-wrap gap-3">
            <div className="bg-muted/50 p-1 rounded-xl flex gap-1 border border-border/40">
              <Button 
                variant={sortMode === 'manual' ? 'secondary' : 'ghost'} 
                size="sm" 
                className={`text-xs h-8 px-4 rounded-lg transition-all ${sortMode === 'manual' ? 'shadow-sm bg-background border border-border/50' : 'text-muted-foreground hover:text-foreground'}`}
                onClick={() => setSortMode('manual')}
                title="Ordenar conforme o Planejamento"
              >
                Manual
              </Button>
              <Button 
                variant={sortMode === 'chronological' ? 'secondary' : 'ghost'} 
                size="sm" 
                className={`text-xs h-8 px-4 rounded-lg transition-all ${sortMode === 'chronological' ? 'shadow-sm bg-background border border-border/50' : 'text-muted-foreground hover:text-foreground'}`}
                onClick={() => setSortMode('chronological')}
                title="Ordenar por data de início"
              >
                Crono
              </Button>
            </div>

            {/* View Mode Discrete Buttons */}
            <div className="bg-muted/50 p-1 rounded-xl flex gap-1 border border-border/40">
              <Button 
                variant={viewMode === 'diario' ? 'secondary' : 'ghost'} 
                size="sm" 
                className={`text-xs h-8 px-4 rounded-lg transition-all ${viewMode === 'diario' ? 'shadow-sm bg-background border border-border/50' : 'text-muted-foreground hover:text-foreground'}`}
                onClick={() => setViewMode('diario')}
              >
                Dia
              </Button>
              <Button 
                variant={viewMode === 'semanal' ? 'secondary' : 'ghost'} 
                size="sm" 
                className={`text-xs h-8 px-4 rounded-lg transition-all ${viewMode === 'semanal' ? 'shadow-sm bg-background border border-border/50' : 'text-muted-foreground hover:text-foreground'}`}
                onClick={() => setViewMode('semanal')}
              >
                Semana
              </Button>
              <Button 
                variant={viewMode === 'mensal' ? 'secondary' : 'ghost'} 
                size="sm" 
                className={`text-xs h-8 px-4 rounded-lg transition-all ${viewMode === 'mensal' ? 'shadow-sm bg-background border border-border/50' : 'text-muted-foreground hover:text-foreground'}`}
                onClick={() => setViewMode('mensal')}
              >
                Mês
              </Button>
            </div>

            {/* Zoom Controls */}
            <div className="bg-muted/50 p-1 rounded-xl flex gap-1 border border-border/40 items-center">
              <Button 
                variant="ghost" 
                size="icon"
                className="w-8 h-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-background/50"
                onClick={() => setZoomLevel(prev => Math.max(0.1, prev - 0.1))}
                title="Zoom Out"
              >
                <ZoomOut className="w-4 h-4" />
              </Button>
              <span className="text-[10px] font-bold px-1 text-muted-foreground select-none min-w-[32px] text-center">
                {Math.round(zoomLevel * 100)}%
              </span>
              <Button 
                variant="ghost" 
                size="icon"
                className="w-8 h-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-background/50"
                onClick={() => setZoomLevel(prev => Math.min(3.0, prev + 0.1))}
                title="Zoom In"
              >
                <ZoomIn className="w-4 h-4" />
              </Button>
            </div>

            <Button
              variant={showCriticalPath ? 'secondary' : 'outline'} 
              size="sm" 
              className={`h-8 rounded-lg gap-2 text-xs font-semibold px-4 transition-all ${showCriticalPath ? 'bg-destructive/10 border-destructive/30 text-destructive' : 'text-muted-foreground hover:text-foreground'}`}
              onClick={() => setShowCriticalPath(!showCriticalPath)}
            >
              <Calendar className="w-3.5 h-3.5" />
              Caminho Crítico
            </Button>

            <Button 
              variant={showAllLabels ? 'secondary' : 'outline'} 
              size="sm" 
              className={`h-8 rounded-lg gap-2 text-xs font-semibold px-4 transition-all ${showAllLabels ? 'bg-primary/10 border-primary/30 text-primary' : 'text-muted-foreground hover:text-foreground'}`}
              onClick={() => setShowAllLabels(!showAllLabels)}
            >
              <Users className="w-3.5 h-3.5" />
              Exibir Responsáveis
            </Button>

            <Button 
              variant={showFrentesInGantt ? 'secondary' : 'outline'} 
              size="sm" 
              className={`h-8 rounded-lg gap-2 text-xs font-semibold px-4 transition-all ${showFrentesInGantt ? 'bg-primary/10 border-primary/30 text-primary animate-pulse-subtle' : 'text-muted-foreground hover:text-foreground'}`}
              onClick={() => setShowFrentesInGantt(!showFrentesInGantt)}
            >
              <Briefcase className="w-3.5 h-3.5" />
              Exibir Frentes de Serviço
            </Button>

            <Button onClick={handleExportVisualPDF} size="sm" className="h-8 rounded-lg gap-2 text-xs font-semibold px-4 shadow-sm bg-primary/90 hover:bg-primary text-primary-foreground transition-all">
              <Download className="w-3.5 h-3.5" />
              Salvar PDF Visual
            </Button>

            <Button 
              onClick={toggleFullscreen} 
              variant="outline"
              size="sm" 
              className="h-8 rounded-lg gap-2 text-xs font-semibold px-4 text-muted-foreground hover:text-foreground transition-all"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  Sair de Tela Cheia
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  Ver em Tela Cheia
                </>
              )}
            </Button>
          </div>
        </div>

        <div 
          ref={timelineRef}
          className={`flex flex-col flex-1 overflow-auto relative scrollbar-thin scrollbar-thumb-muted-foreground/20 ${
            isFullscreen ? 'h-[calc(100vh-140px)] max-h-none' : 'max-h-[calc(100vh-280px)] min-h-[500px]'
          }`}
          onScroll={e => {
            const el = e.currentTarget;
            const maxScroll = el.scrollWidth - el.clientWidth;
            if (maxScroll > 0) setScrollFraction(el.scrollLeft / maxScroll);
          }}
        >
          {/* Unified Gantt Layout Table */}
          <div className="flex flex-row flex-1 relative" style={{ minWidth: 'max-content' }}>
            
            {/* Sidebar Column (Atividades) */}
            <div className="w-80 shrink-0 border-r border-border bg-background dark:bg-card z-40 sticky left-0 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]">
              {/* Sticky Title */}
              <div 
                className="h-12 border-b border-border flex items-center px-4 font-bold text-[10px] uppercase tracking-widest text-muted-foreground/70 bg-muted/95 dark:bg-card/95 backdrop-blur-sm sticky top-0 z-50"
                style={{ height: '48px' }}
              >
                Atividade
              </div>

              {/* List of Tasks */}
              {ganttRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground italic">
                  {hasFilter ? 'Nenhuma atividade no período selecionado.' : 'Nenhuma tarefa visível'}
                </div>
              ) : (
                ganttRows.map(row => {
                  const { task, frente, type, depth, wbs } = row;
                  const hasChildren = type === 'task' && (hasChildrenMap.get(task.id) || false);
                  const isCollapsed = type === 'task' && collapsedTasks.has(task.id);
                  
                  return (
                     <div 
                      key={row.id} 
                      className="h-10 flex flex-col justify-center px-4 border-b border-border/90 hover:bg-muted/10 bg-background dark:bg-card transition-colors group shrink-0"
                      style={{ height: '40px' }}
                    >
                      <div 
                        className="flex items-center gap-1.5 w-full"
                        style={{ paddingLeft: `${depth * 1}rem` }}
                      >
                        {type === 'task' && hasChildren ? (
                          <button 
                            onClick={() => toggleCollapse(task.id)}
                            className="w-4 h-4 flex items-center justify-center text-muted-foreground hover:text-foreground shrink-0 rounded hover:bg-muted/50 transition-colors"
                          >
                            {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        ) : (
                          <div className="w-4 shrink-0" />
                        )}
                        <div className="flex flex-col truncate">
                          <span className={`text-[11px] truncate flex items-center ${type === 'task' && hasChildren ? 'font-bold text-foreground' : 'font-semibold text-foreground/80'}`}>
                            <span className="text-muted-foreground/50 mr-2 font-mono text-[10px] w-9 shrink-0">{wbs}</span>
                            {type === 'task' && hasChildren && <Calendar className="w-3.5 h-3.5 mr-1.5 text-primary/60 shrink-0" />}
                            <span className="truncate">
                               {type === 'frente' ? `👷 ${frente?.name}` : task.name}
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Timeline Column (Gantt Bars) */}
            <div 
              style={{ width: Math.max(600, timelineWidth) }} 
              className="relative flex-1 flex flex-col bg-background dark:bg-card shrink-0"
            >
              {/* Timeline Header */}
              <div 
                className="sticky top-0 z-30 h-12 border-b border-border bg-background dark:bg-card flex shrink-0"
                style={{ height: '48px', minHeight: '48px', maxHeight: '48px' }}
              >
                {useMemo(() => ticks.map((tick, i) => (
                  <div 
                    key={i} 
                    style={{ width: tickWidth, height: '48px', minHeight: '48px', maxHeight: '48px' }} 
                    className="border-r border-border/90 h-12 flex flex-col justify-center items-center px-1 text-[10px] font-bold shrink-0 overflow-hidden"
                  >
                    <span className="text-muted-foreground/60 uppercase tracking-tighter">
                      {viewMode === 'mensal' 
                        ? tick.getFullYear() 
                        : viewMode === 'semanal' 
                          ? getWeekNumber(tick)
                          : tick.toLocaleDateString('pt-BR', { weekday: 'short' })}
                    </span>
                    <span className="text-foreground -mt-0.5">
                      {viewMode === 'diario' 
                        ? `${tick.getDate().toString().padStart(2, '0')}/${(tick.getMonth() + 1).toString().padStart(2, '0')}`
                        : viewMode === 'semanal' 
                          ? `${tick.getDate().toString().padStart(2, '0')}/${(tick.getMonth() + 1).toString().padStart(2, '0')}`
                          : tick.toLocaleDateString('pt-BR', { month: 'long' })
                      }
                    </span>
                  </div>
                )), [ticks, tickWidth, viewMode])}
              </div>

              {/* Grid background lines */}
              <div className="absolute inset-x-0 top-12 bottom-0 flex pointer-events-none">
                {useMemo(() => ticks.map((tick, i) => {
                  const isWeekend = tick.getDay() === 0 || tick.getDay() === 6;
                  return (
                    <div 
                      key={i} 
                      style={{ width: tickWidth }} 
                      className={`border-r border-border/90 h-full ${isWeekend && viewMode === 'diario' ? 'bg-muted/30' : ''}`} 
                    />
                  );
                }), [ticks, tickWidth, viewMode])}
              </div>

              {/* Dependency SVG Overlay */}
              <svg 
                className="absolute top-12 left-0 pointer-events-none z-0 overflow-visible pdf-hide-arrows"
                width={Math.max(600, timelineWidth)}
                style={{ height: 'calc(100% - 48px)' }}
              >
                <defs>
                  <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(148, 163, 184, 0.5)" />
                  </marker>
                  <marker id="arrow-critical" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="#B23A1E" />
                  </marker>
                </defs>
                {ganttRows.map((row, idx) => {
                  if (row.type !== 'task') return null;
                  const task = row.task;
                  return task.predecessors.map(predId => {
                    const predTask = allTasks.find(t => t.id === predId);
                    if (!predTask) return null;
                    
                    const predIdxInRows = ganttRows.findIndex(r => r.type === 'task' && r.task.id === predId);
                    if (predIdxInRows === -1) return null; // Predecessor hidden
                    const predBounds = computedBounds.get(predTask.id);
                    const taskBounds = computedBounds.get(task.id);

                    const isPredSummary = hasChildrenMap.get(predTask.id);
                    const predHasNoDates = !predTask.startDate || !predTask.endDate;
                    if (predHasNoDates) return null;
                    
                    const isTaskSummary = hasChildrenMap.get(task.id);
                    const taskHasNoDates = !task.startDate || !task.endDate;
                    if (taskHasNoDates) return null;

                    const todayStr = new Date().toISOString().split('T')[0];
                    
                    const predStartStr = (isPredSummary && predBounds ? predBounds.start : predTask.startDate) || todayStr;
                    const predEndStr = (isPredSummary && predBounds ? predBounds.end : predTask.endDate) || todayStr;
                    const predStartPos = getPosition(predStartStr);
                    const predEndPos = getPosition(predEndStr) + pixelsPerDay;
                    const predWidth = isPredSummary ? Math.max(8, predEndPos - predStartPos) : Math.max(24, predEndPos - predStartPos);
                    
                    const taskStartStr = (isTaskSummary && taskBounds ? taskBounds.start : task.startDate) || todayStr;
                    
                    // 0 offset accounts for the simplified rows layout without OBRA row
                    const obraOffset = 0;
                    const startX = predStartPos + predWidth;
                    const startY = predIdxInRows * 40 + 20 + obraOffset;
                    const endX = getPosition(taskStartStr);
                    const endY = idx * 40 + 20 + obraOffset;
                    
                    // Arrow logic: Always keep the line flowing forward (to the right) cleanly.
                    const visualEndX = Math.max(startX + 18, endX);
                    
                    const path = `M ${startX} ${startY} L ${startX + 10} ${startY} L ${startX + 10} ${endY} L ${visualEndX} ${endY}`;
                    
                    // Check if both tasks are critical to highlight the connection path
                    const isArrowCritical = showCriticalPath && criticalSet.has(predId) && criticalSet.has(task.id);
                    const strokeColor = isArrowCritical ? '#B23A1E' : 'rgba(148, 163, 184, 0.4)';
                    const strokeWidth = isArrowCritical ? '2.5' : '1.5';
                    const marker = isArrowCritical ? 'url(#arrow-critical)' : 'url(#arrow)';
                    const strokeDash = isArrowCritical ? 'none' : '4 2';

                    return (
                      <Fragment key={`${predId}-${task.id}`}>
                        <path 
                          d={path}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={strokeWidth}
                          strokeDasharray={strokeDash}
                          markerEnd={marker}
                        />
                      </Fragment>
                    );
                  });
                })}
              </svg>

              {/* Rows and Bars */}
              <div className="relative pt-0">
                {/* Vertical Today Line — Enhanced with S-Curve tooltip */}
                {todayPos >= 0 && todayPos <= timelineWidth && (() => {
                  const diff = actualToday - plannedToday;
                  const isAhead = diff > 0.1;
                  const isBehind = diff < -0.1;
                  const statusLabel = isAhead ? `Adiantado ${diff.toFixed(1)}%` : isBehind ? `Atrasado ${Math.abs(diff).toFixed(1)}%` : 'No Prazo';
                  const statusColor = isAhead ? 'bg-emerald-500' : isBehind ? 'bg-red-500' : 'bg-blue-500';
                  const statusTextColor = isAhead ? 'text-emerald-400' : isBehind ? 'text-red-400' : 'text-blue-400';
                  const statusEmoji = isAhead ? '🟢' : isBehind ? '🔴' : '✅';

                  return (
                    <div
                      className="absolute top-0 bottom-0 z-30 cursor-pointer"
                      style={{ left: todayPos, width: '30px', marginLeft: '-15px' }}
                      onMouseEnter={() => setTodayHovered(true)}
                      onMouseLeave={() => setTodayHovered(false)}
                    >
                      {/* Header badge — floats inside sticky header area (z-30 > header z-20) */}
                      <div className="absolute -top-10 left-1/2 -translate-x-1/2 flex flex-col items-center z-30 pointer-events-none">
                        <div className="bg-red-500 text-white text-[9px] px-2 py-0.5 rounded font-bold uppercase tracking-widest shadow-md whitespace-nowrap">
                          Hoje
                        </div>
                        <div className="w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-red-500" />
                      </div>

                      {/* Vertical line — starts exactly at the rows area */}
                      <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] bg-red-500/70" />

                      {/* Content visible only on hover */}
                      {todayHovered && (
                        <>
                          {/* Status pill on the line */}
                          <div className="absolute top-7 left-1/2 -translate-x-1/2 flex flex-col items-center">
                            <div className={`text-white text-[8px] px-2 py-0.5 rounded-full font-bold shadow-lg whitespace-nowrap ${statusColor}`}>
                              {statusEmoji} {statusLabel}
                            </div>
                          </div>

                          {/* Planned vs Actual markers on the line */}
                          <div
                            className="absolute left-1/2 flex flex-col gap-0.5"
                            style={{ top: '60px', transform: 'translateX(6px)' }}
                          >
                            {/* Planned marker */}
                            <div className="flex items-center gap-1.5 whitespace-nowrap">
                              <div className="w-2.5 h-0.5 bg-slate-400" />
                              <span className="text-[8px] text-slate-400 font-bold">P {plannedToday.toFixed(1)}%</span>
                            </div>
                            {/* Actual marker */}
                            <div className="flex items-center gap-1.5 whitespace-nowrap">
                              <div className={`w-2.5 h-0.5 ${statusColor}`} />
                              <span className={`text-[8px] font-bold ${statusTextColor}`}>R {actualToday.toFixed(1)}%</span>
                            </div>
                          </div>

                          {/* Hover tooltip */}
                          <div
                            className="absolute top-16 left-6 z-50 bg-popover border border-border/60 rounded-2xl shadow-2xl p-4 w-52 space-y-3 pointer-events-none"
                          >
                            <p className="text-xs font-bold text-foreground uppercase tracking-widest border-b border-border/40 pb-2">Performance hoje</p>
                            <div className="space-y-2">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-muted-foreground flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-slate-400 inline-block" />
                                  Planejado
                                </span>
                                <span className="font-bold text-foreground tabular-nums">{plannedToday.toFixed(1)}%</span>
                              </div>
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-muted-foreground flex items-center gap-1.5">
                                  <span className={`w-2 h-2 rounded-full inline-block ${statusColor}`} />
                                  Realizado
                                </span>
                                <span className={`font-bold tabular-nums ${statusTextColor}`}>{actualToday.toFixed(1)}%</span>
                              </div>
                              <div className="h-px bg-border/40" />
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-muted-foreground">Diferença</span>
                                <span className={`font-black tabular-nums ${statusTextColor}`}>{diff > 0 ? '+' : ''}{diff.toFixed(1)}%</span>
                              </div>
                            </div>
                            <div className={`text-[11px] font-bold text-center py-1.5 rounded-lg ${statusColor} text-white`}>
                              {statusEmoji} {statusLabel}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()}
                {/* Rows and Bars */}

                {useMemo(() => ganttRows.map((row, idx) => {
                  const { task, frente, type } = row;
                  const isSummary = type === 'task' && hasChildrenMap.get(task.id);
                  const bounds = type === 'task' ? computedBounds.get(task.id) : null;
                  
                  const hasNoDates = type === 'task' 
                    ? (!task.startDate || !task.endDate) 
                    : (!frente?.startDate || !frente?.endDate);
                  const todayStr = new Date().toISOString().split('T')[0];
                  
                  const startStr = type === 'task' 
                    ? ((isSummary && bounds ? bounds.start : task.startDate) || todayStr)
                    : (frente?.startDate || todayStr);
                  const endStr = type === 'task'
                    ? ((isSummary && bounds ? bounds.end : task.endDate) || todayStr)
                    : (frente?.endDate || todayStr);
                  
                  const startPos = getPosition(startStr);
                  const endPos = getPosition(endStr) + (hasNoDates ? pixelsPerDay * 3 : pixelsPerDay);
                  
                  // Summary task bar should stretch exactly between bounds. Regular tasks have min width.
                  const width = isSummary ? Math.max(8, endPos - startPos) : Math.max(24, endPos - startPos);
                  
                  const critical = type === 'task' && showCriticalPath && criticalSet.has(task.id);

                  // Color based on status
                  const barColor = type === 'frente' && frente
                    ? frente.status === 'completed'
                      ? 'bg-emerald-500/80 border border-emerald-500/20 text-white shadow-sm'
                      : frente.status === 'in_progress'
                      ? 'bg-sky-500/80 border border-sky-500/20 text-white shadow-sm'
                      : frente.status === 'delayed'
                      ? 'bg-rose-500/80 border border-rose-500/20 text-white shadow-inner'
                      : frente.status === 'paused'
                      ? 'bg-amber-500/80 border border-amber-500/20 text-white shadow-sm'
                      : 'bg-zinc-400/80 border border-zinc-400/20 text-muted-foreground'
                    : critical
                      ? 'bg-status-danger text-white'
                      : task.status === 'completed'
                        ? 'bg-status-ok text-white'
                        : task.status === 'in_progress'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : task.status === 'rescheduled'
                        ? 'bg-amber-500 text-white shadow-sm'
                        : task.status === 'delayed'
                        ? 'bg-status-danger/70 text-white shadow-inner'
                        : 'bg-muted/80 text-muted-foreground';

                  const textColor = type === 'frente'
                    ? 'text-white'
                    : task.status === 'not_started' ? 'text-muted-foreground' : 'text-white';
                  
                  const isClicked = type === 'task' && clickedBars.has(task.id);

                  // Baseline ghost bar (only for non-summary rescheduled tasks)
                  const hasBaseline = type === 'task' && !isSummary &&
                    task.plannedStart && task.plannedEnd &&
                    (task.plannedStart !== task.startDate || task.plannedEnd !== task.endDate);
                  const baselineStartPos = hasBaseline ? getPosition(task.plannedStart!) : 0;
                  const baselineEndPos = hasBaseline ? getPosition(task.plannedEnd!) + pixelsPerDay : 0;
                  const baselineWidth = hasBaseline ? Math.max(8, baselineEndPos - baselineStartPos) : 0;

                  return (
                    <div 
                      key={row.id} 
                      className="h-10 relative group transition-colors hover:bg-muted/10 border-b border-border/90 shrink-0"
                      style={{ height: '40px', minHeight: '40px', maxHeight: '40px' }}
                    >
                      {type === 'frente' && frente ? (
                        // Secondary thinner bar for Service Front
                        <div
                          className={`absolute top-3.5 h-3.5 rounded-md flex items-center px-2 z-10 font-bold text-[8px] cursor-pointer hover:brightness-110 shadow-sm ${barColor}`}
                          style={{ left: startPos, width }}
                          title={`${task.name} - Frente: ${frente.name}: ${frente.percentComplete}%`}
                        >
                          {frente.status === 'in_progress' && frente.percentComplete > 0 && (
                            <div 
                              className="absolute inset-0 bg-white/20 pointer-events-none rounded-md"
                              style={{ width: `${frente.percentComplete}%` }}
                            />
                          )}
                          <span className="relative z-10 truncate">{frente.percentComplete}%</span>
                        </div>
                      ) : isSummary ? (
                        // MS Project Summary Task Style (Black Bracket) with Progress
                        <div
                          className="absolute top-1.5 z-10"
                          style={{ left: startPos, width }}
                          title={`${task.name}: ${Math.round(computedProgress.get(task.id) || 0)}%`}
                        >
                          {/* Background bar (Thick visual) */}
                          <div className={`absolute top-0 left-0 right-0 h-3 rounded-sm overflow-hidden ${critical ? 'bg-status-danger/20' : 'bg-slate-200 dark:bg-slate-700'}`}>
                            {/* Progress fill that "grows" like subtasks */}
                            <div 
                              className={`h-full transition-all duration-1000 ease-out shadow-sm relative ${critical ? 'bg-status-danger' : 'bg-slate-800 dark:bg-slate-200'}`}
                              style={{ width: `${computedProgress.get(task.id) || 0}%` }}
                            >
                              {/* Highlight for beauty */}
                              <div className="absolute inset-0 bg-white/10" />
                            </div>
                          </div>
                          
                          {/* Left Point (Downwards bracket edge) */}
                          <div 
                            className={`absolute top-2 left-0 w-0 h-0 border-l-[10px] border-r-[0px] border-t-[10px] border-transparent ${critical ? 'border-l-status-danger' : 'border-l-slate-800 dark:border-l-slate-200'}`} 
                          />
                          
                          {/* Right Point (Downwards bracket edge) */}
                          <div 
                            className={`absolute top-2 right-0 w-0 h-0 border-l-[0px] border-r-[10px] border-t-[10px] border-transparent ${critical ? 'border-r-status-danger' : 'border-r-slate-800 dark:border-r-slate-200'}`} 
                          />

                          {/* Percentage label — always visible, positioned to the right of the bar */}
                          <div
                            className={`absolute top-0 flex items-center whitespace-nowrap pointer-events-none`}
                            style={{ left: width + 6 }}
                          >
                            <span className={`text-[10px] font-black tabular-nums ${critical ? 'text-status-danger' : 'text-slate-700 dark:text-slate-300'}`}>
                              {Math.round(computedProgress.get(task.id) || 0)}%
                            </span>
                          </div>
                        </div>

                      ) : (
                        <>
                          {/* Baseline ghost bar and displacement connector */}
                          {hasBaseline && (() => {
                            const origStartStr = new Date(task.plannedStart! + 'T12:00:00').toLocaleDateString('pt-BR');
                            const origEndStr = new Date(task.plannedEnd! + 'T12:00:00').toLocaleDateString('pt-BR');
                            const currStartStr = new Date(task.startDate + 'T12:00:00').toLocaleDateString('pt-BR');
                            const currEndStr = new Date(task.endDate + 'T12:00:00').toLocaleDateString('pt-BR');
                            const connectorWidth = Math.abs(startPos - baselineStartPos);

                            return (
                              <>
                                {/* Visual connecting line / shift bridge between Original and Reprogrammed */}
                                {connectorWidth > 2 && (
                                  <div 
                                    className="absolute top-4 h-0.5 border-t-2 border-dashed border-amber-500/80 z-[6] pointer-events-none"
                                    style={{ 
                                      left: Math.min(baselineStartPos, startPos), 
                                      width: connectorWidth 
                                    }}
                                  />
                                )}

                                {/* Baseline Original Bar - High Visibility Dashed Pattern Bar */}
                                <div
                                  className="absolute top-0.5 h-3.5 rounded border-2 border-dashed border-slate-500/80 bg-slate-400/25 dark:border-amber-400/80 dark:bg-amber-950/30 z-[7] pointer-events-none flex items-center px-1 overflow-hidden shadow-sm"
                                  style={{ left: baselineStartPos, width: baselineWidth }}
                                  title={`Original: ${origStartStr} → ${origEndStr} | Reprogramado: ${currStartStr} → ${currEndStr}`}
                                >
                                  <span className="text-[7px] font-black uppercase tracking-tighter text-slate-700 dark:text-amber-300 opacity-90 truncate select-none">
                                    Original
                                  </span>
                                </div>
                              </>
                            );
                          })()}
                          {/* Regular Task Bar or Milestone Diamond */}
                          {task.duration === 0 && !hasNoDates ? (
                            <div
                              className="absolute top-2 w-6 h-6 flex items-center justify-center z-10 cursor-pointer hover:scale-115 transition-transform"
                              style={{ left: startPos + (width / 2) - 12 }}
                              title={`${task.name}: Marco`}
                              onClick={(e) => toggleBarClick(task.id, e)}
                            >
                              <div 
                                className={`w-3.5 h-3.5 rotate-45 border shadow-[0_2px_4px_rgba(0,0,0,0.1)] ${
                                  critical 
                                    ? 'bg-status-danger border-status-danger' 
                                    : task.status === 'completed'
                                      ? 'bg-status-ok border-status-ok'
                                      : 'bg-amber-500 border-amber-600'
                                }`}
                              />
                            </div>
                          ) : (
                            <div
                              className={`absolute top-2.5 h-5 rounded-lg flex items-center px-3 z-10 font-black text-[9px] cursor-pointer hover:brightness-110 ${hasNoDates ? 'bg-muted-foreground/10 border-2 border-dashed border-muted-foreground/30 text-muted-foreground/50' : `${barColor} ${textColor}`}`}
                              style={{ left: startPos, width }}
                              title={hasNoDates ? `${task.name}: Sem data definida` : `${task.name}: ${task.percentComplete}%`}
                              onClick={(e) => toggleBarClick(task.id, e)}
                            >
                              {!hasNoDates && task.status === 'in_progress' && task.percentComplete > 0 && (
                                <div 
                                  className="absolute inset-0 bg-white/20 pointer-events-none rounded-lg"
                                  style={{ width: `${task.percentComplete}%` }}
                                />
                              )}
                              <span className="relative z-10">{hasNoDates ? 'SEM DATA' : `${task.percentComplete}%`}</span>
                            </div>
                          )}
                        </>
                      )}

                      {(type === 'frente' || (!isSummary && (showAllLabels || isClicked))) && (
                        <div 
                          className="absolute top-3 h-4 flex items-center px-2 z-20 whitespace-nowrap font-bold text-[9px] text-slate-800 dark:text-slate-200 pointer-events-none"
                          style={{ left: startPos + width + 4 }}
                        >
                          {type === 'frente' && frente
                            ? `👷 ${frente.name} (${frente.responsible})`
                            : `${task.name} ${task.responsible ? `• ${task.responsible}` : ''}`}
                        </div>
                      )}
                    </div>
                  );
                }), [ganttRows, hasChildrenMap, computedBounds, showCriticalPath, criticalSet, clickedBars, showAllLabels, pixelsPerDay, zoomLevel, timelineStartDate])}
              </div>
            </div>
          </div>
        </div>
        </div>

      {/* ── Minimap Navigation Bar ── */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-[9px] font-black text-muted-foreground/50 uppercase tracking-widest">Navegação do Cronograma</span>
          <span className="text-[9px] font-semibold text-muted-foreground/50 tabular-nums">
            {new Date(minDate).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' })} → {new Date(maxDate).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' })}
          </span>
        </div>

        {/* Minimap track */}
        <div
          ref={minimapRef}
          className="relative h-7 rounded-lg bg-muted/30 border border-border/40 overflow-hidden cursor-pointer select-none"
          onClick={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            const fraction = (e.clientX - rect.left) / rect.width;
            if (timelineRef.current) {
              const maxScroll = timelineRef.current.scrollWidth - timelineRef.current.clientWidth;
              timelineRef.current.scrollLeft = fraction * maxScroll;
              setScrollFraction(fraction);
            }
          }}
        >
          {/* Task mini-bars */}
          {allTasks.filter(t => !hasChildrenMap.get(t.id) && t.startDate && t.endDate).map(t => {
            const s = safeParseDate(t.startDate);
            const e = safeParseDate(t.endDate);
            const span = maxDate - minDate;
            const left = ((s - minDate) / span) * 100;
            const width = Math.max(0.3, ((e - s) / span) * 100);
            const color =
              t.status === 'completed' ? 'bg-status-ok' :
              t.status === 'in_progress' ? 'bg-blue-500' :
              t.status === 'rescheduled' ? 'bg-amber-400' :
              t.status === 'delayed' ? 'bg-status-danger' :
              'bg-slate-400/60';
            return (
              <div
                key={t.id}
                className={`absolute top-2.5 h-2 rounded-full opacity-60 ${color}`}
                style={{ left: `${left}%`, width: `${width}%`, minWidth: 2 }}
              />
            );
          })}

          {/* Today mark */}
          {(() => {
            const todayTs = new Date().setHours(12,0,0,0);
            if (todayTs < minDate || todayTs > maxDate) return null;
            const frac = (todayTs - minDate) / (maxDate - minDate);
            return <div className="absolute top-0 bottom-0 w-[2px] bg-red-500/70" style={{ left: `${frac * 100}%` }} />;
          })()}

          {/* Viewport handle */}
          {timelineRef.current && (() => {
            const el = timelineRef.current;
            const ratio = el.clientWidth / Math.max(1, el.scrollWidth);
            const handleW = Math.max(4, ratio * 100);
            const handleLeft = scrollFraction * (100 - handleW);
            return (
              <div
                className="absolute top-0 bottom-0 rounded-lg border-2 border-primary/60 bg-primary/10 cursor-grab active:cursor-grabbing"
                style={{ left: `${handleLeft}%`, width: `${handleW}%` }}
                onMouseDown={e => {
                  e.stopPropagation();
                  const startX = e.clientX;
                  const startFrac = scrollFraction;
                  const mmRect = minimapRef.current!.getBoundingClientRect();
                  const onMove = (mv: MouseEvent) => {
                    const delta = (mv.clientX - startX) / mmRect.width;
                    const newFrac = Math.max(0, Math.min(1, startFrac + delta / (1 - handleW / 100)));
                    setScrollFraction(newFrac);
                    if (timelineRef.current) {
                      const maxScroll = timelineRef.current.scrollWidth - timelineRef.current.clientWidth;
                      timelineRef.current.scrollLeft = newFrac * maxScroll;
                    }
                  };
                  const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
                  window.addEventListener('mousemove', onMove);
                  window.addEventListener('mouseup', onUp);
                }}
              />
            );
          })()}
        </div>
      </div>

      <div className="flex items-center gap-8 text-[11px] text-muted-foreground font-black px-6 bg-muted/20 py-4 rounded-2xl border border-border/30 shadow-inner">
        <div className="flex items-center gap-3">
          {/* Mock Summary Task Icon */}
          <div className="relative w-6 h-3 shadow-sm">
             <div className="absolute top-0 left-0 right-0 h-1 bg-foreground rounded-full" />
             <div className="absolute top-1 left-0 w-0 h-0 border-l-[5px] border-r-[0px] border-t-[5px] border-transparent border-l-foreground" />
             <div className="absolute top-1 right-0 w-0 h-0 border-l-[0px] border-r-[5px] border-t-[5px] border-transparent border-r-foreground" />
          </div>
          <span className="uppercase tracking-widest text-[9px]">Etapa</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-5 h-4 rounded-md bg-blue-600 shadow-sm" />
          <span className="uppercase tracking-widest text-[9px]">Em andamento</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-5 h-4 rounded-md bg-status-ok shadow-sm" />
          <span className="uppercase tracking-widest text-[9px]">Concluído</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-5 h-4 rounded-md bg-muted border border-border/50 shadow-sm" />
          <span className="uppercase tracking-widest text-[9px]">Não iniciado</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-5 h-4 rounded-md bg-status-danger/70 shadow-sm" />
          <span className="uppercase tracking-widest text-[9px]">Atrasado Plano</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-5 h-4 rounded-md bg-amber-500 shadow-sm" />
          <span className="text-amber-600 uppercase tracking-widest text-[9px]">Reprogramada</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-5 h-4 rounded-md border border-dashed border-muted-foreground/30 bg-muted/25" />
          <span className="uppercase tracking-widest text-[9px]">Baseline Original</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-5 h-4 rounded-md bg-status-danger animate-pulse shadow-md" />
          <span className="text-status-danger uppercase tracking-widest text-[9px]">Caminho Crítico</span>
        </div>
      </div>
    </div>
  );
}
