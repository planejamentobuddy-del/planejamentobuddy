export interface Project {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  description: string;
  createdAt: string;
  adminCostTotal?: number;
  adminCostReceived?: number; // computed from payment_receipts sum
  status?: 'active' | 'archived';
}

export interface ProjectResource {
  id: string;
  projectId: string;
  name: string;
  role?: string;
  monthlyCost?: number;
  contact?: string;
  status: 'active' | 'inactive';
  createdAt: string;
}

export interface PaymentReceipt {
  id: string;
  projectId: string;
  amount: number;
  description: string;
  receivedAt: string; // date string YYYY-MM-DD
  createdAt: string;
  createdBy: string | null;
}


export interface ChecklistItem {
  id: string;
  title: string;
  completed: boolean;
}

export interface StatusComment {
  author: string;
  text: string;
  date: string; // ISO timestamp
}

export interface ServiceFront {
  id: string;
  name: string;
  responsible: string;
  mestreObras?: string;
  encarregado?: string;
  team?: string;
  workersCount: number;
  startDate: string;
  endDate: string;
  duration: number;
  percentComplete: number;
  status: 'not_started' | 'in_progress' | 'completed' | 'delayed' | 'paused';
  observations?: string;
  predecessorId?: string; // ID of another frente inside the same task this frente depends on
}

export interface CrossProjectPredecessor {
  taskId: string;      // UUID of the predecessor task (in another project)
  projectId: string;   // UUID of the predecessor's project
  lagDays?: number;    // Optional lag in business days (default 0)
  type?: 'start' | 'end'; // Whether dependency is based on predecessor's start or end date
}

export interface Task {
  id: string;
  projectId: string;
  parentId?: string; // if set, this is a subtask of that parent
  name: string;
  startDate: string;
  endDate: string;
  duration: number; // days
  percentComplete: number;
  responsible: string;
  predecessors: string[]; // task IDs (same project only)
  crossProjectPredecessors?: CrossProjectPredecessor[]; // cross-project dependencies
  hasRestriction: boolean;
  restrictionType: string;
  status: TaskStatus;
  observations?: string;
  lastStatus?: string;
  lastStatusDate?: string;
  statusComments?: StatusComment[];
  checklists?: ChecklistItem[];
  orderIndex?: number;
  frentes?: ServiceFront[];
  frentesMode?: 'manual' | 'auto';
  location?: string;
  discipline?: string;
  // Baseline (never modified after first set)
  plannedStart?: string;       // YYYY-MM-DD
  plannedEnd?: string;         // YYYY-MM-DD
  // Current scheduled dates (source of truth for display)
  currentStart?: string;       // YYYY-MM-DD
  currentEnd?: string;         // YYYY-MM-DD
  rescheduleCount?: number;
  reschedules?: TaskReschedule[];
  cost?: number;
}

export type TaskStatus = 'not_started' | 'in_progress' | 'completed' | 'delayed' | 'rescheduled';

export interface TaskReschedule {
  id: string;
  taskId: string;
  projectId: string;
  rescheduledAt: string;       // ISO timestamp
  rescheduledByName: string;
  reasonCategory: string;      // one of DELAY_REASONS
  reasonDetail?: string;
  previousStart: string;       // YYYY-MM-DD
  previousEnd: string;         // YYYY-MM-DD
  newStart: string;            // YYYY-MM-DD
  newEnd: string;              // YYYY-MM-DD
  isCascade: boolean;
}

export interface WeeklyPlan {
  id: string;
  projectId: string;
  taskId?: string;
  taskName: string;
  responsible: string;
  week: string; // ISO week string e.g. "2024-W03"
  weekLabel: string;
  status: 'planned' | 'in_progress' | 'completed' | 'not_completed';
  reason: string;
  observations: string;
  lastStatus?: string;
  lastStatusDate?: string;
  statusComments?: StatusComment[];
  scheduledDays?: string; // JSON serializado de números dos dias da semana (ex: [0, 1, 2...])
  subtasks?: string; // JSON serializado de subtarefas da semana
  expectedProgress?: number; // esperado da semana, ex: 100%
  currentProgress?: number; // executado real da semana, ex: 33%
}

