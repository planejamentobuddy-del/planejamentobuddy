import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  BudgetProject,
  BudgetStage,
  BudgetSubstage,
  BudgetItem,
  BdiConfig,
  calculateBdiRate,
  AbcItem,
  DisbursementSchedule,
} from '@/types/budget';
import { supabase } from '@/integrations/supabase/client';
import { SINAPI_DATABASE } from '@/data/sinapiDatabase';
import { toast } from 'sonner';

export interface StageSummary {
  stageId: string;
  code: string;
  title: string;
  directCost: number;
  materialCost: number;
  laborCost: number;
  equipmentCost: number;
  outsourcedCost: number;
  otherCost: number;
  sellingPrice: number;
  // Valores por m² de área construída
  directCostPerM2: number;
  materialPerM2: number;
  laborPerM2: number;
  equipmentPerM2: number;
  outsourcedPerM2: number;
  otherPerM2: number;
  sellingPerM2: number;
  percentageOfTotal: number;
}

interface BudgetContextType {
  projects: BudgetProject[];
  activeProject: BudgetProject | null;
  setActiveProjectId: (id: string) => void;
  viewMode: 'cost' | 'selling';
  setViewMode: (mode: 'cost' | 'selling') => void;
  isCloudLoaded: boolean;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';

  // Cálculos consolidados
  bdiRate: number;
  directCostTotal: number;
  materialCostTotal: number;
  laborCostTotal: number;
  equipmentCostTotal: number;
  outsourcedCostTotal: number;
  otherCostTotal: number;
  sellingPriceTotal: number;
  costPerSquareMeter: number;
  sellingPerSquareMeter: number;
  stageSummaries: StageSummary[];
  abcAnalysis: AbcItem[];

  // Ações de Projetos
  createProject: (data: Partial<BudgetProject>) => BudgetProject;
  updateProject: (id: string, data: Partial<BudgetProject>) => void;
  deleteProject: (id: string) => void;
  duplicateProject: (id: string) => void;
  getBudgetByProjectId: (projectId: string) => BudgetProject | undefined;
  getOrCreateBudgetForProject: (projectId: string, projectName: string) => BudgetProject;

  // Ações de Etapas, Subetapas e Itens
  addStage: (title: string, code?: string) => void;
  updateStage: (stageId: string, title: string, code: string) => void;
  moveStageToPosition: (stageId: string, targetPosition: number) => void;
  updateStageBdi: (stageId: string, bdi: number | undefined) => void;
  deleteStage: (stageId: string) => void;

  addSubstage: (stageId: string, title: string, code?: string) => void;
  updateSubstage: (stageId: string, substageId: string, title: string, code: string) => void;
  moveSubstageToPosition: (stageId: string, substageId: string, targetPosition: number) => void;
  updateSubstageBdi: (stageId: string, substageId: string, bdi: number | undefined) => void;
  deleteSubstage: (stageId: string, substageId: string) => void;

  addItemToSubstage: (
    stageId: string,
    substageId: string,
    item: Omit<BudgetItem, 'id' | 'stageId' | 'substageId' | 'order'>
  ) => void;
  addItemToStage: (
    stageId: string,
    item: Omit<BudgetItem, 'id' | 'stageId' | 'order'>,
    substageId?: string
  ) => void;
  updateItem: (itemId: string, updates: Partial<BudgetItem>) => void;
  moveItemToPosition: (itemId: string, targetPosition: number) => void;
  deleteItem: (itemId: string) => void;
  updateInputPriceGlobally: (match: { code?: string; description: string }, newUnitCost: number) => number;
  sortProjectIndices: () => void;

  // BDI e Cronograma
  updateBdiConfig: (config: BdiConfig) => void;
  updateDisbursementSchedule: (schedule: DisbursementSchedule) => void;
}

const STORAGE_KEY = 'buddy_orcamentos_v3';
const STORAGE_BACKUP_KEY = 'buddy_orcamentos_v3_backup_pre_cloud';
const SYNCED_IDS_KEY = 'buddy_orcamentos_synced_ids_v1';
const DELETED_IDS_KEY = 'buddy_orcamentos_deleted_ids_v1';
const ACTIVE_PROJ_KEY = 'buddy_orcamento_active_id';

const budgetsTable = () => (supabase as any).from('budgets');

function countBudgetItems(b: BudgetProject): number {
  return (b.stages || []).reduce((acc, st) => acc + getStageItems(st).length, 0);
}

function getBudgetDirectSum(b: BudgetProject): number {
  return (b.stages || []).reduce((acc, st) => {
    const items = getStageItems(st);
    return (
      acc +
      items.reduce((s, it) => s + (it.unitCostTotal || 0) * (it.quantity || 0), 0)
    );
  }, 0);
}

function readIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr.filter((v) => typeof v === 'string'));
    }
  } catch {
    // ignore
  }
  return new Set();
}

function writeIdSet(key: string, ids: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(ids)));
  } catch {
    // ignore
  }
}

