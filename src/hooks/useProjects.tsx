import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { createClient } from '@supabase/supabase-js';
import { Project, Task, WeeklyPlan, WeeklyHistory, Constraint, ChecklistItem, getCurrentWeek, DailyLog, PaymentReceipt, ProjectResource, SupplyPackage, WorkforceEntry, getWeekForDate, isTaskOverlappingWeek, hasPlanActualProgressOrReason } from '@/types/project';
import { useAuth } from './useAuth';
import { toast } from 'sonner';

// Inicialização dinâmica do Supabase do app de Estoque (100% de graça!)
const ESTOQUE_URL = import.meta.env.VITE_SUPABASE_ESTOQUE_URL || '';
const ESTOQUE_KEY = import.meta.env.VITE_SUPABASE_ESTOQUE_ANON_KEY || '';
const supabaseEstoque = (ESTOQUE_URL && ESTOQUE_KEY) ? createClient(ESTOQUE_URL, ESTOQUE_KEY) : null;

import { ProjectsContext, ProjectsContextType, useProjects } from './ProjectsContext';
export { useProjects };

export function ProjectsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [plans, setPlans] = useState<WeeklyPlan[]>([]);
  const [history, setHistory] = useState<WeeklyHistory[]>([]);
  const [constraints, setConstraints] = useState<Constraint[]>([]);
  const [dailyLogs, setDailyLogs] = useState<DailyLog[]>([]);
  const [paymentReceipts, setPaymentReceipts] = useState<PaymentReceipt[]>([]);
  const [resources, setResources] = useState<ProjectResource[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [supplyPackages, setSupplyPackages] = useState<SupplyPackage[]>([]);
  const [workforceEntries, setWorkforceEntries] = useState<WorkforceEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const isFetching = React.useRef(false);

  const fetchData = useCallback(async () => {
    if (!user || isFetching.current) {
      if (!user) {
        setProjects([]);
        setTasks([]);
        setPlans([]);
        setHistory([]);
        setConstraints([]);
        setResources([]);
        setLoading(false);
      }
      return;
    }

    isFetching.current = true;
    if (tasks.length === 0) {
      setLoading(true);
    }
    try {
      const { data: projData, error: projErr } = await supabase.from('projects').select('*').order('created_at', { ascending: false });
      const { data: taskData, error: taskErr } = await supabase.from('tasks').select('*').order('created_at', { ascending: true });
      const { data: planData, error: planErr } = await supabase.from('weekly_plans').select('*');
      const { data: histData, error: histErr } = await supabase.from('weekly_history').select('*').order('closed_at', { ascending: false });
      const { data: constrData, error: constrErr } = await supabase.from('constraints').select('*').order('created_at', { ascending: true });
      const { data: logData, error: logErr } = await supabase.from('daily_logs').select('*').order('date', { ascending: false });
      const { data: receiptData } = await supabase.from('payment_receipts').select('*').order('received_at', { ascending: false });
      const { data: resData } = await supabase.from('project_resources').select('*').order('name', { ascending: true });
      const { data: userData, error: userErr } = await supabase.from('profiles').select('id, full_name, email').in('status', ['active', 'pending']);
      const { data: supplyData } = await supabase.from('supply_packages').select('*').order('created_at', { ascending: true });
      const { data: workforceData } = await supabase.from('workforce_entries').select('*').order('month', { ascending: true });

      if (projErr) throw projErr;
      if (taskErr) throw taskErr;
      if (planErr) throw planErr;
      if (histErr) throw histErr;
      
      // We don't throw for constraints if the table doesn't exist yet to avoid breaking the app
      if (constrErr && (constrErr as any).code !== 'PGRST116' && (constrErr as any).code !== '42P01' && (constrErr as any).code !== 'PGRST205') {
        console.error('Constraints fetch error:', constrErr);
      }

      if (projData) {
        setProjects(projData.map(p => ({
          id: p.id,
          name: p.name,
          description: p.description || '',
          startDate: p.start_date,
          endDate: p.end_date,
          createdAt: p.created_at,
          adminCostTotal: p.admin_cost_total || undefined,
          adminCostReceived: p.admin_cost_received || undefined,
          status: (p.status as 'active' | 'archived') || 'active',
        })));
      }
      
      if (taskData) {
        const today = new Date().toISOString().split('T')[0];
        setTasks(taskData.map(t => {
          const pct = t.percent_complete || 0; let st = t.status === 'rescheduled' ? (pct >= 100 ? 'completed' : pct > 0 ? 'in_progress' : 'not_started') : (t.status as any);
          const effectiveEnd = (t as any).current_end || t.end_date;
          if (st !== 'completed' && effectiveEnd && effectiveEnd < today) {
            st = 'delayed';
          } else if (st === 'delayed' && effectiveEnd && effectiveEnd >= today) {
            st = pct > 0 ? 'in_progress' : 'not_started';
          }
          return {
            id: t.id,
            projectId: t.project_id,
            parentId: t.parent_id || undefined,
            name: t.name,
            startDate: (t as any).current_start || t.start_date || '',
            endDate: (t as any).current_end || t.end_date || '',
            duration: t.duration || 0,
            percentComplete: t.percent_complete || 0,
            responsible: t.responsible || '',
            predecessors: t.predecessors || [],
            hasRestriction: t.has_restriction || false,
            restrictionType: t.restriction_type || '',
            status: st,
            observations: t.observations || '',
            lastStatus: t.last_status || '',
            lastStatusDate: t.last_status_date || '',
            statusComments: (Array.isArray(t.status_comments) ? t.status_comments : []) as any,
            checklists: (Array.isArray(t.checklists) ? t.checklists : []) as unknown as ChecklistItem[],
            orderIndex: (t as any).order_index || 0,
            frentes: (Array.isArray((t as any).frentes) ? (t as any).frentes : []) as any,
            frentesMode: ((t as any).frentes_mode || 'manual') as any,
            // Reschedule fields
            plannedStart: (t as any).planned_start || t.start_date || '',
            plannedEnd: (t as any).planned_end || t.end_date || '',
            currentStart: (t as any).current_start || t.start_date || '',
            currentEnd: (t as any).current_end || t.end_date || '',
            rescheduleCount: (t as any).reschedule_count || 0,
            cost: Number(t.cost) || 0,
            crossProjectPredecessors: (Array.isArray((t as any).cross_project_predecessors) ? (t as any).cross_project_predecessors : []) as any,
          };
        }).sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0) || a.startDate.localeCompare(b.startDate)));
      }

      if (planData) {
        setPlans(planData.map(p => {
          const linkedTask = taskData?.find(t => t.id === p.task_id);
          return {
            id: p.id,
            projectId: p.project_id,
            taskId: p.task_id,
            taskName: p.task_name,
            responsible: linkedTask ? (linkedTask.responsible || '') : (p.responsible || ''),
            week: p.week,
            weekLabel: p.week_label,
            status: p.status as any,
            reason: p.reason || '',
            observations: p.observations || '',
            lastStatus: p.last_status || '',
            lastStatusDate: p.last_status_date || '',
            statusComments: (Array.isArray(p.status_comments) ? p.status_comments : []) as any,
            scheduledDays: p.scheduled_days || '',
            subtasks: p.subtasks || '',
            expectedProgress: p.expected_progress !== undefined ? Number(p.expected_progress) : 100,
            currentProgress: p.current_progress !== undefined ? Number(p.current_progress) : 0,
          };
        }));
      }

      if (histData) {
        setHistory(histData.map(h => ({
          id: h.id,
          projectId: h.project_id,
          week: h.week,
          weekLabel: h.week_label,
          planned: h.planned,
          completed: h.completed,
          ppc: h.ppc,
          closedAt: h.closed_at,
        })));
      }

      if (constrData) {
        setConstraints(constrData.map((c: any) => ({
          id: c.id,
          projectId: c.project_id,
          taskId: c.task_id || undefined,
          description: c.description,
          category: c.category as any,
          status: c.status as any,
          responsible: c.responsible || '',
          dueDate: c.due_date || '',
          closedAt: c.closed_at || undefined,
          createdAt: c.created_at,
          lastStatus: c.last_status || '',
          lastStatusDate: c.last_status_date || '',
          statusComments: (Array.isArray(c.status_comments) ? c.status_comments : []) as any,
          supplyPackageId: c.supply_package_id || undefined,
        })));
      }

      if (logData) {
        setDailyLogs(logData.map(l => ({
          id: l.id,
          projectId: l.project_id,
          date: l.date,
          content: l.content,
          createdAt: l.created_at,
          createdBy: l.created_by,
        })));
      }

      if (receiptData) {
        setPaymentReceipts(receiptData.map((r: any) => ({
          id: r.id,
          projectId: r.project_id,
          amount: r.amount,
          description: r.description || '',
          receivedAt: r.received_at,
          createdAt: r.created_at,
          createdBy: r.created_by,
        })));
      }

      if (resData) {
        setResources(resData.map((r: any) => ({
          id: r.id,
          projectId: r.project_id,
          name: r.name,
          role: r.role || '',
          monthlyCost: r.monthly_cost || 0,
          contact: r.contact || '',
          status: r.status as any,
          createdAt: r.created_at,
        })));
      }

      if (userData) {
        setUsersList(userData);
      }

      // Supply packages
      if (supplyData) {
        setSupplyPackages(supplyData.map((s: any) => ({
          id: s.id,
          projectId: s.project_id,
          taskId: s.task_id || undefined,
          name: s.name,
          supplier: s.supplier || undefined,
          estimatedValue: s.estimated_value || undefined,
          isCritical: s.is_critical || false,
          leadTimeDays: s.lead_time_days || 30,
          quantitative: s.quantitative || undefined,
          arriveBy: s.arrive_by || undefined,
          daysBeforeOrder: s.days_before_order || undefined,
          responsible: s.responsible || undefined,
          quantitativeDoneDate: s.quantitative_done_date || undefined,
          orderDeadline: s.order_deadline || undefined,
          orderDate: s.order_date || undefined,
          expectedDeliveryDate: s.expected_delivery_date || undefined,
          actualDeliveryDate: s.actual_delivery_date || undefined,
          status: s.status as any,
          notes: s.notes || undefined,
          createdAt: s.created_at,
          pdfUrl: s.pdf_url || undefined,
          sentToPurchasing: Boolean(s.sent_to_purchasing || s.notes?.includes('[ENVIADO_COMPRAS]')),
        })));
      }

      // Workforce entries
      if (workforceData) {
        setWorkforceEntries(workforceData.map((w: any) => ({
          id: w.id,
          projectId: w.project_id,
          taskId: w.task_id || undefined,
          month: w.month,
          phase: w.phase,
          activity: w.activity || undefined,
          ownWorkers: w.own_workers || 0,
          thirdPartyWorkers: w.third_party_workers || 0,
          notes: w.notes || undefined,
          createdAt: w.created_at,
        })));
      }
    } catch (error: any) {
      console.error('Error fetching data:', error);
      toast.error('Erro ao carregar dados: ' + (error.message || 'Erro desconhecido'));
    } finally {
      setLoading(false);
      isFetching.current = false;
    }
  }, [user]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Sync overdue supply packages as LEAN constraints on load
  useEffect(() => {
    if (loading || supplyPackages.length === 0) return;

    const syncAll = async () => {
      const today = new Date().toISOString().split('T')[0];
      const overduePkgs = supplyPackages.filter(pkg => 
        pkg.taskId && 
        (pkg.status === 'pending_quantitative' || pkg.status === 'pending_order') && 
        pkg.orderDeadline && 
        pkg.orderDeadline < today
      );

      for (const pkg of overduePkgs) {
        const existing = constraints.find(c => c.supplyPackageId === pkg.id);
        if (!existing) {
          const desc = `[Suprimento Atrasado] O pacote "${pkg.name}" ultrapassou o prazo limite de pedido (${pkg.orderDeadline ? new Date(pkg.orderDeadline + 'T12:00:00').toLocaleDateString('pt-BR') : ''}).`;
          const { data, error } = await supabase.from('constraints')
            .insert([{
              project_id: pkg.projectId,
              task_id: pkg.taskId,
              description: desc,
              category: 'material',
              status: 'open',
              responsible: pkg.supplier || 'Suprimentos',
              due_date: pkg.orderDeadline || null,
              created_by: user?.id,
              supply_package_id: pkg.id
            }])
            .select()
            .single();

          if (!error && data) {
            const newC: Constraint = {
              id: data.id,
              projectId: data.project_id,
              taskId: data.task_id || undefined,
              description: data.description,
              category: data.category as any,
              status: data.status as any,
              responsible: data.responsible || '',
              dueDate: data.due_date || '',
              createdAt: data.created_at,
              supplyPackageId: data.supply_package_id || undefined
            };
            setConstraints(prev => [...prev, newC]);
          }
        }
      }
    };

    syncAll();
  }, [loading, supplyPackages, constraints, user]);

  const addProject = useCallback(async (p: Omit<Project, 'id' | 'createdAt'>) => {
    const { data, error } = await supabase
      .from('projects')
      .insert([{
        name: p.name,
        description: p.description,
        start_date: p.startDate,
        end_date: p.endDate,
        created_by: user?.id,
      }])
      .select()
      .single();

    if (error) {
      console.error('Error adding project:', error);
      toast.error('Erro ao criar obra. Verifique sua conexão e tente novamente.');
      return null;
    }

    const newProj: Project = {
      id: data.id,
      name: data.name,
      description: data.description || '',
      startDate: data.start_date,
      endDate: data.end_date,
      createdAt: data.created_at,
      status: 'active',
    };
    setProjects(prev => [newProj, ...prev]);
    toast.success('Obra criada com sucesso!');
    return newProj;
  }, [user]);

  const archiveProject = useCallback(async (id: string, status: 'active' | 'archived') => {
    const original = [...projects];
    setProjects(prev => prev.map(p => p.id === id ? { ...p, status } : p));

    const { error } = await supabase
      .from('projects')
      .update({ status })
      .eq('id', id);

    if (error) {
      setProjects(original);
      console.error('Error archiving project:', error);
      toast.error('Erro ao alterar status da obra.');
      return false;
    }
    
    toast.success(status === 'archived' ? 'Obra arquivada com sucesso!' : 'Obra restaurada com sucesso!');
    return true;
  }, [projects]);

  const updateProject = useCallback(async (p: Project) => {
    const original = [...projects];
    setProjects(prev => prev.map(item => item.id === p.id ? p : item));

    const { error } = await supabase
      .from('projects')
      .update({
        name: p.name,
        description: p.description,
        start_date: p.startDate,
        end_date: p.endDate,
        admin_cost_total: p.adminCostTotal || null,
        admin_cost_received: p.adminCostReceived || null,
      })
      .eq('id', p.id);

    if (error) {
      setProjects(original);
      console.error('Error updating project:', error);
      toast.error('Erro ao atualizar obra.');
      return false;
    }
    
    toast.success('Obra atualizada com sucesso!');
    return true;
  }, [projects]);

  const deleteProject = useCallback(async (id: string) => {
    const original = [...projects];
    setProjects(prev => prev.filter(p => p.id !== id));
    
    const { error } = await supabase.from('projects').delete().eq('id', id);
    if (error) {
      setProjects(original);
      toast.error('Erro ao excluir obra. Verifique suas permissões.');
    } else {
      toast.success('Obra excluída.');
    }
  }, [projects]);

  const duplicateProject = useCallback(async (id: string) => {
    const original = projects.find(p => p.id === id);
    if (!original) return null;

    const { data: newProjData, error: projErr } = await supabase
      .from('projects')
      .insert([{
        name: `${original.name} (cópia)`,
        description: original.description,
        start_date: original.startDate,
        end_date: original.endDate,
        created_by: user?.id,
      }])
      .select()
      .single();

    if (projErr || !newProjData) {
      toast.error('Erro ao duplicar obra.');
      return null;
    }

    const newProj: Project = {
      id: newProjData.id,
      name: newProjData.name,
      description: newProjData.description || '',
      startDate: newProjData.start_date,
      endDate: newProjData.end_date,
      createdAt: newProjData.created_at,
      status: 'active',
    };
    setProjects(prev => [newProj, ...prev]);

    // Duplicate tasks: stages first, then their subtasks
    const projectTasks = tasks.filter(t => t.projectId === id);
    const taskStages = projectTasks.filter(t => !t.parentId).sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));

    for (const stage of taskStages) {
      const { data: newStage, error: stageErr } = await supabase
        .from('tasks')
        .insert([{
          project_id: newProj.id,
          name: stage.name,
          start_date: stage.startDate,
          end_date: stage.endDate,
          duration: stage.duration,
          percent_complete: 0,
          responsible: stage.responsible,
          predecessors: [],
          has_restriction: false,
          restriction_type: '',
          status: 'not_started',
          observations: stage.observations,
          order_index: stage.orderIndex || 0,
        }])
        .select()
        .single();

      if (!stageErr && newStage) {
        const subtasks = projectTasks.filter(t => t.parentId === stage.id).sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
        for (const sub of subtasks) {
          await supabase.from('tasks').insert([{
            project_id: newProj.id,
            parent_id: newStage.id,
            name: sub.name,
            start_date: sub.startDate,
            end_date: sub.endDate,
            duration: sub.duration,
            percent_complete: 0,
            responsible: sub.responsible,
            predecessors: [],
            has_restriction: false,
            restriction_type: '',
            status: 'not_started',
            observations: sub.observations,
            order_index: sub.orderIndex || 0,
          }]);
        }
      }
    }

    toast.success('Obra duplicada com sucesso!');
    setTimeout(() => fetchData(), 600);
    return newProj;
  }, [projects, tasks, user, fetchData]);

  const getTasksForProject = useCallback((projectId: string) => 
    tasks.filter(t => t.projectId === projectId), [tasks]);
  
  const addTask = useCallback(async (task: Omit<Task, 'id'>) => {
    const { data, error } = await supabase
      .from('tasks')
      .insert([{
        project_id: task.projectId,
        parent_id: task.parentId,
        name: task.name,
        description: task.observations,
        start_date: task.startDate,
        end_date: task.endDate,
        duration: task.duration,
        percent_complete: task.percentComplete,
        responsible: task.responsible,
        predecessors: task.predecessors,
        has_restriction: task.hasRestriction,
        restriction_type: task.restrictionType,
        status: task.status,
        observations: task.observations,
        checklists: (task.checklists as any) || [],
        order_index: task.orderIndex || 0,
        cost: task.cost || 0,
      }])
      .select()
      .single();

    if (error) {
      console.error('Error adding task:', error);
      toast.error('Erro ao criar tarefa: ' + error.message);
      return null;
    }

    const newTask: Task = {
      id: data.id,
      projectId: data.project_id,
      parentId: data.parent_id || undefined,
      name: data.name,
      startDate: data.start_date,
      endDate: data.end_date,
      duration: data.duration,
      percentComplete: data.percent_complete,
      responsible: data.responsible || '',
      predecessors: data.predecessors || [],
      hasRestriction: data.has_restriction,
      restrictionType: data.restriction_type || '',
      status: data.status as any,
      observations: data.observations || '',
      checklists: (Array.isArray(data.checklists) ? data.checklists : []) as unknown as ChecklistItem[],
      orderIndex: (data as any).order_index || 0,
      cost: Number(data.cost) || 0,
    };
    setTasks(prev => [...prev, newTask]);
    return newTask;
  }, []);

  // ── Auto-sync LEAN: Sincronização inteligente de planos semanais ao alterar datas de tarefas (Opção 1) ──
  const syncTaskDatesWithWeeklyPlans = useCallback(async (
    updatedTasks: { id: string; startDate: string; endDate: string; projectId: string }[]
  ) => {
    const idsToDelete: string[] = [];
    const plansToUpdateWeek: WeeklyPlan[] = [];

    const occupiedTargetWeeks = new Set<string>();
    plans.forEach(p => {
      if (p.taskId) occupiedTargetWeeks.add(`${p.taskId}_${p.week}`);
    });

    for (const ut of updatedTasks) {
      const linkedPlans = plans.filter(p => p.taskId === ut.id);
      if (linkedPlans.length === 0) continue;

      for (const plan of linkedPlans) {
        const isClosed = history.some(h => h.week === plan.week && h.projectId === ut.projectId);
        const stillOverlaps = isTaskOverlappingWeek({ startDate: ut.startDate, endDate: ut.endDate }, plan.week);
        const hasProgressOrReason = hasPlanActualProgressOrReason(plan);

        // Se a semana já foi fechada, ou se a tarefa ainda sobrepõe a semana do plano, ou se já teve apontamento real:
        // Mantém intocada na semana original para preservar o histórico/PPC (Opção 1)
        if (isClosed || stillOverlaps || hasProgressOrReason) {
          continue;
        }

        // A tarefa NÃO sobrepõe mais essa semana e era apenas planejada
        const targetWeek = getWeekForDate(ut.startDate);
        const targetKey = `${ut.id}_${targetWeek}`;

        // Se já existe um plano para esta tarefa na nova semana, remove o plano obsoleto da semana antiga
        if (occupiedTargetWeeks.has(targetKey)) {
          idsToDelete.push(plan.id);
        } else {
          // Senão, move o plano para a nova semana preservando configurações
          occupiedTargetWeeks.add(targetKey);
          plansToUpdateWeek.push({
            ...plan,
            week: targetWeek,
            weekLabel: targetWeek
          });
        }
      }
    }

    if (idsToDelete.length > 0 || plansToUpdateWeek.length > 0) {
      setPlans(prev => {
        let next = prev.filter(p => !idsToDelete.includes(p.id));
        if (plansToUpdateWeek.length > 0) {
          const updateMap = new Map(plansToUpdateWeek.map(p => [p.id, p]));
          next = next.map(p => updateMap.get(p.id) || p);
        }
        return next;
      });

      if (idsToDelete.length > 0) {
        await supabase.from('weekly_plans').delete().in('id', idsToDelete);
      }
      if (plansToUpdateWeek.length > 0) {
        await Promise.all(
          plansToUpdateWeek.map(p =>
            supabase
              .from('weekly_plans')
              .update({ week: p.week, week_label: p.weekLabel })
              .eq('id', p.id)
          )
        );
      }
    }
  }, [plans, history]);

  const updateTask = useCallback(async (task: Task) => {
    const original = [...tasks];

    // Sanitize: never send empty strings for date fields
    // and handle the NOT NULL constraints of the tasks table
    const startDate = task.startDate || new Date().toISOString().split('T')[0];
    const endDate = task.endDate || startDate;
    const lastStatusDate = task.lastStatusDate || null;

    let finalStatus = task.status;
    const today = new Date().toISOString().split('T')[0];
    
    // Only calculate delayed status if we have an end date
    if (endDate) {
      if (finalStatus !== 'completed' && endDate < today) {
        finalStatus = 'delayed';
      } else if (finalStatus === 'delayed' && endDate >= today) {
        finalStatus = (task.percentComplete || 0) > 0 ? 'in_progress' : 'not_started';
      }
    }

    setTasks(prev => prev.map(t => t.id === task.id ? { ...task, status: finalStatus, currentStart: startDate, currentEnd: endDate, plannedStart: (task.rescheduleCount || 0) > 0 ? (task.plannedStart || startDate) : startDate, plannedEnd: (task.rescheduleCount || 0) > 0 ? (task.plannedEnd || endDate) : endDate } : t));

    const { error } = await supabase
      .from('tasks')
      .update({
        name: task.name,
        start_date: startDate,
        end_date: endDate, current_start: startDate, current_end: endDate, planned_start: (task.rescheduleCount || 0) > 0 ? (task.plannedStart || startDate) : startDate, planned_end: (task.rescheduleCount || 0) > 0 ? (task.plannedEnd || endDate) : endDate,
        duration: task.duration,
        percent_complete: task.percentComplete,
        responsible: task.responsible,
        predecessors: task.predecessors,
        has_restriction: task.hasRestriction,
        restriction_type: task.restrictionType,
        status: finalStatus,
        observations: task.observations,
        last_status: task.lastStatus,
        last_status_date: lastStatusDate,
        status_comments: (finalStatus === 'completed' ? [] : (task.statusComments as any) || []),
        checklists: (task.checklists as any) || [],
        order_index: task.orderIndex || 0,
        frentes: (task.frentes as any) || [],
        frentes_mode: task.frentesMode || 'manual',
        cost: task.cost || 0,
        cross_project_predecessors: (task.crossProjectPredecessors as any) || [],
      })
      .eq('id', task.id);

    if (error) {
      setTasks(original);
      console.error('[updateTask] Supabase error:', error);
      toast.error(`Erro ao salvar: ${error.message || 'Verifique os campos'}`);
      return;
    }

    // ── Auto-sync LEAN: when a planning task is completed, mark all linked
    //    weekly plans as completed too (unless already completed). ──
    if (finalStatus === 'completed') {
      const linkedPlans = plans.filter(
        p => p.taskId === task.id && p.status !== 'completed'
      );
      if (linkedPlans.length > 0) {
        // Optimistic local update
        setPlans(prev =>
          prev.map(p =>
            p.taskId === task.id && p.status !== 'completed'
              ? { ...p, status: 'completed' as any }
              : p
          )
        );
        // Persist to Supabase
        await Promise.all(
          linkedPlans.map(p =>
            supabase
              .from('weekly_plans')
              .update({ status: 'completed' })
              .eq('id', p.id)
          )
        );
      }
    }

    // ── Auto-sync LEAN: when planning task dates change, sync linked weekly plans (Opção 1) ──
    const prevTask = tasks.find(t => t.id === task.id);
    if (prevTask && (prevTask.startDate !== startDate || prevTask.endDate !== endDate)) {
      await syncTaskDatesWithWeeklyPlans([{
        id: task.id,
        startDate,
        endDate,
        projectId: task.projectId
      }]);
    }
  }, [tasks, plans, history, syncTaskDatesWithWeeklyPlans]);

  const reorderTasks = useCallback(async (updates: { id: string, orderIndex: number }[]) => {
    const original = [...tasks];
    
    // Optimistic local update
    setTasks(prev => {
      const newTasks = [...prev];
      updates.forEach(upd => {
        const idx = newTasks.findIndex(t => t.id === upd.id);
        if (idx !== -1) {
          newTasks[idx] = { ...newTasks[idx], orderIndex: upd.orderIndex };
        }
      });
      return newTasks.sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0) || a.startDate.localeCompare(b.startDate));
    });

    try {
      const rpcUpdates = updates.map(upd => ({
        id: upd.id,
        order_index: upd.orderIndex
      }));
      const batchRes = await Promise.all(rpcUpdates.map(({ id, ...fields }) => supabase.from('tasks').update(fields).eq('id', id))); const error = batchRes.find(r => r.error)?.error;
      
      if (error) {
        throw error;
      }
    } catch (error: any) {
      setTasks(original);
      console.error('[reorderTasks] Error:', error);
      toast.error(`Erro ao reordenar: ${error.message}`);
    }
  }, [tasks]);

  const updateTasksBatch = useCallback(async (tasksToUpdate: Task[]) => {
    const originalTasks = [...tasks];
    const originalPlans = [...plans];

    const today = new Date().toISOString().split('T')[0];
    const sanitizedUpdates: Task[] = [];
    const rpcUpdates: any[] = [];
    const completedTaskIds: string[] = [];

    tasksToUpdate.forEach(task => {
      const startDate = task.startDate || new Date().toISOString().split('T')[0];
      const endDate = task.endDate || startDate;
      const lastStatusDate = task.lastStatusDate || null;

      let finalStatus = task.status;
      if (endDate) {
        if (finalStatus !== 'completed' && endDate < today) {
          finalStatus = 'delayed';
        } else if (finalStatus === 'delayed' && endDate >= today) {
          finalStatus = (task.percentComplete || 0) > 0 ? 'in_progress' : 'not_started';
        }
      }

      const updatedTask = { ...task, status: finalStatus, currentStart: startDate, currentEnd: endDate, plannedStart: (task.rescheduleCount || 0) > 0 ? (task.plannedStart || startDate) : startDate, plannedEnd: (task.rescheduleCount || 0) > 0 ? (task.plannedEnd || endDate) : endDate };
      sanitizedUpdates.push(updatedTask);

      if (finalStatus === 'completed') {
        completedTaskIds.push(task.id);
      }

      rpcUpdates.push({
        id: task.id,
        name: task.name,
        start_date: startDate,
        end_date: endDate, current_start: startDate, current_end: endDate, planned_start: (task.rescheduleCount || 0) > 0 ? (task.plannedStart || startDate) : startDate, planned_end: (task.rescheduleCount || 0) > 0 ? (task.plannedEnd || endDate) : endDate,
        duration: task.duration,
        percent_complete: task.percentComplete,
        responsible: task.responsible,
        predecessors: task.predecessors,
        has_restriction: task.hasRestriction,
        restriction_type: task.restrictionType,
        status: finalStatus,
        observations: task.observations,
        last_status: task.lastStatus,
        last_status_date: lastStatusDate,
        status_comments: finalStatus === 'completed' ? [] : (task.statusComments as any) || [],
        checklists: (task.checklists as any) || [],
        order_index: task.orderIndex || 0,
        frentes: (task.frentes as any) || [],
        frentes_mode: task.frentesMode || 'manual',
        cost: task.cost || 0,
        cross_project_predecessors: (task.crossProjectPredecessors as any) || [],
      });
    });

    // Optimistic local state update
    setTasks(prev =>
      prev.map(t => {
        const found = sanitizedUpdates.find(upd => upd.id === t.id);
        return found ? found : t;
      })
    );

    try {
      const batchRes = await Promise.all(rpcUpdates.map(({ id, ...fields }) => supabase.from('tasks').update(fields).eq('id', id))); const error = batchRes.find(r => r.error)?.error;

      if (error) {
        throw error;
      }

      // Auto-sync weekly plans for completed tasks
      if (completedTaskIds.length > 0) {
        const linkedPlans = plans.filter(
          p => completedTaskIds.includes(p.taskId) && p.status !== 'completed'
        );
        if (linkedPlans.length > 0) {
          setPlans(prev =>
            prev.map(p =>
              completedTaskIds.includes(p.taskId) && p.status !== 'completed'
                ? { ...p, status: 'completed' as any }
                : p
            )
          );

          await Promise.all(
            linkedPlans.map(p =>
              supabase
                .from('weekly_plans')
                .update({ status: 'completed' })
                .eq('id', p.id)
            )
          );
        }
      }

      // Auto-sync weekly plans for tasks whose dates changed (Opção 1)
      const tasksWithDateChanges = sanitizedUpdates.filter(u => {
        const orig = tasks.find(t => t.id === u.id);
        return orig && (orig.startDate !== u.startDate || orig.endDate !== u.endDate);
      });
      if (tasksWithDateChanges.length > 0) {
        await syncTaskDatesWithWeeklyPlans(tasksWithDateChanges.map(t => ({
          id: t.id,
          startDate: t.startDate,
          endDate: t.endDate,
          projectId: t.projectId
        })));
      }
    } catch (error: any) {
      setTasks(originalTasks);
      setPlans(originalPlans);
      console.error('[updateTasksBatch] Error:', error);
      toast.error(`Erro ao salvar lote: ${error.message}`);
    }
  }, [tasks, plans, history, syncTaskDatesWithWeeklyPlans]);

  const deleteTask = useCallback(async (id: string) => {
    const original = [...tasks];
    setTasks(prev => prev.filter(t => t.id !== id));
    setPlans(prev => prev.filter(p => p.taskId !== id));

    const { error } = await supabase.from('tasks').delete().eq('id', id);
    if (error) {
      setTasks(original);
      toast.error('Erro ao excluir tarefa.');
    } else {
      await supabase.from('weekly_plans').delete().eq('task_id', id);
    }
  }, [tasks]);

  const getPlansForProject = useCallback((projectId: string) => 
    plans.filter(p => p.projectId === projectId), [plans]);
  
  const addWeeklyPlan = useCallback(async (plan: Omit<WeeklyPlan, 'id'>) => {
    const { data, error } = await supabase
      .from('weekly_plans')
      .insert([{
        project_id: plan.projectId,
        task_id: plan.taskId,
        task_name: plan.taskName,
        responsible: plan.responsible,
        week: plan.week,
        week_label: plan.weekLabel,
        status: plan.status,
        reason: plan.reason,
        observations: plan.observations,
        scheduled_days: plan.scheduledDays || '',
        subtasks: plan.subtasks || '',
        expected_progress: plan.expectedProgress !== undefined ? plan.expectedProgress : 100,
        current_progress: plan.currentProgress !== undefined ? plan.currentProgress : 0,
      }])
      .select()
      .single();

    if (!error && data) {
      setPlans(prev => [...prev, {
        id: data.id,
        projectId: data.project_id,
        taskId: data.task_id,
        taskName: data.task_name,
        responsible: data.responsible || '',
        week: data.week,
        weekLabel: data.week_label,
        status: data.status as any,
        reason: data.reason || '',
        observations: data.observations || '',
        statusComments: [],
        scheduledDays: data.scheduled_days || '',
        subtasks: data.subtasks || '',
        expectedProgress: data.expected_progress !== undefined ? Number(data.expected_progress) : 100,
        currentProgress: data.current_progress !== undefined ? Number(data.current_progress) : 0,
      }]);
    } else if (error) {
      toast.error('Erro ao adicionar plano semanal.');
    }
  }, []);

  const updateWeeklyPlan = useCallback(async (plan: WeeklyPlan) => {
    const original = [...plans];
    setPlans(prev => prev.map(p => p.id === plan.id ? plan : p));

    const { error } = await supabase
      .from('weekly_plans')
      .update({
        status: plan.status,
        reason: plan.reason,
        observations: plan.observations,
        task_name: plan.taskName,
        responsible: plan.taskId ? (tasks.find(t => t.id === plan.taskId || t.id === plan.id)?.responsible || '') : (plan.responsible || ''),
        last_status: plan.lastStatus,
        last_status_date: plan.lastStatusDate || null,
        status_comments: (plan.status === 'completed' ? [] : (plan.statusComments as any) || []),
        scheduled_days: plan.scheduledDays || '',
        subtasks: plan.subtasks || '',
        expected_progress: plan.expectedProgress !== undefined ? plan.expectedProgress : 100,
        current_progress: plan.currentProgress !== undefined ? plan.currentProgress : 0,
      })
      .eq('id', plan.id);

    if (error) {
      setPlans(original);
      console.error('[updateWeeklyPlan] Supabase error:', error);
      toast.error(`Erro ao atualizar plano semanal: ${error.message || ''}`);
    }
  }, [plans, tasks]);

  const deleteWeeklyPlan = useCallback(async (id: string) => {
    const original = [...plans];
    setPlans(prev => prev.filter(p => p.id !== id));

    const { error } = await supabase.from('weekly_plans').delete().eq('id', id);
    if (error) {
      setPlans(original);
      toast.error('Erro ao remover plano semanal.');
    }
  }, [plans]);

  const getHistoryForProject = useCallback((projectId: string) => 
    history.filter(h => h.projectId === projectId), [history]);

  const closeWeek = useCallback(async (projectId: string, weekParam?: string) => {
    const week = weekParam || getCurrentWeek();
    const projectPlans = plans.filter(p => p.projectId === projectId && p.week === week);
    if (projectPlans.length === 0) {
      toast.error('Não há planos para fechar nesta semana.');
      return;
    }
    const completed = projectPlans.filter(p => (p.currentProgress !== undefined ? p.currentProgress : 0) >= (p.expectedProgress !== undefined ? p.expectedProgress : 100) || p.status === 'completed').length;
    const ppc = Math.round((completed / projectPlans.length) * 100);
    
    const { data, error } = await supabase
      .from('weekly_history')
      .insert([{
        project_id: projectId,
        week,
        week_label: week,
        planned: projectPlans.length,
        completed,
        ppc,
      }])
      .select()
      .single();

    if (!error && data) {
      const entry: WeeklyHistory = {
        id: data.id,
        projectId: data.project_id,
        week: data.week,
        weekLabel: data.week_label,
        planned: data.planned,
        completed: data.completed,
        ppc: data.ppc,
        closedAt: data.closed_at,
      };
      setHistory(prev => [...prev.filter(h => !(h.projectId === projectId && h.week === week)), entry]);
      toast.success(`Semana ${week} fechada! PPC: ${ppc}%`);
    } else if (error) {
      toast.error('Erro ao fechar semana.');
    }
  }, [plans]);

  const getConstraintsForProject = useCallback((projectId: string) => 
    constraints.filter(c => c.projectId === projectId), [constraints]);

  const addConstraint = useCallback(async (c: Omit<Constraint, 'id' | 'createdAt'>) => {
    const { data, error } = await supabase.from('constraints')
      .insert([{
        project_id: c.projectId,
        task_id: c.taskId,
        description: c.description,
        category: c.category,
        status: c.status,
        responsible: c.responsible,
        due_date: c.dueDate || null,
        created_by: user?.id,
        supply_package_id: c.supplyPackageId || null
      }])
      .select()
      .single();

    if (error) {
      console.error('Error adding constraint:', error);
      toast.error('Erro ao adicionar restrição: ' + error.message);
      return null;
    }

    const newConstraint: Constraint = {
      id: data.id,
      projectId: data.project_id,
      taskId: data.task_id || undefined,
      description: data.description,
      category: data.category as any,
      status: data.status as any,
      responsible: data.responsible || '',
      dueDate: data.due_date || '',
      createdAt: data.created_at,
      supplyPackageId: data.supply_package_id || undefined,
    };
    setConstraints(prev => [...prev, newConstraint]);
    toast.success('Restrição adicionada!');
    return newConstraint;
  }, [user]);

  const updateConstraint = useCallback(async (c: Constraint) => {
    const original = [...constraints];
    setConstraints(prev => prev.map(item => item.id === c.id ? c : item));

    const { error } = await supabase.from('constraints')
      .update({
        description: c.description,
        category: c.category,
        status: c.status,
        responsible: c.responsible,
        due_date: c.dueDate || null,
        last_status: c.lastStatus,
        last_status_date: c.lastStatusDate || null,
        status_comments: (c.status === 'closed' ? [] : (c.statusComments as any) || []),
        closed_at: c.status === 'closed' ? new Date().toISOString() : null,
        supply_package_id: c.supplyPackageId || null
      })
      .eq('id', c.id);

    if (error) {
      setConstraints(original);
      console.error('[updateConstraint] Supabase error:', error);
      toast.error(`Erro ao atualizar restrição: ${error.message || ''}`);
    }
  }, [constraints]);

  const deleteConstraint = useCallback(async (id: string) => {
    const original = [...constraints];
    setConstraints(prev => prev.filter(c => c.id !== id));

    const { error } = await supabase.from('constraints').delete().eq('id', id);
    if (error) {
      setConstraints(original);
      toast.error('Erro ao excluir restrição.');
    }
  }, [constraints]);

  const getDailyLogsForProject = useCallback((projectId: string) => 
    dailyLogs.filter(l => l.projectId === projectId).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()), [dailyLogs]);

  const addDailyLog = useCallback(async (log: Omit<DailyLog, 'id' | 'createdAt'>) => {
    const { data, error } = await supabase
      .from('daily_logs')
      .insert([{
        project_id: log.projectId,
        date: log.date,
        content: log.content,
        created_by: log.createdBy,
      }])
      .select()
      .single();

    if (error) {
      console.error('Error adding daily log:', error);
      toast.error('Erro ao adicionar relatório diário.');
      return null;
    }

    const newLog: DailyLog = {
      id: data.id,
      projectId: data.project_id,
      date: data.date,
      content: data.content,
      createdAt: data.created_at,
      createdBy: data.created_by,
    };
    setDailyLogs(prev => [newLog, ...prev]);
    toast.success('Relatório inserido com sucesso!');
    return newLog;
  }, []);

  const updateDailyLog = useCallback(async (log: DailyLog) => {
    const original = [...dailyLogs];
    setDailyLogs(prev => prev.map(item => item.id === log.id ? log : item));
    const { error } = await supabase
      .from('daily_logs')
      .update({
        date: log.date,
        content: log.content,
      })
      .eq('id', log.id);

    if (error) {
      setDailyLogs(original);
      console.error('Error updating daily log:', error);
      toast.error('Erro ao editar relatório diário.');
    }
  }, [dailyLogs]);

  const deleteDailyLog = useCallback(async (id: string) => {
    const original = [...dailyLogs];
    setDailyLogs(prev => prev.filter(l => l.id !== id));
    const { error } = await supabase.from('daily_logs').delete().eq('id', id);
    if (error) {
      setDailyLogs(original);
      console.error('Error deleting daily log:', error);
      toast.error('Erro ao deletar relatório.');
    } else {
      toast.success('Relatório excluído.');
    }
  }, [dailyLogs]);

  // --- Payment Receipts ---
  const getReceiptsForProject = useCallback((projectId: string) =>
    paymentReceipts.filter(r => r.projectId === projectId), [paymentReceipts]);

  const addPaymentReceipt = useCallback(async (r: Omit<PaymentReceipt, 'id' | 'createdAt'>) => {
    const { data, error } = await supabase
      .from('payment_receipts')
      .insert([{
        project_id: r.projectId,
        amount: r.amount,
        description: r.description,
        received_at: r.receivedAt,
        created_by: user?.id,
      }])
      .select()
      .single();

    if (error) {
      console.error('Error adding payment receipt:', error);
      toast.error('Erro ao registrar pagamento.');
      return null;
    }

    const newReceipt: PaymentReceipt = {
      id: data.id,
      projectId: data.project_id,
      amount: data.amount,
      description: data.description || '',
      receivedAt: data.received_at,
      createdAt: data.created_at,
      createdBy: data.created_by,
    };
    setPaymentReceipts(prev => [newReceipt, ...prev]);

    // Also update project adminCostReceived (sum) optimistically
    const total = paymentReceipts
      .filter(x => x.projectId === r.projectId)
      .reduce((s, x) => s + x.amount, 0) + r.amount;
    setProjects(prev => prev.map(p =>
      p.id === r.projectId ? { ...p, adminCostReceived: total } : p
    ));

    toast.success('Pagamento registrado!');
    return newReceipt;
  }, [user, paymentReceipts]);

  const deletePaymentReceipt = useCallback(async (id: string) => {
    const original = [...paymentReceipts];
    const receipt = paymentReceipts.find(r => r.id === id);
    setPaymentReceipts(prev => prev.filter(r => r.id !== id));

    if (receipt) {
      const total = paymentReceipts
        .filter(r => r.id !== id && r.projectId === receipt.projectId)
        .reduce((s, r) => s + r.amount, 0);
      setProjects(prev => prev.map(p =>
        p.id === receipt.projectId ? { ...p, adminCostReceived: total } : p
      ));
    }

    const { error } = await supabase.from('payment_receipts').delete().eq('id', id);
    if (error) {
      setPaymentReceipts(original);
      toast.error('Erro ao excluir pagamento.');
    } else {
      toast.success('Pagamento removido.');
    }
  }, [paymentReceipts]);

  // --- Project Resources ---
  const getResourcesForProject = useCallback((projectId: string) =>
    resources.filter(r => r.projectId === projectId), [resources]);

  const addResource = useCallback(async (r: Omit<ProjectResource, 'id' | 'createdAt'>) => {
    const { data, error } = await supabase
      .from('project_resources')
      .insert([{
        project_id: r.projectId,
        name: r.name,
        role: r.role,
        monthly_cost: r.monthlyCost,
        contact: r.contact,
        status: r.status,
      }])
      .select()
      .single();

    if (error) {
      console.error('Error adding resource:', error);
      toast.error('Erro ao adicionar membro à equipe.');
      return null;
    }

    const newRes: ProjectResource = {
      id: data.id,
      projectId: data.project_id,
      name: data.name,
      role: data.role || '',
      monthlyCost: data.monthly_cost || 0,
      contact: data.contact || '',
      status: data.status as any,
      createdAt: data.created_at,
    };
    setResources(prev => [...prev, newRes]);
    toast.success('Membro adicionado à equipe!');
    return newRes;
  }, []);

  const updateResource = useCallback(async (r: ProjectResource) => {
    const original = [...resources];
    setResources(prev => prev.map(item => item.id === r.id ? r : item));

    const { error } = await supabase
      .from('project_resources')
      .update({
        name: r.name,
        role: r.role,
        monthly_cost: r.monthlyCost,
        contact: r.contact,
        status: r.status,
      })
      .eq('id', r.id);

    if (error) {
      setResources(original);
      console.error('Error updating resource:', error);
      toast.error('Erro ao editar membro.');
    }
  }, [resources]);

  const deleteResource = useCallback(async (id: string) => {
    const original = [...resources];
    setResources(prev => prev.filter(r => r.id !== id));
    const { error } = await supabase.from('project_resources').delete().eq('id', id);
    if (error) {
      setResources(original);
      toast.error('Erro ao excluir membro.');
    } else {
      toast.success('Membro removido da equipe.');
    }
  }, [resources]);

  // ============================================================
  // SUPPLY PACKAGES CRUD & LEAN INTEGRATION (OPTION 02)
  // ============================================================

  const syncConstraintForSupplyPackage = useCallback(async (pkg: SupplyPackage, currentConstraints: Constraint[] = constraints) => {
    if (!pkg.taskId) return;

    const today = new Date().toISOString().split('T')[0];
    const isPending = pkg.status === 'pending_quantitative' || pkg.status === 'pending_order';
    const isOverdue = pkg.orderDeadline ? (pkg.orderDeadline < today) : false;

    const existing = currentConstraints.find(c => c.supplyPackageId === pkg.id);

    if (isPending && isOverdue) {
      if (!existing) {
        const desc = `[Suprimento Atrasado] O pacote "${pkg.name}" ultrapassou o prazo limite de pedido (${pkg.orderDeadline ? new Date(pkg.orderDeadline + 'T12:00:00').toLocaleDateString('pt-BR') : ''}).`;
        const { data, error } = await supabase.from('constraints')
          .insert([{
            project_id: pkg.projectId,
            task_id: pkg.taskId,
            description: desc,
            category: 'material',
            status: 'open',
            responsible: pkg.supplier || 'Suprimentos',
            due_date: pkg.orderDeadline || null,
            created_by: user?.id,
            supply_package_id: pkg.id
          }])
          .select()
          .single();

        if (!error && data) {
          const newC: Constraint = {
            id: data.id,
            projectId: data.project_id,
            taskId: data.task_id || undefined,
            description: data.description,
            category: data.category as any,
            status: data.status as any,
            responsible: data.responsible || '',
            dueDate: data.due_date || '',
            createdAt: data.created_at,
            supplyPackageId: data.supply_package_id || undefined
          };
          setConstraints(prev => [...prev, newC]);
        }
      } else if (existing.status === 'closed') {
        const updated = { ...existing, status: 'open' as const };
        setConstraints(prev => prev.map(c => c.id === existing.id ? updated : c));
        await supabase.from('constraints').update({ status: 'open', closed_at: null }).eq('id', existing.id);
      }
    } else {
      if (existing && existing.status === 'open') {
        const updated = { ...existing, status: 'closed' as const, closedAt: new Date().toISOString() };
        setConstraints(prev => prev.map(c => c.id === existing.id ? updated : c));
        await supabase.from('constraints').update({ 
          status: 'closed', 
          closed_at: new Date().toISOString() 
        }).eq('id', existing.id);
      }
    }
  }, [user, constraints]);

  const getSupplyPackagesForProject = useCallback((projectId: string) =>
    supplyPackages.filter(s => s.projectId === projectId), [supplyPackages]);

  const sendSupplyPackageToPurchasing = useCallback(async (pkgId: string): Promise<boolean> => {
    const pkg = supplyPackages.find(s => s.id === pkgId);
    if (!pkg) {
      toast.error('Pacote não encontrado.');
      return false;
    }

    if (pkg.sentToPurchasing) {
      toast.info('Este pacote já foi enviado para o sistema de Compras/Estoque.');
      return true;
    }

    const toastId = toast.loading('Conectando e enviando solicitação para o aplicativo de Compras/Estoque...');

    try {
      if (supabaseEstoque) {
        // 1. Autenticar com a conta robô integradora no Estoque (para passar pelo RLS)
        const { data: authData, error: authErr } = await supabaseEstoque.auth.signInWithPassword({
          email: 'integrador@buddy.com',
          password: 'integradorbuddy123'
        });

        if (authErr) {
          throw new Error('Falha na autenticação no Estoque: ' + authErr.message);
        }

        const solicitanteId = authData?.user?.id;
        if (!solicitanteId) throw new Error('Usuário integrador não encontrado no Estoque.');

        const projectObj = projects.find(p => p.id === pkg.projectId);
        const projectName = projectObj ? projectObj.name : '';
        if (!projectName) throw new Error('Obra não encontrada.');

        // 2. Buscar todas as obras cadastradas no Estoque
        const { data: obrasEstoque, error: obrasErr } = await supabaseEstoque
          .from('obras')
          .select('id, nome');

        if (obrasErr) throw obrasErr;

        const cleanName = (str: string) => 
          str.toLowerCase()
             .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
             .replace(/&/g, 'e')
             .replace(/[^a-z0-9]/g, "");

        const cleanProject = cleanName(projectName);
        const matchedObra = obrasEstoque?.find(o => {
          const cleanObra = cleanName(o.nome);
          if (cleanObra === cleanProject) return true;
          if (cleanProject.includes(cleanObra) || cleanObra.includes(cleanProject)) return true;
          const keyword = 'nj'; const keyword2 = 'nej';
          return (cleanProject.includes(keyword) || cleanProject.includes(keyword2)) &&
                 (cleanObra.includes(keyword) || cleanObra.includes(keyword2));
        });

        const targetObraId = matchedObra?.id;
        if (!targetObraId) {
          throw new Error(`A obra "${projectName}" não está cadastrada no aplicativo de Estoque.`);
        }

        // 3. Destinatários
        const { data: profiles, error: profErr } = await supabaseEstoque
          .from('profiles')
          .select('id, email, apelido')
          .eq('approved', true);

        if (profErr) throw profErr;

        const felipeProfile = profiles?.find((p: any) => 
          (p.email && p.email.toLowerCase().includes('felipe')) || 
          (p.apelido && p.apelido.toLowerCase().includes('felipe'))
        );

        const targetDest = felipeProfile || profiles?.find((p: any) => p.email !== 'integrador@buddy.com') || profiles?.[0];
        const targetDestinatarioId = targetDest ? targetDest.id : solicitanteId;

        const solicitanteInfo = user?.full_name ? `De: ${user.full_name} (via Planejamento)` : 'Solicitado via Planejamento';
        const itemsDesc = pkg.quantitative 
          ? `${pkg.quantitative}\n\n---\n${solicitanteInfo}`
          : `${pkg.name}\n\n---\n${solicitanteInfo}`;

        // 4. Inserir solicitação no Estoque
        const { error: extErr } = await supabaseEstoque
          .from('solicitacoes_material')
          .insert([{
            obra_id: targetObraId,
            solicitante_id: solicitanteId,
            destinatario_id: targetDestinatarioId,
            titulo: pkg.name,
            descricao_materiais: itemsDesc,
            urgencia: 'Normal',
            status: 'SOLICITADO',
            classificacao: 'OUTROS',
            data_necessidade: pkg.orderDeadline || null,
          }]);
          
        if (extErr) throw extErr;
      }

      // Marcar tag no banco local
      const nowTag = `\n[ENVIADO_COMPRAS: ${new Date().toISOString()}]`;
      const updatedNotes = (pkg.notes || '') + nowTag;

      await supabase
        .from('supply_packages')
        .update({
          notes: updatedNotes,
        })
        .eq('id', pkg.id);

      const updatedPkg: SupplyPackage = {
        ...pkg,
        notes: updatedNotes,
        sentToPurchasing: true,
      };

      setSupplyPackages(prev => prev.map(s => s.id === pkg.id ? updatedPkg : s));
      toast.dismiss(toastId);
      toast.success('🚀 Automação ativada! Pacote enviado com sucesso ao sistema de Compras/Estoque.');
      return true;
    } catch (err: any) {
      toast.dismiss(toastId);
      console.error('[Estoque Sync Exception]:', err);
      toast.error('Erro ao enviar solicitação para Compras/Estoque: ' + (err.message || 'Erro de conexão'));
      return false;
    }
  }, [supplyPackages, projects, user]);

  const addSupplyPackage = useCallback(async (
    pkg: Omit<SupplyPackage, 'id' | 'createdAt'>,
    options?: { autoSendToPurchasing?: boolean }
  ): Promise<SupplyPackage | null> => {
    const { data, error } = await supabase
      .from('supply_packages')
      .insert([{
        project_id: pkg.projectId,
        task_id: pkg.taskId || null,
        name: pkg.name,
        supplier: pkg.supplier || null,
        estimated_value: pkg.estimatedValue || null,
        is_critical: pkg.isCritical,
        lead_time_days: pkg.leadTimeDays,
        quantitative: pkg.quantitative || null,
        arrive_by: pkg.arriveBy || null,
        days_before_order: pkg.daysBeforeOrder || null,
        responsible: pkg.responsible || null,
        quantitative_done_date: pkg.quantitativeDoneDate || null,
        order_deadline: pkg.orderDeadline || null,
        order_date: pkg.orderDate || null,
        expected_delivery_date: pkg.expectedDeliveryDate || null,
        actual_delivery_date: pkg.actualDeliveryDate || null,
        status: pkg.status,
        notes: pkg.notes || null,
        created_by: user?.id || null,
        pdf_url: pkg.pdfUrl || null,
      }])
      .select()
      .single();

    if (error) {
      console.error('Error adding supply package:', error);
      toast.error('Erro ao adicionar pacote de suprimento.');
      return null;
    }

    const newPkg: SupplyPackage = {
      id: data.id,
      projectId: data.project_id,
      taskId: data.task_id || undefined,
      name: data.name,
      supplier: data.supplier || undefined,
      estimatedValue: data.estimated_value || undefined,
      isCritical: data.is_critical,
      leadTimeDays: data.lead_time_days,
      quantitative: data.quantitative || undefined,
      arriveBy: data.arrive_by || undefined,
      daysBeforeOrder: data.days_before_order || undefined,
      responsible: data.responsible || undefined,
      quantitativeDoneDate: data.quantitative_done_date || undefined,
      orderDeadline: data.order_deadline || undefined,
      orderDate: data.order_date || undefined,
      expectedDeliveryDate: data.expected_delivery_date || undefined,
      actualDeliveryDate: data.actual_delivery_date || undefined,
      status: data.status as any,
      notes: data.notes || undefined,
      createdAt: data.created_at,
      pdfUrl: data.pdf_url || undefined,
      sentToPurchasing: Boolean(data.notes?.includes('[ENVIADO_COMPRAS]')),
    };

    setSupplyPackages(prev => [...prev, newPkg]);
    toast.success('Pacote cadastrado em Suprimentos!');
    await syncConstraintForSupplyPackage(newPkg);

    if (options?.autoSendToPurchasing) {
      await sendSupplyPackageToPurchasing(newPkg.id);
    }

    return newPkg;
  }, [user, syncConstraintForSupplyPackage, sendSupplyPackageToPurchasing]);

  const updateSupplyPackage = useCallback(async (pkg: SupplyPackage) => {
    const original = [...supplyPackages];
    setSupplyPackages(prev => prev.map(s => s.id === pkg.id ? pkg : s));

    const { error } = await supabase
      .from('supply_packages')
      .update({
        task_id: pkg.taskId || null,
        name: pkg.name,
        supplier: pkg.supplier || null,
        estimated_value: pkg.estimatedValue || null,
        is_critical: pkg.isCritical,
        lead_time_days: pkg.leadTimeDays,
        quantitative: pkg.quantitative || null,
        arrive_by: pkg.arriveBy || null,
        days_before_order: pkg.daysBeforeOrder || null,
        responsible: pkg.responsible || null,
        quantitative_done_date: pkg.quantitativeDoneDate || null,
        order_deadline: pkg.orderDeadline || null,
        order_date: pkg.orderDate || null,
        expected_delivery_date: pkg.expectedDeliveryDate || null,
        actual_delivery_date: pkg.actualDeliveryDate || null,
        status: pkg.status,
        notes: pkg.notes || null,
        pdf_url: pkg.pdfUrl || null,
      })
      .eq('id', pkg.id);

    if (error) {
      setSupplyPackages(original);
      console.error('Error updating supply package:', error);
      toast.error('Erro ao atualizar pacote de suprimento.');
    } else {
      toast.success('Pacote atualizado!');
      await syncConstraintForSupplyPackage(pkg);
    }
  }, [supplyPackages, syncConstraintForSupplyPackage]);

  const deleteSupplyPackage = useCallback(async (id: string) => {
    const original = [...supplyPackages];
    setSupplyPackages(prev => prev.filter(s => s.id !== id));

    const linkedConstraint = constraints.find(c => c.supplyPackageId === id);
    if (linkedConstraint) {
      setConstraints(prev => prev.filter(c => c.id !== linkedConstraint.id));
      await supabase.from('constraints').delete().eq('id', linkedConstraint.id);
    }

    const { error } = await supabase.from('supply_packages').delete().eq('id', id);
    if (error) {
      setSupplyPackages(original);
      toast.error('Erro ao excluir pacote.');
    } else {
      toast.success('Pacote removido.');
    }
  }, [supplyPackages, constraints]);

  // ============================================================
  // WORKFORCE ENTRIES CRUD
  // ============================================================

  const getWorkforceForProject = useCallback((projectId: string) =>
    workforceEntries.filter(e => e.projectId === projectId), [workforceEntries]);

  const addWorkforceEntry = useCallback(async (entry: Omit<WorkforceEntry, 'id' | 'createdAt'>): Promise<WorkforceEntry | null> => {
    const { data, error } = await supabase
      .from('workforce_entries')
      .insert([{
        project_id: entry.projectId,
        task_id: entry.taskId || null,
        month: entry.month,
        phase: entry.phase,
        activity: entry.activity || null,
        own_workers: entry.ownWorkers,
        third_party_workers: entry.thirdPartyWorkers,
        notes: entry.notes || null,
      }])
      .select()
      .single();

    if (error) {
      console.error('Error adding workforce entry:', error);
      // Handle unique constraint violation gracefully
      if ((error as any).code === '23505') {
        toast.error('Já existe um registro para esta fase/mês. Edite o existente.');
      } else {
        toast.error('Erro ao adicionar registro de efetivo.');
      }
      return null;
    }

    const newEntry: WorkforceEntry = {
      id: data.id,
      projectId: data.project_id,
      taskId: data.task_id || undefined,
      month: data.month,
      phase: data.phase,
      activity: data.activity || undefined,
      ownWorkers: data.own_workers,
      thirdPartyWorkers: data.third_party_workers,
      notes: data.notes || undefined,
      createdAt: data.created_at,
    };
    setWorkforceEntries(prev => [...prev, newEntry].sort((a, b) => a.month.localeCompare(b.month)));
    toast.success('Registro de efetivo adicionado!');
    return newEntry;
  }, [workforceEntries]);

  const updateWorkforceEntry = useCallback(async (entry: WorkforceEntry) => {
    const original = [...workforceEntries];
    setWorkforceEntries(prev => prev.map(e => e.id === entry.id ? entry : e));

    const { error } = await supabase
      .from('workforce_entries')
      .update({
        task_id: entry.taskId || null,
        month: entry.month,
        phase: entry.phase,
        activity: entry.activity || null,
        own_workers: entry.ownWorkers,
        third_party_workers: entry.thirdPartyWorkers,
        notes: entry.notes || null,
      })
      .eq('id', entry.id);

    if (error) {
      setWorkforceEntries(original);
      console.error('Error updating workforce entry:', error);
      toast.error('Erro ao atualizar registro de efetivo.');
    } else {
      toast.success('Registro atualizado!');
    }
  }, [workforceEntries]);

  const deleteWorkforceEntry = useCallback(async (id: string) => {
    const original = [...workforceEntries];
    setWorkforceEntries(prev => prev.filter(e => e.id !== id));
    const { error } = await supabase.from('workforce_entries').delete().eq('id', id);
    if (error) {
      setWorkforceEntries(original);
      toast.error('Erro ao excluir registro.');
    } else {
      toast.success('Registro removido.');
    }
  }, [workforceEntries]);

  return (
    <ProjectsContext.Provider value={{
      projects, loading, tasks, constraints, resources,
      addProject,
      updateProject,
      archiveProject,
      duplicateProject,
      deleteProject,
      getTasksForProject, addTask, updateTask, updateTasksBatch, deleteTask, reorderTasks,
      getPlansForProject, addWeeklyPlan, updateWeeklyPlan, deleteWeeklyPlan,
      getConstraintsForProject, addConstraint, updateConstraint, deleteConstraint,
      getHistoryForProject, closeWeek,
      refresh: fetchData,
      users: usersList,
      plans,
      dailyLogs,
      getDailyLogsForProject, addDailyLog, updateDailyLog, deleteDailyLog,
      paymentReceipts,
      getReceiptsForProject, addPaymentReceipt, deletePaymentReceipt,
      getResourcesForProject, addResource, updateResource, deleteResource,
      // Supply chain
      supplyPackages,
      supplies: supplyPackages,
      getSupplyPackagesForProject,
      addSupplyPackage,
      updateSupplyPackage,
      deleteSupplyPackage,
      sendSupplyPackageToPurchasing,
      // Workforce
      workforceEntries,
      getWorkforceForProject,
      addWorkforceEntry,
      updateWorkforceEntry,
      deleteWorkforceEntry,
    }}>
      {children}
    </ProjectsContext.Provider>
  );
}