export interface WeeklyHistory {
  id: string;
  projectId: string;
  week: string;
  weekLabel: string;
  planned: number;
  completed: number;
  ppc: number;
  closedAt: string;
}

export interface DailyLog {
  id: string;
  projectId: string;
  date: string;
  content: string;
  createdAt: string;
  createdBy: string | null;
}

export const DELAY_REASONS = [
  'Falta de material',
  'Mão de obra',
  'Clima',
  'Planejamento',
  'Dependência',
  'Outros',
] as const;

export type DelayReason = typeof DELAY_REASONS[number];

export const CONSTRAINT_CATEGORIES = [
  { id: 'labor', label: 'Mão de obra', color: 'text-blue-500 bg-blue-500/10' },
  { id: 'material', label: 'Materiais', color: 'text-orange-500 bg-orange-500/10' },
  { id: 'equipment', label: 'Equipamentos', color: 'text-purple-500 bg-purple-500/10' },
  { id: 'design', label: 'Projeto/Definição', color: 'text-cyan-500 bg-cyan-500/10' },
  { id: 'permit', label: 'Legal/Documentação', color: 'text-red-500 bg-red-500/10' },
  { id: 'other', label: 'Outros', color: 'text-slate-500 bg-slate-500/10' },
] as const;

export type ConstraintCategory = typeof CONSTRAINT_CATEGORIES[number]['id'];

export interface Constraint {
  id: string;
  projectId: string;
  taskId?: string; // Vinculado a uma tarefa específica
  description: string;
  category: ConstraintCategory;
  status: 'open' | 'closed';
  responsible: string;
  dueDate: string;
  closedAt?: string;
  createdAt: string;
  lastStatus?: string;
  lastStatusDate?: string;
  statusComments?: StatusComment[];
  supplyPackageId?: string; // Vinculado a um pacote de suprimento
}

export function getProjectProgress(tasks: Task[]): number {
  if (tasks.length === 0) return 0;
  
  // Calculate leaf tasks (tasks that are not referenced as parentId by any other task)
  const parentIds = new Set(tasks.filter(t => t.parentId).map(t => t.parentId!));
  const leaves = tasks.filter(t => !parentIds.has(t.id));
  
  if (leaves.length === 0) return 0;

  // Use duration-weighted average for consistency with S-Curve, considering only leaf tasks
  const totalDuration = leaves.reduce((sum, t) => sum + Math.max(1, t.duration), 0);
  const weightedSum = leaves.reduce((sum, t) => sum + (t.percentComplete * Math.max(1, t.duration)), 0);
  
  return totalDuration > 0 ? Number((weightedSum / totalDuration).toFixed(1)) : 0;
}

export function getProjectStatus(tasks: Task[]): 'ok' | 'warning' | 'danger' {
  if (tasks.length === 0) return 'ok';

  // Considera apenas tarefas folha (subetapas), ignorando etapas pai agrupadoras
  const parentIds = new Set(tasks.filter(t => t.parentId).map(t => t.parentId!));
  const leaves = tasks.filter(t => !parentIds.has(t.id));
  if (leaves.length === 0) return 'ok';

  const now = new Date().toISOString().split('T')[0];

  // Uma tarefa só conta como atrasada se não estiver 100% concluída e sua data de término já tiver passado
  const delayed = leaves.filter(
    t => t.percentComplete < 100 && (
      (t.endDate && t.endDate < now) ||
      (t.status === 'delayed' && (!t.endDate || t.endDate < now))
    )
  ).length;

  const ratio = delayed / leaves.length;
  if (ratio > 0.3) return 'danger';
  if (delayed > 0) return 'warning';
  return 'ok';
}

export function getProjectPlannedEnd(tasks: Task[]): string {
  if (tasks.length === 0) return '';
  const parentIds = new Set(tasks.filter(t => t.parentId).map(t => t.parentId!));
  const leaves = tasks.filter(t => !parentIds.has(t.id));
  const ends = leaves.map(t => t.endDate).filter(Boolean).sort();
  return ends.length > 0 ? ends[ends.length - 1] : '';
}