function dbRowToBudget(row: any): BudgetProject {
  return {
    id: row.id,
    projectId: row.project_id || undefined,
    title: row.title || 'Orçamento sem título',
    clientName: row.client_name || '',
    location: row.location || '',
    totalArea: row.total_area != null ? Number(row.total_area) : 0,
    dateBase: row.date_base || '',
    status: (row.status || 'draft') as BudgetProject['status'],
    bdiConfig: row.bdi_config || {
      centralAdministration: 4.5,
      insuranceAndWarranty: 0.8,
      risks: 1.5,
      financialExpenses: 1.2,
      profitMargin: 9.0,
      taxes: { pis: 0.65, cofins: 3.0, iss: 3.0, cprb: 4.5 },
    },
    stages: normalizeProjectStages(Array.isArray(row.stages) ? row.stages : []),
    disbursementSchedule: row.disbursement_schedule || undefined,
    proposalMeta: row.proposal_meta || undefined,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

function budgetToDbRow(b: BudgetProject) {
  return {
    id: b.id,
    project_id: b.projectId || null,
    title: b.title || 'Orçamento sem título',
    client_name: b.clientName || '',
    location: b.location || '',
    total_area: b.totalArea ?? 0,
    date_base: b.dateBase || '',
    status: b.status || 'draft',
    bdi_config: b.bdiConfig || {},
    stages: b.stages || [],
    disbursement_schedule: b.disbursementSchedule || null,
    proposal_meta: b.proposalMeta || null,
    created_at: b.createdAt || new Date().toISOString(),
    updated_at: b.updatedAt || new Date().toISOString(),
  };
}

/**
 * Garante que todas as etapas possuam substages e numeração padronizada (Etapa 1 -> Subetapa 1.1 -> Item 1.1.1)
 */
function compareHierarchicalCodes(aCode?: string, bCode?: string, aOrder = 0, bOrder = 0): number {
  const parseParts = (c?: string) =>
    (c || '')
      .trim()
      .split('.')
      .map((p) => {
        const n = parseInt(p.replace(/\D/g, ''), 10);
        return isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
      });

  const aParts = parseParts(aCode);
  const bParts = parseParts(bCode);
  const len = Math.max(aParts.length, bParts.length);

  for (let i = 0; i < len; i++) {
    const av = aParts[i] ?? 0;
    const bv = bParts[i] ?? 0;
    if (av !== bv) return av - bv;
  }
  return aOrder - bOrder;
}

export function normalizeProjectStages(stages: BudgetStage[], forceSequential = false): BudgetStage[] {
  const isNumericIndex = (val?: string) => !!val && /^\d+(\.\d+)*$/.test(val.trim());

  return stages.map((stage, sIdx) => {
    const stageCode = !forceSequential && isNumericIndex(stage.code) ? stage.code.trim() : String(sIdx + 1);

    const normalizedSubs = (stage.substages || []).map((sub, subIdx) => {
      const subCode =
        !forceSequential && isNumericIndex(sub.code)
          ? sub.code.trim()
          : `${stageCode}.${subIdx + 1}`;
      return {
        ...sub,
        order: subIdx + 1,
        stageId: stage.id,
        code: subCode,
        items: (sub.items || []).map((it, itIdx) => ({
          ...it,
          stageId: stage.id,
          substageId: sub.id,
          order: itIdx + 1,
          code:
            !forceSequential && isNumericIndex(it.code)
              ? it.code.trim()
              : `${subCode}.${itIdx + 1}`,
          sinapiCode: it.sinapiCode || (it.code && !isNumericIndex(it.code) ? it.code : undefined),
          unitCostOther: it.unitCostOther || 0,
        })),
      };
    });

    const normalizedDirectItems = (stage.items || []).map((it, itIdx) => ({
      ...it,
      stageId: stage.id,
      order: itIdx + 1,
      code:
        !forceSequential && isNumericIndex(it.code)
          ? it.code.trim()
          : `${stageCode}.${itIdx + 1}`,
      sinapiCode: it.sinapiCode || (it.code && !isNumericIndex(it.code) ? it.code : undefined),
      unitCostOther: it.unitCostOther || 0,
    }));

    return {
      ...stage,
      order: sIdx + 1,
      code: stageCode,
      substages: normalizedSubs,
      items: normalizedDirectItems,
    };
  });
}

/**
 * Retorna todos os itens de uma etapa desdobrada (subetapas + itens diretos)
 */
export function getStageItems(stage: BudgetStage): BudgetItem[] {
  const subItems = stage.substages && stage.substages.length > 0
    ? stage.substages.flatMap((sub) => sub.items || [])
    : [];
  const directItems = stage.items || [];
  
  if (subItems.length > 0) {
    const subItemIds = new Set(subItems.map((i) => i.id));
    const extraDirect = directItems.filter((i) => !subItemIds.has(i.id));
    return [...subItems, ...extraDirect];
  }
  return directItems;
}

const INITIAL_DEMO_BUDGETS: BudgetProject[] = [
  {
    id: 'orc-demo-01',
    title: 'N&J House - Mansão Casana',
    clientName: 'N&J Empreendimentos',
    location: 'Praia do Preá, Cruz - CE',
    totalArea: 285.5,
    dateBase: '09/2026 - SINAPI Desonerado (CE)',
    status: 'draft',
    bdiConfig: {
      centralAdministration: 4.5,
      insuranceAndWarranty: 0.8,
      risks: 1.5,
      financialExpenses: 1.2,
      profitMargin: 9.0,
      taxes: {
        pis: 0.65,
        cofins: 3.0,
        iss: 3.0,
        cprb: 4.5,
      },
    },
    stages: [
      {
        id: 'stg-1',
        budgetId: 'orc-demo-01',
        order: 1,
        code: '1',
        title: 'Serviços Preliminares',
        substages: [
          {
            id: 'sub-1-1',
            stageId: 'stg-1',
            order: 1,
            code: '1.1',
            title: 'Tapumes e Fechamentos Provisórios',
            items: [
              {
                id: 'it-1',
                stageId: 'stg-1',
                substageId: 'sub-1-1',
                order: 1,
                code: '1.1.1',
                source: 'proprio',
                description: 'Tapume de telhas metálicas trapezoidais h=2,20m com montantes de madeira',
                unit: 'm²',
                quantity: 110,
                unitCostMaterial: 54.0,
                unitCostLabor: 28.5,
                unitCostEquipment: 0.0,
                unitCostOther: 0.0,
                unitCostTotal: 82.5,
                bdi: 32.6,
              },
              {
                id: 'it-2',
                stageId: 'stg-1',
                substageId: 'sub-1-1',
                order: 2,
                code: '1.1.2',
                source: 'proprio',
                description: 'Portão de correr em chapa metálica para acesso de veículos da obra',
                unit: 'und',
                quantity: 2,
                unitCostMaterial: 850.0,
                unitCostLabor: 320.0,
                unitCostEquipment: 0.0,
                unitCostOther: 50.0,
                unitCostTotal: 1220.0,
                bdi: 32.6,
              },
            ],
          },
          {
            id: 'sub-1-2',
            stageId: 'stg-1',
            order: 2,
            code: '1.2',
            title: 'Locação e Gabarito da Obra',
            items: [
              {
                id: 'it-3',
                stageId: 'stg-1',
                substageId: 'sub-1-2',
                order: 1,
                code: '1.2.1',
                source: 'sinapi',
                sinapiCode: '98460',
                description: 'Locação convencional de obra com gabarito corrido pontaletado',
                unit: 'm',
                quantity: 75,
                unitCostMaterial: 14.8,
                unitCostLabor: 16.5,
                unitCostEquipment: 0.0,
                unitCostOther: 0.0,
                unitCostTotal: 31.3,
                bdi: 32.6,
                composition: SINAPI_DATABASE.find((i) => i.code === '98460')?.composition,
              },
            ],
          },
        ],
      },
      {
        id: 'stg-2',
        budgetId: 'orc-demo-01',
        order: 2,
        code: '2',
        title: 'Movimento de Terra',
        substages: [
          {
            id: 'sub-2-1',
            stageId: 'stg-2',
            order: 1,
            code: '2.1',
            title: 'Escavação e Aterro',
            items: [
              {
                id: 'it-4',
                stageId: 'stg-2',
                substageId: 'sub-2-1',
                order: 1,
                code: '2.1.1',
                source: 'proprio',
                description: 'Escavação manual de valas para baldrames e sapatas em solo arenoso',
                unit: 'm³',
                quantity: 45,
                unitCostMaterial: 0.0,
                unitCostLabor: 48.0,
                unitCostEquipment: 0.0,
                unitCostOther: 0.0,
                unitCostTotal: 48.0,
                bdi: 30.0,
              },
              {
                id: 'it-5',
                stageId: 'stg-2',
                substageId: 'sub-2-1',
                order: 2,
                code: '2.1.2',
                source: 'proprio',
                description: 'Reaterro manual apiloado com maço de 30kg',
                unit: 'm³',
                quantity: 28,
                unitCostMaterial: 0.0,
                unitCostLabor: 32.0,
                unitCostEquipment: 0.0,
                unitCostOther: 0.0,
                unitCostTotal: 32.0,
                bdi: 30.0,
              },
            ],
          },
        ],
      },
      {
        id: 'stg-3',
        budgetId: 'orc-demo-01',
        order: 3,
        code: '3',
        title: 'Fundações e Estruturas',
        substages: [
          {
            id: 'sub-3-1',
            stageId: 'stg-3',
            order: 1,
            code: '3.1',
            title: 'Concretagem Estrutural',
            items: [
              {
                id: 'it-6',
                stageId: 'stg-3',
                substageId: 'sub-3-1',
                order: 1,
                code: '3.1.1',
                source: 'sinapi',
                sinapiCode: '94970',
                description: 'Concreto armado Fck 25MPa usinado lançado em baldrames e pilares',
                unit: 'm³',
                quantity: 58,
                unitCostMaterial: 395.0,
                unitCostLabor: 148.5,
                unitCostEquipment: 26.5,
                unitCostOther: 0.0,
                unitCostTotal: 570.0,
                bdi: 32.6,
                composition: SINAPI_DATABASE.find((i) => i.code === '94970')?.composition,
              },
            ],
          },
          {
            id: 'sub-3-2',
            stageId: 'stg-3',
            order: 2,
            code: '3.2',
            title: 'Armaduras de Aço',
            items: [
              {
                id: 'it-7',
                stageId: 'stg-3',
                substageId: 'sub-3-2',
                order: 1,
                code: '3.2.1',
                source: 'sinapi',
                sinapiCode: '92778',
                description: 'Armação de estrutura em aço CA-50 corte, dobra e amarração',
                unit: 'kg',
                quantity: 3800,
                unitCostMaterial: 8.9,
                unitCostLabor: 3.8,
                unitCostEquipment: 0.0,
                unitCostOther: 0.0,
                unitCostTotal: 12.7,
                bdi: 32.6,
                composition: SINAPI_DATABASE.find((i) => i.code === '92778')?.composition,
              },
            ],
          },
        ],
      },
    ],
    disbursementSchedule: {
      monthsCount: 6,
      monthsLabels: ['Mês 1', 'Mês 2', 'Mês 3', 'Mês 4', 'Mês 5', 'Mês 6'],
      distributions: {
        'stg-1': [70, 30, 0, 0, 0, 0],
        'stg-2': [50, 50, 0, 0, 0, 0],
        'stg-3': [20, 50, 30, 0, 0, 0],
      },
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

const DEMO_BASE = INITIAL_DEMO_BUDGETS[0];
const DEMO_STAGE_COUNT = DEMO_BASE.stages.length;
const DEMO_ITEM_COUNT = countBudgetItems(DEMO_BASE);
const DEMO_DIRECT_SUM = getBudgetDirectSum(DEMO_BASE);

function isUntouchedDemoBudget(b: BudgetProject): boolean {
  if (b.id !== DEMO_BASE.id) return false;
  if (b.title !== DEMO_BASE.title) return false;
  if (b.clientName !== DEMO_BASE.clientName) return false;
  if ((b.totalArea || 0) !== (DEMO_BASE.totalArea || 0)) return false;
  if ((b.stages || []).length !== DEMO_STAGE_COUNT) return false;
  if (countBudgetItems(b) !== DEMO_ITEM_COUNT) return false;
  if (Math.abs(getBudgetDirectSum(b) - DEMO_DIRECT_SUM) > 0.01) return false;
  if (b.proposalMeta && Object.values(b.proposalMeta).some((v) => Boolean(v))) return false;
  return true;
}

const BudgetContext = createContext<BudgetContextType | undefined>(undefined);

export function BudgetProvider({ children }: { children: React.ReactNode }) {
  const [projects, setProjects] = useState<BudgetProject[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        // Backup de segurança imutável antes da primeira sincronização com a nuvem
        if (!localStorage.getItem(STORAGE_BACKUP_KEY)) {
          try {
            localStorage.setItem(
              STORAGE_BACKUP_KEY,
              JSON.stringify({ backedUpAt: new Date().toISOString(), raw: JSON.parse(saved) })
            );
          } catch {
            // ignore backup write error
          }
        }
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((p: BudgetProject) => ({
            ...p,
            stages: normalizeProjectStages(p.stages || []),
          }));
        }
      }
    } catch (e) {
      console.error('Falha ao carregar orçamentos locais', e);
    }
    return INITIAL_DEMO_BUDGETS.map((p) => ({
      ...p,
      stages: normalizeProjectStages(p.stages),
    }));
  });

  const [activeProjectId, setActiveProjectIdState] = useState<string>(() => {
    try {
      const savedId = localStorage.getItem(ACTIVE_PROJ_KEY);
      if (savedId && projects.some((p) => p.id === savedId)) return savedId;
    } catch (e) {}
    return projects[0]?.id || '';
  });

  const [viewMode, setViewMode] = useState<'cost' | 'selling'>('selling');
  const [isCloudLoaded, setIsCloudLoaded] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');

  const projectsRef = useRef<BudgetProject[]>(projects);
  projectsRef.current = projects;

  const pendingSavesRef = useRef<Map<string, BudgetProject>>(new Map());
  const saveTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const recentLocalWriteRef = useRef<Map<string, string>>(new Map());

  // Salva um orçamento específico no Supabase
  const upsertBudgetInCloud = useCallback(async (budget: BudgetProject): Promise<boolean> => {
    try {
      setSyncStatus('syncing');
      const row = budgetToDbRow(budget);
      recentLocalWriteRef.current.set(budget.id, row.updated_at);

      const { error } = await budgetsTable().upsert(row, { onConflict: 'id' });
      if (error) {
        if (error.code === 'PGRST205' || error.code === '42P01') {
          setSyncStatus('idle');
          return false;
        }
        console.error('[useBudget] Erro ao salvar orçamento no Supabase:', error);
        setSyncStatus('error');
        return false;
      }

      const synced = readIdSet(SYNCED_IDS_KEY);
      synced.add(budget.id);
      writeIdSet(SYNCED_IDS_KEY, synced);

      const deleted = readIdSet(DELETED_IDS_KEY);
      if (deleted.has(budget.id)) {
        deleted.delete(budget.id);
        writeIdSet(DELETED_IDS_KEY, deleted);
      }

      setSyncStatus('synced');
      return true;
    } catch (e) {
      console.error('[useBudget] Falha de rede ao salvar orçamento no Supabase:', e);
      setSyncStatus('error');
      return false;
    }
  }, []);

  // Agenda salvamento com debounce curto para edições contínuas (sem lag de digitação)
  const scheduleCloudSave = useCallback(
    (budget: BudgetProject, immediate = false) => {
      pendingSavesRef.current.set(budget.id, budget);
      const existingTimer = saveTimersRef.current.get(budget.id);
      if (existingTimer) {
        clearTimeout(existingTimer);
        saveTimersRef.current.delete(budget.id);
      }

      if (immediate) {
        pendingSavesRef.current.delete(budget.id);
        void upsertBudgetInCloud(budget);
        return;
      }

      const timer = setTimeout(() => {
        saveTimersRef.current.delete(budget.id);
        const latest = pendingSavesRef.current.get(budget.id);
        pendingSavesRef.current.delete(budget.id);
        if (latest) {
          void upsertBudgetInCloud(latest);
        }
      }, 400);

      saveTimersRef.current.set(budget.id, timer);
    },
    [upsertBudgetInCloud]
  );

  // Flush de salvamentos pendentes ao sair da página
  useEffect(() => {
    const flushPending = () => {
      pendingSavesRef.current.forEach((budget, id) => {
        const t = saveTimersRef.current.get(id);
        if (t) clearTimeout(t);
        saveTimersRef.current.delete(id);
        void upsertBudgetInCloud(budget);
      });
      pendingSavesRef.current.clear();
    };
    window.addEventListener('beforeunload', flushPending);
    return () => {
      window.removeEventListener('beforeunload', flushPending);
      flushPending();
    };
  }, [upsertBudgetInCloud]);

  // Sincronização inicial segura (Anti-Perda) com o Supabase
  const syncWithCloud = useCallback(async (isInitial = false) => {
    try {
      setSyncStatus('syncing');
      const { data, error } = await budgetsTable()
        .select('*')
        .order('updated_at', { ascending: false });

      if (error) {
        if (error.code === 'PGRST205' || error.code === '42P01') {
          setSyncStatus('idle');
        } else {
          console.error('[useBudget] Erro ao carregar orçamentos do Supabase:', error);
          setSyncStatus('error');
        }
        setIsCloudLoaded(true);
        return;
      }

      const cloudList: BudgetProject[] = (data || []).map(dbRowToBudget);
      const cloudMap = new Map<string, BudgetProject>();
      cloudList.forEach((b) => cloudMap.set(b.id, b));

      const localList = projectsRef.current;
      const syncedIds = readIdSet(SYNCED_IDS_KEY);
      const deletedIds = readIdSet(DELETED_IDS_KEY);

      const mergedMap = new Map<string, BudgetProject>();
      const toUpload: BudgetProject[] = [];

      // 1. Incorpora todos os orçamentos da nuvem (exceto recém-deletados localmente pendentes)
      cloudList.forEach((cb) => {
        if (!deletedIds.has(cb.id)) {
          mergedMap.set(cb.id, cb);
        }
      });

      // 2. Mescla orçamentos locais SEM JAMAIS descartar trabalho real não sincronizado
      localList.forEach((local) => {
        if (deletedIds.has(local.id)) return;
        if (isUntouchedDemoBudget(local)) return; // Não sobrescreve nuvem com demo intocado

        const cloud = cloudMap.get(local.id);
        if (!cloud) {
          // Orçamento existe apenas no navegador local (ex: orçamento pronto do Victor!)
          // -> Preserva e sobe imediatamente para o Supabase!
          mergedMap.set(local.id, local);
          toUpload.push(local);
        } else if (!syncedIds.has(local.id)) {
          // Primeira sincronização deste navegador com um ID que já existe na nuvem
          const localItems = countBudgetItems(local);
          const cloudItems = countBudgetItems(cloud);
          const sameContent =
            local.title === cloud.title &&
            local.stages.length === cloud.stages.length &&
            localItems === cloudItems &&
            Math.abs(getBudgetDirectSum(local) - getBudgetDirectSum(cloud)) < 0.01;

          if (sameContent) {
            mergedMap.set(cloud.id, cloud);
            syncedIds.add(cloud.id);
          } else if (isUntouchedDemoBudget(cloud) || (cloudItems === 0 && localItems > 0)) {
            // Nuvem tem demo intocado ou vazio e local tem dados reais -> local vence!
            mergedMap.set(local.id, local);
            toUpload.push(local);
          } else {
            // Ambos têm dados reais distintos: mantém o da nuvem E preserva o local como cópia separada!
            const rescuedId = `${local.id}-migrado-${Date.now()}`;
            const rescued: BudgetProject = {
              ...local,
              id: rescuedId,
              title: `${local.title} (Migrado)`,
              updatedAt: new Date().toISOString(),
            };
            mergedMap.set(rescued.id, rescued);
            toUpload.push(rescued);
            syncedIds.add(cloud.id);
          }
        } else {
          // ID já sincronizado anteriormente: respeita versão mais recente
          const localTs = new Date(local.updatedAt || 0).getTime();
          const cloudTs = new Date(cloud.updatedAt || 0).getTime();
          if (pendingSavesRef.current.has(local.id) || localTs > cloudTs + 2000) {
            mergedMap.set(local.id, local);
            toUpload.push(local);
          } else {
            mergedMap.set(cloud.id, cloud);
          }
        }
      });

      // 3. Envia para o Supabase todos os orçamentos locais preservados
      let uploadedCount = 0;
      for (const b of toUpload) {
        const ok = await upsertBudgetInCloud(b);
        if (ok) {
          uploadedCount++;
          syncedIds.add(b.id);
        }
      }

      // Marca todos os da nuvem como sincronizados
      cloudList.forEach((cb) => syncedIds.add(cb.id));
      writeIdSet(SYNCED_IDS_KEY, syncedIds);

      let finalList = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
      );

      // Se ainda não há nenhum orçamento real na nuvem nem local, exibe o demo apenas em tela (sem gravar no banco)
      if (finalList.length === 0) {
        finalList = INITIAL_DEMO_BUDGETS.map((p) => ({
          ...p,
          stages: normalizeProjectStages(p.stages),
        }));
      }

      setProjects(finalList);

      // Se o orçamento ativo atual era o demo intocado e agora existem orçamentos reais na nuvem, seleciona o primeiro real
      setActiveProjectIdState((prevActive) => {
        if (finalList.some((p) => p.id === prevActive)) return prevActive;
        const nextId = finalList[0]?.id || '';
        if (nextId) {
          try {
            localStorage.setItem(ACTIVE_PROJ_KEY, nextId);
          } catch {}
        }
        return nextId;
      });

      if (isInitial && uploadedCount > 0) {
        toast.success(
          uploadedCount === 1
            ? '1 orçamento local sincronizado com a nuvem com sucesso!'
            : `${uploadedCount} orçamentos locais sincronizados com a nuvem com sucesso!`
        );
      }

      setSyncStatus('synced');
      setIsCloudLoaded(true);
    } catch (e) {
      console.error('[useBudget] Erro inesperado na sincronização com Supabase:', e);
      setSyncStatus('error');
      setIsCloudLoaded(true);
    }
  }, [upsertBudgetInCloud]);

  // Carga inicial + Assinatura Realtime (todos os usuários veem mudanças na hora!)
  useEffect(() => {
    void syncWithCloud(true);

    const channel = supabase
      .channel('public:budgets_shared_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'budgets' },
        (payload: any) => {
          if (payload.eventType === 'DELETE') {
            const deletedId = payload.old?.id;
            if (!deletedId) return;
            setProjects((prev) => {
              const next = prev.filter((p) => p.id !== deletedId);
              return next.length > 0 ? next : prev;
            });
            return;
          }

          if (payload.new) {
            const incoming = dbRowToBudget(payload.new);
            // Ignora eco da própria gravação local que acabou de ser enviada
            if (recentLocalWriteRef.current.get(incoming.id) === payload.new.updated_at) {
              return;
            }
            // Não sobrescreve se este cliente está com digitação pendente no mesmo orçamento
            if (pendingSavesRef.current.has(incoming.id)) {
              return;
            }

            const synced = readIdSet(SYNCED_IDS_KEY);
            synced.add(incoming.id);
            writeIdSet(SYNCED_IDS_KEY, synced);

            setProjects((prev) => {
              // Remove demo intocado se chegou orçamento real da nuvem
              const cleaned = prev.filter((p) => !isUntouchedDemoBudget(p) || p.id === incoming.id);
              const exists = cleaned.some((p) => p.id === incoming.id);
              if (exists) {
                return cleaned.map((p) => (p.id === incoming.id ? incoming : p));
              }
              return [incoming, ...cleaned];
            });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [syncWithCloud]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    } catch (e) {
      console.error('Falha ao salvar orçamentos locais', e);
    }
  }, [projects]);

  const setActiveProjectId = (id: string) => {
    setActiveProjectIdState(id);
    try {
      localStorage.setItem(ACTIVE_PROJ_KEY, id);
    } catch {}
  };

  const activeProject = useMemo(() => {
    return projects.find((p) => p.id === activeProjectId) || projects[0] || null;
  }, [projects, activeProjectId]);

  const bdiRate = useMemo(() => {
    if (!activeProject) return 0;
    return calculateBdiRate(activeProject.bdiConfig);
  }, [activeProject]);

  // Cálculos consolidados por Etapa e Categorias (Mão de Obra, Material, Equipamento, Terceirizados, Outros)
  const {
    directCostTotal,
    materialCostTotal,
    laborCostTotal,
    equipmentCostTotal,
    outsourcedCostTotal,
    otherCostTotal,
    sellingPriceTotal,
    stageSummaries,
  } = useMemo(() => {
    if (!activeProject) {
      return {
        directCostTotal: 0,
        materialCostTotal: 0,
        laborCostTotal: 0,
        equipmentCostTotal: 0,
        outsourcedCostTotal: 0,
        otherCostTotal: 0,
        sellingPriceTotal: 0,
        stageSummaries: [],
      };
    }

    let grandDirect = 0;
    let grandMat = 0;
    let grandLab = 0;
    let grandEq = 0;
    let grandOut = 0;
    let grandOth = 0;
    let grandSelling = 0;

    const area = activeProject.totalArea || 0;

    const rawSummaries = activeProject.stages.map((stage) => {
      let stageMat = 0;
      let stageLab = 0;
      let stageEq = 0;
      let stageOut = 0;
      let stageOth = 0;
      let stageDirect = 0;
      let stageSelling = 0;

      const items = getStageItems(stage);

      items.forEach((item) => {
        const q = item.quantity || 0;
        const itemMat = (item.unitCostMaterial || 0) * q;
        const itemLab = (item.unitCostLabor || 0) * q;
        const itemEq = (item.unitCostEquipment || 0) * q;
        const itemOut = (item.unitCostOutsourced || 0) * q;
        const itemOth = (item.unitCostOther || 0) * q;

        const calculatedUnitTotal =
          (item.unitCostMaterial || 0) +
          (item.unitCostLabor || 0) +
          (item.unitCostEquipment || 0) +
          (item.unitCostOutsourced || 0) +
          (item.unitCostOther || 0);

        const unitCostTotal = item.unitCostTotal || calculatedUnitTotal;
        const itemDirect = unitCostTotal * q;

        // BDI individual por item ou BDI global da obra
        const effectiveBdi =
          item.bdi !== undefined && item.bdi !== null && !isNaN(item.bdi)
            ? Number(item.bdi)
            : bdiRate;

        const itemSelling = itemDirect * (1 + effectiveBdi / 100);

        stageMat += itemMat;
        stageLab += itemLab;
        stageEq += itemEq;
        stageOut += itemOut;
        stageOth += itemOth;
        stageDirect += itemDirect;
        stageSelling += itemSelling;
      });

      grandDirect += stageDirect;
      grandMat += stageMat;
      grandLab += stageLab;
      grandEq += stageEq;
      grandOut += stageOut;
      grandOth += stageOth;
      grandSelling += stageSelling;

      return {
        stageId: stage.id,
        code: stage.code,
        title: stage.title,
        directCost: stageDirect,
        materialCost: stageMat,
        laborCost: stageLab,
        equipmentCost: stageEq,
        outsourcedCost: stageOut,
        otherCost: stageOth,
        sellingPrice: stageSelling,
        directCostPerM2: area > 0 ? stageDirect / area : 0,
        materialPerM2: area > 0 ? stageMat / area : 0,
        laborPerM2: area > 0 ? stageLab / area : 0,
        equipmentPerM2: area > 0 ? stageEq / area : 0,
        outsourcedPerM2: area > 0 ? stageOut / area : 0,
        otherPerM2: area > 0 ? stageOth / area : 0,
        sellingPerM2: area > 0 ? stageSelling / area : 0,
        percentageOfTotal: 0,
      };
    });

    const summaries: StageSummary[] = rawSummaries.map((s) => ({
      ...s,
      percentageOfTotal: grandDirect > 0 ? (s.directCost / grandDirect) * 100 : 0,
    }));

    return {
      directCostTotal: grandDirect,
      materialCostTotal: grandMat,
      laborCostTotal: grandLab,
      equipmentCostTotal: grandEq,
      outsourcedCostTotal: grandOut,
      otherCostTotal: grandOth,
      sellingPriceTotal: grandSelling,
      stageSummaries: summaries,
    };
  }, [activeProject, bdiRate]);

  const costPerSquareMeter = useMemo(() => {
    const area = activeProject?.totalArea || 0;
    return area > 0 ? directCostTotal / area : 0;
  }, [directCostTotal, activeProject]);

  const sellingPerSquareMeter = useMemo(() => {
    const area = activeProject?.totalArea || 0;
    return area > 0 ? sellingPriceTotal / area : 0;
  }, [sellingPriceTotal, activeProject]);

  const abcAnalysis = useMemo<AbcItem[]>(() => {
    if (!activeProject || directCostTotal === 0) return [];

    const allItems: { item: BudgetItem; totalCost: number }[] = [];
    activeProject.stages.forEach((stage) => {
      const items = getStageItems(stage);
      items.forEach((item) => {
        const total = (item.quantity || 0) * (item.unitCostTotal || 0);
        if (total > 0) {
          allItems.push({ item, totalCost: total });
        }
      });
    });

    allItems.sort((a, b) => b.totalCost - a.totalCost);

    let runningAccumulated = 0;
    return allItems.map(({ item, totalCost }) => {
      const percentage = (totalCost / directCostTotal) * 100;
      runningAccumulated += percentage;

      let category: 'A' | 'B' | 'C' = 'C';
      if (runningAccumulated <= 80 || runningAccumulated - percentage < 80) {
        category = 'A';
      } else if (runningAccumulated <= 95) {
        category = 'B';
      }

      return {
        id: item.id,
        code: item.code,
        description: item.description,
        unit: item.unit,
        quantity: item.quantity,
        unitCost: item.unitCostTotal,
        totalCost,
        percentageOfTotal: percentage,
        accumulatedPercentage: Math.min(100, runningAccumulated),
        category,
      };
    });
  }, [activeProject, directCostTotal]);

  const createProject = (data: Partial<BudgetProject>): BudgetProject => {
    const newProjId = 'orc-' + Date.now();
    const newProject: BudgetProject = {
      id: newProjId,
      projectId: data.projectId,
      title: data.title || 'Novo Orçamento de Obra',
      clientName: data.clientName || 'Cliente Exemplo',
      location: data.location || 'Fortaleza - CE',
      totalArea: data.totalArea || 150,
      dateBase: data.dateBase || 'SINAPI Desonerado (CE)',
      status: 'draft',
      bdiConfig: data.bdiConfig || {
        centralAdministration: 4.5,
        insuranceAndWarranty: 0.8,
        risks: 1.5,
        financialExpenses: 1.2,
        profitMargin: 9.0,
        taxes: { pis: 0.65, cofins: 3.0, iss: 3.0, cprb: 4.5 },
      },
      stages: normalizeProjectStages([
        {
          id: 'stg-' + Date.now(),
          budgetId: newProjId,
          order: 1,
          code: '1',
          title: 'Serviços Preliminares',
          substages: [
            {
              id: 'sub-' + Date.now(),
              stageId: 'stg-' + Date.now(),
              order: 1,
              code: '1.1',
              title: 'Tapumes e Canteiro',
              items: [],
            },
          ],
        },
      ]),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setProjects((prev) => [newProject, ...prev.filter((p) => !isUntouchedDemoBudget(p))]);
    setActiveProjectId(newProject.id);
    scheduleCloudSave(newProject, true);
    toast.success('Orçamento criado com sucesso!');
    return newProject;
  };

  const getBudgetByProjectId = (projId: string): BudgetProject | undefined => {
    const matches = projects.filter((p) => p.projectId === projId);
    if (matches.length === 0) return undefined;
    if (matches.length === 1) return matches[0];
    // Se existir mais de um orçamento para a mesma obra, prioriza sempre o que tem mais itens (ex: orçamento pronto vs vazio)
    return [...matches].sort((a, b) => countBudgetItems(b) - countBudgetItems(a))[0];
  };

  const getOrCreateBudgetForProject = (projId: string, projName: string): BudgetProject => {
    const existing = getBudgetByProjectId(projId);
    if (existing) return existing;

    const created = createProject({
      projectId: projId,
      title: `Orçamento - ${projName}`,
      clientName: 'Cliente da Obra',
    });
    return created;
  };

  const updateProject = (id: string, data: Partial<BudgetProject>) => {
    const nowIso = new Date().toISOString();
    let updatedBudget: BudgetProject | null = null;

    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const next: BudgetProject = {
          ...p,
          ...data,
          stages: data.stages ? normalizeProjectStages(data.stages) : p.stages,
          updatedAt: nowIso,
        };
        updatedBudget = next;
        return next;
      })
    );

    // Fallback seguro para React 18 automatic batching caso o updater seja adiado
    if (!updatedBudget) {
      const existing = projectsRef.current.find((p) => p.id === id);
      if (existing) {
        updatedBudget = {
          ...existing,
          ...data,
          stages: data.stages ? normalizeProjectStages(data.stages) : existing.stages,
          updatedAt: nowIso,
        };
      }
    }

    if (updatedBudget) {
      projectsRef.current = projectsRef.current.map((p) =>
        p.id === id ? updatedBudget! : p
      );
      scheduleCloudSave(updatedBudget, false);
    }
  };

  const deleteProject = (id: string) => {
    if (projects.length <= 1) {
      toast.error('Você deve manter ao menos um orçamento.');
      return;
    }

    // Cancela eventual salvamento pendente deste orçamento
    const pendingTimer = saveTimersRef.current.get(id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      saveTimersRef.current.delete(id);
    }
    pendingSavesRef.current.delete(id);

    const deleted = readIdSet(DELETED_IDS_KEY);
    deleted.add(id);
    writeIdSet(DELETED_IDS_KEY, deleted);

    const synced = readIdSet(SYNCED_IDS_KEY);
    synced.delete(id);
    writeIdSet(SYNCED_IDS_KEY, synced);

    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProjectId === id) {
      const remaining = projects.filter((p) => p.id !== id);
      if (remaining.length > 0) setActiveProjectId(remaining[0].id);
    }

    // Remove também do Supabase
    budgetsTable()
      .delete()
      .eq('id', id)
      .then(({ error }: any) => {
        if (error) {
          console.error('[useBudget] Erro ao remover orçamento no Supabase:', error);
        }
      });

    toast.success('Orçamento removido');
  };

  const duplicateProject = (id: string) => {
    const orig = projects.find((p) => p.id === id);
    if (!orig) return;

    const newId = 'orc-' + Date.now();
    const clonedStages = (orig.stages || []).map((st, i) => {
      const newStgId = `stg-${Date.now()}-${i}`;
      return {
        ...st,
        id: newStgId,
        budgetId: newId,
        substages: (st.substages || []).map((sub, j) => {
          const newSubId = `sub-${Date.now()}-${i}-${j}`;
          return {
            ...sub,
            id: newSubId,
            stageId: newStgId,
            items: (sub.items || []).map((it, k) => ({
              ...it,
              id: `it-${Date.now()}-${i}-${j}-${k}`,
              stageId: newStgId,
              substageId: newSubId,
            })),
          };
        }),
      };
    });

    const cloned: BudgetProject = {
      ...orig,
      id: newId,
      title: `${orig.title} (Cópia)`,
      stages: clonedStages,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setProjects((prev) => [cloned, ...prev]);
    setActiveProjectId(cloned.id);
    scheduleCloudSave(cloned, true);
    toast.success('Orçamento duplicado com sucesso!');
  };

  // --- AÇÕES DE ETAPA (Nível 1) ---
  const addStage = (title: string, code?: string) => {
    if (!activeProject) return;
    const stageNum = activeProject.stages.length + 1;
    const finalCode = code || String(stageNum);
    const newStageId = 'stg-' + Date.now();

    const newStage: BudgetStage = {
      id: newStageId,
      budgetId: activeProject.id,
      order: stageNum,
      code: finalCode,
      title: title.trim(),
      substages: [
        {
          id: 'sub-' + Date.now(),
          stageId: newStageId,
          order: 1,
          code: `${finalCode}.1`,
          title: 'Geral',
          items: [],
        },
      ],
    };

    updateProject(activeProject.id, {
      stages: [...activeProject.stages, newStage],
    });
    toast.success(`Etapa "${finalCode} - ${title}" adicionada`);
  };

  const moveStageToPosition = (stageId: string, targetPosition: number) => {
    if (!activeProject) return;
    const stages = [...activeProject.stages];
    const fromIdx = stages.findIndex((st) => st.id === stageId);
    if (fromIdx === -1) return;

    const toIdx = Math.max(0, Math.min(stages.length - 1, targetPosition - 1));
    if (fromIdx === toIdx) {
      updateProject(activeProject.id, { stages: normalizeProjectStages(stages, true) });
      return;
    }

    const [movedStage] = stages.splice(fromIdx, 1);
    stages.splice(toIdx, 0, movedStage);

    const renumbered = normalizeProjectStages(stages, true);
    updateProject(activeProject.id, { stages: renumbered });
    toast.success(`Etapa "${movedStage.title}" movida para a posição ${toIdx + 1} (subetapas e itens renumerados)`);
  };

  const updateStage = (stageId: string, title: string, code: string) => {
    if (!activeProject) return;
    const stages = activeProject.stages.map((st) =>
      st.id === stageId ? { ...st, title } : st
    );

    const fromIdx = stages.findIndex((st) => st.id === stageId);
    const parsedPos = parseInt((code || '').trim().split('.')[0].replace(/\D/g, ''), 10);

    if (fromIdx !== -1 && !isNaN(parsedPos) && parsedPos >= 1) {
      const toIdx = Math.max(0, Math.min(stages.length - 1, parsedPos - 1));
      const reordered = [...stages];
      const [movedStage] = reordered.splice(fromIdx, 1);
      reordered.splice(toIdx, 0, movedStage);
      updateProject(activeProject.id, { stages: normalizeProjectStages(reordered, true) });
      toast.success(
        fromIdx !== toIdx
          ? `Etapa "${title}" movida para a posição ${toIdx + 1} e sequência renumerada`
          : 'Etapa atualizada'
      );
      return;
    }

    updateProject(activeProject.id, { stages: normalizeProjectStages(stages, true) });
    toast.success('Etapa atualizada');
  };

  const updateStageBdi = (stageId: string, newBdi: number | undefined) => {
    if (!activeProject) return;
    const targetBdi = newBdi !== undefined ? newBdi : bdiRate;

    const updatedStages = activeProject.stages.map((st) => {
      if (st.id !== stageId) return st;

      const subs = st.substages || [];
      const directItems = st.items || [];

      // Se todas as subetapas/itens já estavam marcados como personalizados, aplica em todos ao mudar a etapa geral
      const anyNonCustomSub = subs.some((s) => !s.bdiCustom);
      const forceResetSubs = newBdi === undefined || (!anyNonCustomSub && subs.length > 0);

      const updatedSubs = subs.map((sub) => {
        const subIsCustom = !forceResetSubs && Boolean(sub.bdiCustom && sub.bdi !== undefined);
        const nextSubBdi = subIsCustom ? sub.bdi : newBdi;
        const effectiveSubBdi = nextSubBdi !== undefined ? nextSubBdi : targetBdi;

        const subItems = sub.items || [];
        const anyNonCustomItem = subItems.some((it) => !it.bdiCustom);
        const forceResetItems = newBdi === undefined || (!anyNonCustomItem && subItems.length > 0 && !subIsCustom);

        return {
          ...sub,
          bdi: subIsCustom ? sub.bdi : undefined,
          bdiCustom: subIsCustom,
          items: subItems.map((it) => {
            if (!forceResetItems && it.bdiCustom && it.bdi !== undefined) {
              return it;
            }
            return {
              ...it,
              bdi: effectiveSubBdi,
              bdiCustom: false,
            };
          }),
        };
      });

      const anyNonCustomDirect = directItems.some((it) => !it.bdiCustom);
      const forceResetDirect = newBdi === undefined || (!anyNonCustomDirect && directItems.length > 0);

      const updatedDirectItems = directItems.map((it) => {
        if (!forceResetDirect && it.bdiCustom && it.bdi !== undefined) {
          return it;
        }
        return {
          ...it,
          bdi: targetBdi,
          bdiCustom: false,
        };
      });

      return {
        ...st,
        bdi: newBdi,
        substages: updatedSubs,
        items: updatedDirectItems,
      };
    });

    updateProject(activeProject.id, { stages: updatedStages });
    toast.success(
      newBdi !== undefined
        ? `BDI da etapa atualizado para ${newBdi.toFixed(1)}%`
        : `BDI da etapa redefinido para o padrão da obra (${bdiRate.toFixed(1)}%)`
    );
  };

  const deleteStage = (stageId: string) => {
    if (!activeProject) return;
    const updatedStages = normalizeProjectStages(
      activeProject.stages.filter((st) => st.id !== stageId),
      true
    );
    updateProject(activeProject.id, { stages: updatedStages });
    toast.success('Etapa excluída');
  };

  // --- AÇÕES DE SUBETAPA (Nível 2) ---
  const addSubstage = (stageId: string, title: string, code?: string) => {
    if (!activeProject) return;

    const updatedStages = activeProject.stages.map((st) => {
      if (st.id !== stageId) return st;

      const currentSubs = st.substages || [];
      const subNum = currentSubs.length + 1;
      const finalCode = code || `${st.code}.${subNum}`;

      const newSub: BudgetSubstage = {
        id: 'sub-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5),
        stageId,
        order: subNum,
        code: finalCode,
        title: title.trim(),
        items: [],
      };

      return {
        ...st,
        substages: [...currentSubs, newSub],
      };
    });

    updateProject(activeProject.id, { stages: updatedStages });
    toast.success(`Subetapa "${title}" adicionada`);
  };

  const moveSubstageToPosition = (
    stageId: string,
    substageId: string,
    targetPosition: number
  ) => {
    if (!activeProject) return;

    const updatedStages = activeProject.stages.map((st) => {
      if (st.id !== stageId) return st;
      const subs = [...(st.substages || [])];
      const fromIdx = subs.findIndex((s) => s.id === substageId);
      if (fromIdx === -1) return st;

      const toIdx = Math.max(0, Math.min(subs.length - 1, targetPosition - 1));
      const [movedSub] = subs.splice(fromIdx, 1);
      subs.splice(toIdx, 0, movedSub);

      return {
        ...st,
        substages: subs,
      };
    });

    updateProject(activeProject.id, { stages: normalizeProjectStages(updatedStages, true) });
    toast.success('Sequência das subetapas e itens atualizada em ordem crescente');
  };

  const updateSubstage = (
    stageId: string,
    substageId: string,
    title: string,
    code: string
  ) => {
    if (!activeProject) return;

    const parts = (code || '').trim().split('.');
    const lastPart = parts[parts.length - 1] || '';
    const parsedPos = parseInt(lastPart.replace(/\D/g, ''), 10);

    const updatedStages = activeProject.stages.map((st) => {
      if (st.id !== stageId) return st;
      const subs = (st.substages || []).map((sub) =>
        sub.id === substageId ? { ...sub, title } : sub
      );
      const fromIdx = subs.findIndex((s) => s.id === substageId);

      if (fromIdx !== -1 && !isNaN(parsedPos) && parsedPos >= 1) {
        const toIdx = Math.max(0, Math.min(subs.length - 1, parsedPos - 1));
        const reordered = [...subs];
        const [movedSub] = reordered.splice(fromIdx, 1);
        reordered.splice(toIdx, 0, movedSub);
        return {
          ...st,
          substages: reordered,
        };
      }

      return {
        ...st,
        substages: subs,
      };
    });

    updateProject(activeProject.id, { stages: normalizeProjectStages(updatedStages, true) });
    toast.success('Subetapa atualizada e sequência renumerada');
  };

  const updateSubstageBdi = (
    stageId: string,
    substageId: string,
    newBdi: number | undefined
  ) => {
    if (!activeProject) return;

    const updatedStages = activeProject.stages.map((st) => {
      if (st.id !== stageId) return st;
      const stageEffectiveBdi = st.bdi !== undefined ? st.bdi : bdiRate;
      const targetBdi = newBdi !== undefined ? newBdi : stageEffectiveBdi;

      return {
        ...st,
        substages: (st.substages || []).map((sub) => {
          if (sub.id !== substageId) return sub;

          const subItems = sub.items || [];
          const anyNonCustomItem = subItems.some((it) => !it.bdiCustom);
          const forceResetItems = newBdi === undefined || (!anyNonCustomItem && subItems.length > 0);

          return {
            ...sub,
            bdi: newBdi,
            bdiCustom: newBdi !== undefined,
            items: subItems.map((it) => {
              if (!forceResetItems && it.bdiCustom && it.bdi !== undefined) {
                return it;
              }
              return {
                ...it,
                bdi: targetBdi,
                bdiCustom: false,
              };
            }),
          };
        }),
      };
    });

    updateProject(activeProject.id, { stages: updatedStages });
    toast.success(
      newBdi !== undefined
        ? `BDI da subetapa atualizado para ${newBdi.toFixed(1)}%`
        : 'BDI da subetapa redefinido para o BDI da etapa'
    );
  };

  const deleteSubstage = (stageId: string, substageId: string) => {
    if (!activeProject) return;

    const updatedStages = activeProject.stages.map((st) => {
      if (st.id !== stageId) return st;
      return {
        ...st,
        substages: (st.substages || []).filter((sub) => sub.id !== substageId),
      };
    });

    updateProject(activeProject.id, { stages: normalizeProjectStages(updatedStages, true) });
    toast.success('Subetapa excluída');
  };

  // --- AÇÕES DE ITENS (Nível 3) ---
  const addItemToSubstage = (
    stageId: string,
    substageId: string,
    item: Omit<BudgetItem, 'id' | 'stageId' | 'substageId' | 'order'>
  ) => {
    if (!activeProject) return;

    const updatedStages = activeProject.stages.map((st) => {
      if (st.id !== stageId) return st;

      const updatedSubs = (st.substages || []).map((sub) => {
        if (sub.id !== substageId) return sub;

        const order = (sub.items || []).length + 1;
        const totalUnit =
          (item.unitCostMaterial || 0) +
          (item.unitCostLabor || 0) +
          (item.unitCostEquipment || 0) +
          (item.unitCostOutsourced || 0) +
          (item.unitCostOther || 0);

        const autoCode = `${sub.code}.${order}`;
        const inheritedBdi =
          sub.bdi !== undefined ? sub.bdi : st.bdi !== undefined ? st.bdi : bdiRate;

        const newItem: BudgetItem = {
          ...item,
          id: 'it-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5),
          stageId,
          substageId,
          order,
          code: autoCode, sinapiCode: item.sinapiCode || (item.code && !/^\d+(\.\d+)*$/.test(item.code) ? item.code : undefined),
          unitCostTotal: item.unitCostTotal || totalUnit,
          bdi: item.bdiCustom && item.bdi !== undefined ? item.bdi : inheritedBdi,
        };

        return {
          ...sub,
          items: [...(sub.items || []), newItem],
        };
      });

      return {
        ...st,
        substages: updatedSubs,
      };
    });

    updateProject(activeProject.id, { stages: updatedStages });
    toast.success(`Item "${item.description.slice(0, 30)}..." adicionado`);
  };

  const addItemToStage = (
    stageId: string,
    item: Omit<BudgetItem, 'id' | 'stageId' | 'order'>,
    substageId?: string
  ) => {
    if (!activeProject) return;
    const stage = activeProject.stages.find((s) => s.id === stageId);
    if (!stage) return;

    // Se informou substageId e ele existe na etapa, adiciona na subetapa
    if (substageId && stage.substages?.some((s) => s.id === substageId)) {
      addItemToSubstage(stageId, substageId, item);
      return;
    }

    // Se a etapa possui subetapas e não foi especificado, usa a primeira subetapa
    if (stage.substages && stage.substages.length > 0) {
      addItemToSubstage(stageId, stage.substages[0].id, item);
      return;
    }

    // Caso a etapa não tenha subetapas, adiciona como item direto da etapa
    const currentDirectItems = stage.items || [];
    const order = currentDirectItems.length + 1;
    const totalUnit =
      (item.unitCostMaterial || 0) +
      (item.unitCostLabor || 0) +
      (item.unitCostEquipment || 0) +
      (item.unitCostOutsourced || 0) +
      (item.unitCostOther || 0);

    const autoCode = `${stage.code}.${order}`;
    const inheritedBdi = stage.bdi !== undefined ? stage.bdi : bdiRate;

    const newItem: BudgetItem = {
      ...item,
      id: 'it-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5),
      stageId,
      order,
      code: autoCode, sinapiCode: item.sinapiCode || (item.code && !/^\d+(\.\d+)*$/.test(item.code) ? item.code : undefined),
      unitCostTotal: item.unitCostTotal || totalUnit,
      bdi: item.bdiCustom && item.bdi !== undefined ? item.bdi : inheritedBdi,
    };

    const updatedStages = activeProject.stages.map((st) =>
      st.id === stageId
        ? { ...st, items: [...(st.items || []), newItem] }
        : st
    );

    updateProject(activeProject.id, { stages: updatedStages });
    toast.success(`Item "${item.description.slice(0, 30)}..." adicionado`);
  };

  const moveItemToPosition = (itemId: string, targetPosition: number) => {
    if (!activeProject) return;

    const updatedStages = activeProject.stages.map((st) => {
      // 1. Verifica itens diretos da etapa
      const directItems = [...(st.items || [])];
      const directIdx = directItems.findIndex((it) => it.id === itemId);
      if (directIdx !== -1) {
        const toIdx = Math.max(0, Math.min(directItems.length - 1, targetPosition - 1));
        const [movedItem] = directItems.splice(directIdx, 1);
        directItems.splice(toIdx, 0, movedItem);
        return { ...st, items: directItems };
      }

      // 2. Verifica itens das subetapas
      const updatedSubs = (st.substages || []).map((sub) => {
        const subItems = [...(sub.items || [])];
        const itemIdx = subItems.findIndex((it) => it.id === itemId);
        if (itemIdx === -1) return sub;

        const toIdx = Math.max(0, Math.min(subItems.length - 1, targetPosition - 1));
        const [movedItem] = subItems.splice(itemIdx, 1);
        subItems.splice(toIdx, 0, movedItem);
        return { ...sub, items: subItems };
      });

      return { ...st, substages: updatedSubs };
    });

    updateProject(activeProject.id, { stages: normalizeProjectStages(updatedStages, true) });
    toast.success('Sequência dos itens renumerada em ordem crescente');
  };

  const updateItem = (itemId: string, updates: Partial<BudgetItem>) => {
    if (!activeProject) return;

    if (updates.code !== undefined && Object.keys(updates).length === 1) {
      const parts = updates.code.trim().split('.');
      const lastPart = parts[parts.length - 1] || '';
      const parsedPos = parseInt(lastPart.replace(/\D/g, ''), 10);
      if (!isNaN(parsedPos) && parsedPos >= 1) {
        moveItemToPosition(itemId, parsedPos);
        return;
      }
    }

    const updatedStages = activeProject.stages.map((st) => {
      let changed = false;
      const stageEffectiveBdi = st.bdi !== undefined ? st.bdi : bdiRate;

      // 1. Atualiza nos itens diretos da etapa
      const updatedDirectItems = (st.items || []).map((it) => {
        if (it.id !== itemId) return it;
        changed = true;
        const merged = { ...it, ...updates };
        if ('bdi' in updates) {
          merged.bdiCustom = updates.bdi !== undefined;
          merged.bdi = updates.bdi !== undefined ? updates.bdi : stageEffectiveBdi;
        }
        const calculatedTotal =
          (merged.unitCostMaterial || 0) +
          (merged.unitCostLabor || 0) +
          (merged.unitCostEquipment || 0) +
          (merged.unitCostOutsourced || 0) +
          (merged.unitCostOther || 0);

        return {
          ...merged,
          unitCostTotal:
            updates.unitCostTotal !== undefined ? updates.unitCostTotal : calculatedTotal,
        };
      });

      // 2. Atualiza nas subetapas
      const updatedSubs = (st.substages || []).map((sub) => {
        const itemExists = (sub.items || []).some((it) => it.id === itemId);
        if (!itemExists) return sub;

        changed = true;
        const subEffectiveBdi = sub.bdi !== undefined ? sub.bdi : stageEffectiveBdi;
        const updatedItems = sub.items.map((it) => {
          if (it.id !== itemId) return it;

          const merged = { ...it, ...updates };
          if ('bdi' in updates) {
            merged.bdiCustom = updates.bdi !== undefined;
            merged.bdi = updates.bdi !== undefined ? updates.bdi : subEffectiveBdi;
          }
          const calculatedTotal =
            (merged.unitCostMaterial || 0) +
            (merged.unitCostLabor || 0) +
            (merged.unitCostEquipment || 0) +
            (merged.unitCostOutsourced || 0) +
            (merged.unitCostOther || 0);

          return {
            ...merged,
            unitCostTotal:
              updates.unitCostTotal !== undefined ? updates.unitCostTotal : calculatedTotal,
          };
        });

        return { ...sub, items: updatedItems };
      });

      if (changed) {
        return {
          ...st,
          items: updatedDirectItems,
          substages: updatedSubs,
        };
      }
      return st;
    });

    updateProject(activeProject.id, { stages: updatedStages });
  };

  const deleteItem = (itemId: string) => {
    if (!activeProject) return;

    const updatedStages = activeProject.stages.map((st) => {
      const updatedDirectItems = (st.items || []).filter((it) => it.id !== itemId);
      const updatedSubs = (st.substages || []).map((sub) => ({
        ...sub,
        items: (sub.items || []).filter((it) => it.id !== itemId),
      }));

      return {
        ...st,
        items: updatedDirectItems,
        substages: updatedSubs,
      };
    });

    updateProject(activeProject.id, { stages: normalizeProjectStages(updatedStages, true) });
    toast.success('Item removido da planilha');
  };

  const updateBdiConfig = (config: BdiConfig) => {
    if (!activeProject) return;
    updateProject(activeProject.id, { bdiConfig: config });
    toast.success('Parâmetros de BDI recalculados com sucesso');
  };

  const updateDisbursementSchedule = (schedule: DisbursementSchedule) => {
    if (!activeProject) return;
    updateProject(activeProject.id, { disbursementSchedule: schedule });
    toast.success('Cronograma de desembolso atualizado');
  };

  const updateInputPriceGlobally = (
    match: { code?: string; description: string },
    newUnitCost: number
  ): number => {
    if (!activeProject) return 0;
    const targetCode = (match.code || '').trim().toLowerCase();
    const targetDesc = (match.description || '').trim().toLowerCase();
    let updatedOccurrences = 0;

    const isSameInput = (code?: string, desc?: string) => {
      const c = (code || '').trim().toLowerCase();
      const d = (desc || '').trim().toLowerCase();
      if (targetDesc && d && d === targetDesc) return true;
      if (targetCode && c && c === targetCode) return true;
      return false;
    };

    const recalcItem = (it: BudgetItem): BudgetItem => {
      if (it.composition && it.composition.length > 0) {
        let changed = false;
        const newComp = it.composition.map((comp) => {
          if (isSameInput(comp.code, comp.description)) {
            changed = true;
            updatedOccurrences++;
            return { ...comp, unitCost: newUnitCost };
          }
          return comp;
        });

        if (!changed) return it;

        let mat = 0;
        let lab = 0;
        let eq = 0;
        let out = 0;
        newComp.forEach((c) => {
          const sub = (c.coefficient || 0) * (c.unitCost || 0);
          if (c.type === 'labor') lab += sub;
          else if (c.type === 'equipment') eq += sub;
          else if (c.type === 'outsourced') out += sub;
          else mat += sub;
        });
        const oth = it.unitCostOther || 0;
        const total = Number((mat + lab + eq + out + oth).toFixed(2));

        return {
          ...it,
          composition: newComp,
          unitCostMaterial: Number(mat.toFixed(2)),
          unitCostLabor: Number(lab.toFixed(2)),
          unitCostEquipment: Number(eq.toFixed(2)),
          unitCostOutsourced: Number(out.toFixed(2)),
          unitCostTotal: total,
        };
      }

      if (isSameInput(it.sinapiCode || it.code, it.description)) {
        updatedOccurrences++;
        const isLab = (it.unitCostLabor || 0) > 0 && (it.unitCostMaterial || 0) === 0;
        const isEq = (it.unitCostEquipment || 0) > 0 && (it.unitCostMaterial || 0) === 0;
        return {
          ...it,
          unitCostMaterial: !isLab && !isEq ? newUnitCost : 0,
          unitCostLabor: isLab ? newUnitCost : 0,
          unitCostEquipment: isEq ? newUnitCost : 0,
          unitCostTotal: newUnitCost,
        };
      }

      return it;
    };

    const updatedStages = activeProject.stages.map((st) => ({
      ...st,
      items: (st.items || []).map(recalcItem),
      substages: (st.substages || []).map((sub) => ({
        ...sub,
        items: (sub.items || []).map(recalcItem),
      })),
    }));

    if (updatedOccurrences > 0) {
      updateProject(activeProject.id, { stages: updatedStages });
      toast.success(
        `Insumo "${match.description}" atualizado para R$ ${newUnitCost.toFixed(2).replace('.', ',')} em ${updatedOccurrences} ocorrência(s) do orçamento!`
      );
    } else {
      toast.info('Nenhuma ocorrência encontrada para este insumo.');
    }

    return updatedOccurrences;
  };

  const sortProjectIndices = () => {
    if (!activeProject) return;

    const sortedStages = [...activeProject.stages]
      .sort((a, b) => compareHierarchicalCodes(a.code, b.code, a.order, b.order))
      .map((stage) => ({
        ...stage,
        substages: [...(stage.substages || [])]
          .sort((a, b) => compareHierarchicalCodes(a.code, b.code, a.order, b.order))
          .map((sub) => ({
            ...sub,
            items: [...(sub.items || [])].sort((a, b) =>
              compareHierarchicalCodes(a.code, b.code, a.order, b.order)
            ),
          })),
        items: [...(stage.items || [])].sort((a, b) =>
          compareHierarchicalCodes(a.code, b.code, a.order, b.order)
        ),
      }));

    const renumbered = normalizeProjectStages(sortedStages, true);
    updateProject(activeProject.id, { stages: renumbered });
    toast.success('Índices de etapas, subetapas e itens ordenados e renumerados (1 -> 1.1 -> 1.1.1)!');
  };

  return (
    <BudgetContext.Provider
      value={{
        projects,
        activeProject,
        setActiveProjectId,
        viewMode,
        setViewMode,
        isCloudLoaded,
        syncStatus,
        bdiRate,
        directCostTotal,
        materialCostTotal,
        laborCostTotal,
        equipmentCostTotal,
        outsourcedCostTotal,
        otherCostTotal,
        sellingPriceTotal,
        costPerSquareMeter,
        sellingPerSquareMeter,
        stageSummaries,
        abcAnalysis,
        createProject,
        updateProject,
        deleteProject,
        duplicateProject,
        getBudgetByProjectId,
        getOrCreateBudgetForProject,
        addStage,
        updateStage,
        moveStageToPosition,
        updateStageBdi,
        deleteStage,
        addSubstage,
        updateSubstage,
        moveSubstageToPosition,
        updateSubstageBdi,
        deleteSubstage,
        addItemToSubstage,
        addItemToStage,
        updateItem,
        moveItemToPosition,
        deleteItem,
        updateInputPriceGlobally,
        sortProjectIndices,
        updateBdiConfig,
        updateDisbursementSchedule,
      }}
    >
      {children}
    </BudgetContext.Provider>
  );
}

export function useBudget() {
  const context = useContext(BudgetContext);
  if (!context) {
    throw new Error('useBudget deve ser usado dentro de BudgetProvider');
  }
  return context;
}
