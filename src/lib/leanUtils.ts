import {
  setISOWeekYear,
  setISOWeek,
  startOfISOWeek,
  endOfISOWeek,
  getISOWeekYear,
  getISOWeek,
  addWeeks
} from 'date-fns';
import { WeeklyPlan } from '@/types/project';

/**
 * Retorna o intervalo de datas (início e fim) e rótulo formatado para uma string de semana ISO (ex: "2026-S48" ou "2026-W48").
 */
export function getWeekRange(weekStr: string): { start: Date; end: Date; label: string } {
  const match = weekStr.match(/(\d{4})-[SW](\d{2})/i);
  if (!match) return { start: new Date(), end: new Date(), label: weekStr };

  const year = parseInt(match[1]);
  const weekNum = parseInt(match[2]);

  let date = new Date(year, 0, 4); // 4 de Jan sempre cai na semana 1
  date = setISOWeekYear(date, year);
  date = setISOWeek(date, weekNum);

  const start = startOfISOWeek(date);
  start.setHours(0, 0, 0, 0);

  const end = endOfISOWeek(date);
  end.setHours(23, 59, 59, 999);

  const fmt = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  return { start, end, label: `${fmt(start)} — ${fmt(end)}` };
}

/**
 * Retorna a semana ISO atual no formato YYYY-Sww (ex: "2026-S48").
 */
export function getCurrentWeek(): string {
  const d = new Date();
  const year = getISOWeekYear(d);
  const weekNo = getISOWeek(d);
  return `${year}-S${weekNo.toString().padStart(2, '0')}`;
}

/**
 * Retorna a semana ISO correspondente a uma data YYYY-MM-DD.
 */
export function getWeekForDate(dateStr: string): string {
  if (!dateStr) return getCurrentWeek();
  const [y, m, d] = dateStr.split('-').map(Number);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return getCurrentWeek();
  const date = new Date(y, m - 1, d, 12, 0, 0);
  const year = getISOWeekYear(date);
  const weekNo = getISOWeek(date);
  return `${year}-S${weekNo.toString().padStart(2, '0')}`;
}

/**
 * Aplica um deslocamento em semanas à string da semana ISO.
 */
export function offsetWeek(weekStr: string, offset: number): string {
  const match = weekStr.match(/(\d{4})-[SW](\d{2})/i);
  if (!match) return weekStr;

  const year = parseInt(match[1]);
  const weekNum = parseInt(match[2]);

  let date = new Date(year, 0, 4);
  date = setISOWeekYear(date, year);
  date = setISOWeek(date, weekNum);

  date = addWeeks(date, offset);

  const newYear = getISOWeekYear(date);
  const newWeek = getISOWeek(date);
  return `${newYear}-S${newWeek.toString().padStart(2, '0')}`;
}

/**
 * Verifica se uma tarefa sobrepõe uma determinada semana ISO.
 */
export function isTaskOverlappingWeek(
  task: { startDate?: string; endDate?: string },
  weekStr: string
): boolean {
  if (!task.startDate || !task.endDate) return false;

  const range = getWeekRange(weekStr);
  const [sy, sm, sd] = task.startDate.split('-').map(Number);
  const [ey, em, ed] = task.endDate.split('-').map(Number);
  if (isNaN(sy) || isNaN(sm) || isNaN(sd) || isNaN(ey) || isNaN(em) || isNaN(ed)) return false;

  const startObj = new Date(sy, sm - 1, sd, 0, 0, 0);
  const endObj = new Date(ey, em - 1, ed, 23, 59, 59);

  const s = startObj.getTime();
  const e = endObj.getTime();
  const ws = range.start.getTime();
  const we = range.end.getTime();

  return s <= we && e >= ws;
}

/**
 * Verifica se um plano semanal possui apontamento real, justificativa ou histórico que deva ser preservado (Opção 1).
 * Planos sem progresso, sem motivo e sem subtarefas concluídas são considerados 'apenas planejados'
 * e podem ser movidos ou removidos automaticamente quando a data do planejamento é alterada.
 */
export function hasPlanActualProgressOrReason(plan: WeeklyPlan): boolean {
  // Progresso executado real acima de zero
  if ((plan.currentProgress ?? 0) > 0) return true;
  // Status concluído
  if (plan.status === 'completed') return true;
  // Motivo de não cumprimento / atraso preenchido
  if (plan.reason && plan.reason.trim() !== '') return true;
  // Observações preenchidas
  if (plan.observations && plan.observations.trim() !== '') return true;
  // Subtarefas com alguma marcação concluída
  if (plan.subtasks) {
    try {
      const parsed = JSON.parse(plan.subtasks);
      if (Array.isArray(parsed) && parsed.some((s: any) => s.completed)) {
        return true;
      }
    } catch {
      // ignore JSON parse error
    }
  }
  return false;
}