/**
 * Parses a date string safely, handling both YYYY-MM-DD and DD/MM/YYYY
 */
export function safeParseDate(dateStr: string | null | undefined): number {
  if (!dateStr) return 0;
  
  // If it's pure ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0).getTime();
  }
  
  // If it's BR format DD/MM/YYYY
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) {
    const [d, m, y] = dateStr.split('/').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0).getTime();
  }

  // Fallback for full ISO strings or other formats
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return 0;
  
  // Force noon to avoid timezone shift issues in calculations
  d.setHours(12, 0, 0, 0);
  return d.getTime();
}

export function getEstimatedEndDate(project: Project, tasks: Task[], providedSpi?: number): string {
  const actualPlannedEnd = getProjectPlannedEnd(tasks) || project.endDate;
  if (tasks.length === 0) return actualPlannedEnd;
  const progress = getProjectProgress(tasks);
  if (progress >= 100) return new Date().toISOString().split('T')[0];
  // Quando o progresso é muito inicial (<= 5%), a projeção por ritmo (SPI) gera distorções irreais de décadas.
  // Nesses casos iniciais, a previsão real é a própria data do cronograma planejado.
  if (progress <= 5) return actualPlannedEnd;

  const start = safeParseDate(project.startDate);
  const plannedEnd = safeParseDate(actualPlannedEnd);
  const plannedDuration = plannedEnd - start;

  if (plannedDuration <= 0) return actualPlannedEnd;

  // Use provided SPI or calculate a simple one if not available
  let spi = providedSpi;
  if (spi === undefined || spi === null) {
    const elapsed = Date.now() - start;
    const effectiveProgress = Math.max(0.1, progress); 
    const linearTotalDuration = Math.max(0, elapsed) / (effectiveProgress / 100);
    const linearSpi = plannedDuration / linearTotalDuration;
    spi = linearSpi;
  }

  // SPI-based estimation: Estimated Duration = Planned Duration / SPI
  // Limita o fator de ajuste entre 0.4 e 2.5 para evitar extrapolações bizarras de décadas
  const safeSpi = Math.max(0.4, Math.min(2.5, spi || 1));
  const estimatedDuration = plannedDuration / safeSpi;
  
  const estimatedEnd = new Date(start + estimatedDuration);
  const y = estimatedEnd.getFullYear();
  const m = String(estimatedEnd.getMonth() + 1).padStart(2, '0');
  const d = String(estimatedEnd.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export {
  getWeekRange,
  getCurrentWeek,
  getWeekForDate,
  offsetWeek,
  isTaskOverlappingWeek,
  hasPlanActualProgressOrReason
} from '@/lib/leanUtils';

/**
 * CPM Forward / Backward Pass — returns the set of task IDs on the critical path.
 * A task is critical when its Total Float (LS − ES) equals zero.
 */
export function getCriticalTaskIds(allTasks: Task[]): Set<string> {
  if (allTasks.length === 0) return new Set();

  // 1. Setup Network (Consider only leaf tasks for CPM math)
  const parentIds = new Set(allTasks.filter(t => t.parentId).map(t => t.parentId!));
  const leaves = allTasks.filter(t => !parentIds.has(t.id));
  
  console.log("[CPM Debug] Iniciando CPM com", allTasks.length, "tarefas | Folhas (leaves):", leaves.length);

  if (leaves.length === 0) {
    console.warn("[CPM Debug] Sem tarefas folha.");
    return new Set();
  }

  const toDay = (s: string) => Math.round(safeParseDate(s) / 86400000);
  
  const idToIdx = new Map<string, number>();
  leaves.forEach((t, i) => idToIdx.set(t.id, i));

  // Map ancestors to their leaf task indices for dependency expansion
  const ancestorToLeaves = new Map<string, number[]>();
  parentIds.forEach(pId => ancestorToLeaves.set(pId, []));
  leaves.forEach((task, leafIdx) => {
    let pId = task.parentId;
    while (pId) {
      ancestorToLeaves.get(pId)?.push(leafIdx);
      const parent = allTasks.find(x => x.id === pId);
      pId = parent?.parentId;
    }
  });

  const n = leaves.length;
  const predIndices: number[][] = leaves.map(t => {
    const indices = new Set<number>();
    (t.predecessors || []).forEach(pid => {
      if (idToIdx.has(pid)) indices.add(idToIdx.get(pid)!);
      else if (ancestorToLeaves.has(pid)) {
        ancestorToLeaves.get(pid)?.forEach(idx => indices.add(idx));
      }
    });
    return Array.from(indices);
  });

  const succIndices: number[][] = Array.from({ length: n }, () => []);
  predIndices.forEach((preds, i) => {
    preds.forEach(pi => succIndices[pi].push(i));
  });

  // 2. Topological Sort (Kahn's)
  const inDegree = predIndices.map(p => p.length);
  const queue: number[] = [];
  inDegree.forEach((deg, i) => { if (deg === 0) queue.push(i); });
  const sorted: number[] = [];
  const brokenCycles: string[] = [];

  while (sorted.length < n) {
    if (queue.length === 0) {
      // Ciclo detectado! Para quebrar o ciclo, procuramos a tarefa travada com o menor inDegree > 0
      let bestIdx = -1;
      let minDeg = Infinity;
      for (let i = 0; i < n; i++) {
        if (inDegree[i] > 0 && inDegree[i] < minDeg) {
          minDeg = inDegree[i];
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break; // Segurança contra loop infinito
      
      // Quebramos o ciclo zerando o inDegree da tarefa escolhida e colocando-a na fila!
      brokenCycles.push(leaves[bestIdx].name);
      inDegree[bestIdx] = 0;
      queue.push(bestIdx);
      continue;
    }
    
    const u = queue.shift()!;
    sorted.push(u);
    succIndices[u].forEach(v => {
      if (inDegree[v] > 0) {
        inDegree[v]--;
        if (inDegree[v] === 0) queue.push(v);
      }
    });
  }

  if (brokenCycles.length > 0) {
    console.warn("⚠️ [CPM Debug] Ciclo(s) detectado(s) e quebrado(s) automaticamente para permitir o cálculo nas seguintes tarefas:", brokenCycles);
  }

  // 3. Forward Pass (ES, EF)
  const es = new Array(n).fill(0);
  const ef = new Array(n).fill(0);
  const dur = leaves.map(t => Math.max(1, toDay(t.endDate) - toDay(t.startDate)));
  
  // Use project start as global offset 0
  const projectStart = Math.min(...leaves.map(t => toDay(t.startDate)));

  sorted.forEach(i => {
    const manualStart = toDay(leaves[i].startDate) - projectStart;
    if (predIndices[i].length > 0) {
      // ES is the maximum EF of all predecessors
      es[i] = Math.max(...predIndices[i].map(pi => ef[pi]));
      // But it cannot be earlier than the manual scheduled start if there is a gap
      // To keep it "connected", CPM usually assumes ES = max(pred.EF)
      // However, to match the visuals, we use the scheduled start
      es[i] = Math.max(es[i], manualStart);
    } else {
      es[i] = manualStart;
    }
    ef[i] = es[i] + dur[i];
  });

  // 4. Backward Pass (LS, LF)
  const projectFinish = Math.max(0, ...ef);
  const lf = new Array(n).fill(projectFinish);
  const ls = new Array(n).fill(0);

  [...sorted].reverse().forEach(i => {
    if (succIndices[i].length > 0) {
      // LF is the minimum LS of all successors
      lf[i] = Math.min(...succIndices[i].map(si => ls[si]));
    } else {
      // For tasks with no successors, LF is the project finish
      lf[i] = projectFinish;
    }
    ls[i] = lf[i] - dur[i];
  });

  // 5. Results & Logic Propagation
  const critical = new Set<string>();
  const allTasksMap = new Map<string, Task>();
  allTasks.forEach(t => allTasksMap.set(t.id, t));

  for (let i = 0; i < n; i++) {
    const float = ls[i] - es[i];
    // Tolerance of 0.1 days for rounding
    if (float <= 0.1) {
      critical.add(leaves[i].id);
      
      // Propagate critical status to parent hierarchy
      let currP = leaves[i].parentId;
      while (currP) {
        if (critical.has(currP)) break;
        critical.add(currP);
        currP = allTasksMap.get(currP)?.parentId;
      }
    }
  }

  console.log("[CPM Debug] CPM rodou com sucesso! Encontradas", critical.size, "tarefas críticas.");
  return critical;
}

/** @deprecated Use getCriticalTaskIds instead */
export function isCriticalPath(task: Task, allTasks: Task[]): boolean {
  return getCriticalTaskIds(allTasks).has(task.id);
}

export function generateId(): string {
  return Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
}

export interface CurvePoint {
  label: string;
  planejado: number;
  realizado: number;
  timestamp: number;
}

/**
 * Calculates S-Curve points (Planned vs Actual) for a set of tasks.
 * Uses duration-weighted linear interpolation.
 */
export function calculateSCurve(tasks: Task[], project: Project): CurvePoint[] {
  // Filter tasks that are "subetapas" (have parentId) or are leaf tasks
  const parentIds = new Set(tasks.filter(t => t.parentId).map(t => t.parentId!));
  const subtasks = tasks.filter(t => !parentIds.has(t.id) && t.startDate && t.endDate);
  
  if (subtasks.length === 0) return [];

  // Calculate total project range based on tasks
  const taskDates = subtasks.flatMap(t => [
    new Date(t.startDate + 'T12:00:00').getTime(), 
    new Date(t.endDate + 'T12:00:00').getTime()
  ]).sort((a, b) => a - b);
  
  const start = taskDates[0];
  const end = taskDates[taskDates.length - 1];
  
  if (!start || !end || isNaN(start) || isNaN(end)) return [];

  const totalWeight = subtasks.reduce((sum, t) => sum + Math.max(1, t.duration), 0);
  const now = new Date();
  now.setHours(12, 0, 0, 0);
  const nowTs = now.getTime();

  const points: CurvePoint[] = [];
  
  // Collect all timestamps we want to calculate
  const timePoints: number[] = [];
  const durationMs = end - start;
  const stepDays = Math.max(1, Math.ceil((durationMs / 86400000) / 40));
  const stepMs = stepDays * 86400000;

  for (let c = start; c <= end; c += stepMs) {
    timePoints.push(c);
  }
  timePoints.push(end);
  if (nowTs >= start && nowTs <= end) {
    timePoints.push(nowTs);
  }

  // Deduplicate and sort
  const uniqueTimePoints = Array.from(new Set(timePoints)).sort((a, b) => a - b);
  
  uniqueTimePoints.forEach(currentSafe => {
    let totalPlannedWeight = 0;
    let totalActualWeight = 0;

    subtasks.forEach(t => {
      const tStart = new Date(t.startDate + 'T12:00:00').getTime();
      const tEnd = new Date(t.endDate + 'T12:00:00').getTime();
      const tWeight = Math.max(1, t.duration);
      const tDuration = Math.max(1, tEnd - tStart);

      // --- Planned Progress ---
      let pTask = 0;
      if (currentSafe >= tEnd) pTask = 1;
      else if (currentSafe > tStart) pTask = (currentSafe - tStart) / tDuration;
      totalPlannedWeight += pTask * tWeight;

      // --- Actual Progress ---
      let aTask = 0;
      const progressFactor = t.percentComplete / 100;
      
      if (currentSafe >= nowTs) {
        aTask = progressFactor;
      } else if (currentSafe <= tStart) {
        aTask = 0;
      } else {
        const timeSinceStart = currentSafe - tStart;
        const timeUntilToday = Math.max(86400000, nowTs - tStart); 
        aTask = progressFactor * (timeSinceStart / timeUntilToday);
      }
      totalActualWeight += aTask * tWeight;
    });

    points.push({
      label: new Date(currentSafe).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }),
      planejado: Math.round((totalPlannedWeight / totalWeight) * 1000) / 10,
      realizado: Math.round((totalActualWeight / totalWeight) * 1000) / 10,
      timestamp: currentSafe,
    });
  });

  return points;
}

// ============================================================
// SUPPLY CHAIN / SUPRIMENTOS
// ============================================================

export type SupplyStatus =
  | 'pending_quantitative'
  | 'pending_order'
  | 'ordered'
  | 'in_production'
  | 'delivered'
  | 'cancelled';

export const SUPPLY_STATUS_LABELS: Record<SupplyStatus, string> = {
  pending_quantitative: 'Aguard. Quantitativo',
  pending_order: 'Aguard. Pedido',
  ordered: 'Pedido Realizado',
  in_production: 'Em Produção/Lead',
  delivered: 'Entregue na Obra',
  cancelled: 'Cancelado',
};

export const SUPPLY_STATUS_COLORS: Record<SupplyStatus, string> = {
  pending_quantitative: 'bg-slate-500/15 text-slate-600 dark:text-slate-400',
  pending_order: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  ordered: 'bg-blue-500/15 text-blue-700 dark:text-blue-400',
  in_production: 'bg-purple-500/15 text-purple-700 dark:text-purple-400',
  delivered: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  cancelled: 'bg-red-500/15 text-red-600 dark:text-red-400',
};

export interface SupplyPackage {
  id: string;
  projectId: string;
  taskId?: string;             // optional link to a task
  name: string;                // 'Esquadrias MADO'
  supplier?: string;           // 'MADO Esquadrias' (kept for legacy)
  estimatedValue?: number;     // R$ 3.000.000 (kept for legacy)
  isCritical: boolean;
  leadTimeDays: number;        // 120 = 4 months lead time
  quantitative?: string;       // e.g. '280 UND - SACO CIMENTO CPII'
  arriveBy?: string;           // YYYY-MM-DD when material must be on site
  daysBeforeOrder?: number;    // how many days before arriveBy to place order
  responsible?: string;        // user name/id responsible for placing the order
  quantitativeDoneDate?: string;   // YYYY-MM-DD when QTO was finalized
  orderDeadline?: string;          // YYYY-MM-DD last date to place order
  orderDate?: string;              // YYYY-MM-DD actual order placement
  expectedDeliveryDate?: string;   // YYYY-MM-DD expected arrival on site
  actualDeliveryDate?: string;     // YYYY-MM-DD actual arrival on site
  status: SupplyStatus;
  notes?: string;
  createdAt: string;
  pdfUrl?: string;             // Link to PDF or calculation memory
  sentToPurchasing?: boolean;  // Whether automation was manually triggered to send to purchasing/inventory
}

// ============================================================
// WORKFORCE / EFETIVO
// ============================================================

export interface WorkforceEntry {
  id: string;
  projectId: string;
  taskId?: string;             // Linked task
  month: string;               // 'YYYY-MM'
  phase: string;               // 'Fundações & Subsolo'
  activity?: string;           // specific activity
  ownWorkers: number;          // direct employees
  thirdPartyWorkers: number;   // subcontracted
  notes?: string;
  createdAt: string;
}

/** Computed monthly workforce summary across phases */
export interface WorkforceMonthlySummary {
  month: string;               // 'YYYY-MM'
  label: string;               // 'Jun/2024'
  totalOwn: number;
  totalThirdParty: number;
  total: number;
  phases: WorkforceEntry[];
}

/** Helper: compute monthly summaries from entries */
export function computeWorkforceSummary(entries: WorkforceEntry[]): WorkforceMonthlySummary[] {
  const byMonth = new Map<string, WorkforceEntry[]>();
  entries.forEach(e => {
    const list = byMonth.get(e.month) || [];
    list.push(e);
    byMonth.set(e.month, list);
  });

  return Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, phases]) => {
      const [y, m] = month.split('-');
      const label = new Date(parseInt(y), parseInt(m) - 1, 1)
        .toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });
      const totalOwn = phases.reduce((s, e) => s + e.ownWorkers, 0);
      const totalThirdParty = phases.reduce((s, e) => s + e.thirdPartyWorkers, 0);
      return {
        month,
        label: label.charAt(0).toUpperCase() + label.slice(1),
        totalOwn,
        totalThirdParty,
        total: totalOwn + totalThirdParty,
        phases,
      };
    });
}
