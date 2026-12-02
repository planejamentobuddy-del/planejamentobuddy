import React, { useState, useEffect } from 'react';
import { useBudget } from '@/hooks/useBudget';
import { BudgetItem, BudgetSubstage, BudgetStage } from '@/types/budget';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Plus,
  Trash2,
  Layers,
  ChevronDown,
  ChevronRight,
  Search,
  FolderPlus,
  RotateCcw,
  Sparkles,
  Pencil,
  Check,
  X,
  RefreshCw,
  ArrowDown10,
  ArrowUp,
  ArrowDown,
  GripVertical,
} from 'lucide-react';
import { CompositionDetailModal } from './CompositionDetailModal';
import { GlobalInputPriceModal } from './GlobalInputPriceModal';
import { AreaBreakdownTable } from './AreaBreakdownTable';

function formatCurrency(val: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
}

function formatNumber(val: number, dec: number = 2): string {
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(val);
}

function formatPercent(val: number, dec: number = 2): string {
  return `${val.toFixed(dec)}%`;
}

/**
 * Badge editável inline para digitar o número da Etapa (1, 2...) ou Subetapa (1.1, 1.2...)
 * e reordenar automaticamente em ordem crescente
 */
function SequenceBadgeInput({
  code,
  onCommitPosition,
  variant = 'stage',
  title,
}: {
  code: string;
  onCommitPosition: (targetPos: number) => void;
  variant?: 'stage' | 'substage';
  title: string;
}) {
  const [val, setVal] = useState(code);

  useEffect(() => {
    setVal(code);
  }, [code]);

  const handleCommit = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === code) {
      setVal(code);
      return;
    }
    const parts = trimmed.split('.');
    const targetStr = variant === 'stage' ? parts[0] : parts[parts.length - 1];
    const parsed = parseInt((targetStr || '').replace(/\D/g, ''), 10);
    if (!isNaN(parsed) && parsed >= 1) {
      onCommitPosition(parsed);
    } else {
      setVal(code);
    }
  };

  return (
    <input
      type="text"
      value={val}
      onClick={(e) => {
        e.stopPropagation();
        e.currentTarget.select();
      }}
      onChange={(e) => setVal(e.target.value)}
      onBlur={(e) => handleCommit(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          handleCommit(e.currentTarget.value);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setVal(code);
          e.currentTarget.blur();
        }
      }}
      title={title}
      className={
        variant === 'stage'
          ? 'font-mono font-black text-xs bg-primary text-white px-1.5 py-0.5 rounded-lg shadow-sm w-10 text-center focus:outline-none focus:ring-2 focus:ring-amber-400 cursor-text'
          : 'font-mono font-bold text-[11px] bg-sky-500/15 text-sky-700 dark:text-sky-300 px-1 py-0.5 rounded border border-sky-500/30 w-11 text-center focus:outline-none focus:ring-2 focus:ring-sky-500 cursor-text'
      }
    />
  );
}

/**
 * Controle inline de BDI (%) para Etapa ou Subetapa
 */
function GroupBdiInputCell({
  value,
  fallbackBdi,
  isCustom,
  onUpdateBdi,
  tooltip,
  resetTitle,
}: {
  value: number | undefined;
  fallbackBdi: number;
  isCustom: boolean;
  onUpdateBdi: (newBdi: number | undefined) => void;
  tooltip: string;
  resetTitle: string;
}) {
  const effectiveVal = value !== undefined && value !== null ? Number(value) : fallbackBdi;
  const [val, setVal] = useState<string>(effectiveVal.toString());

  useEffect(() => {
    setVal(effectiveVal.toString());
  }, [value, fallbackBdi, effectiveVal]);

  const handleCommit = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      onUpdateBdi(undefined);
      setVal(fallbackBdi.toString());
      return;
    }

    const parsed = parseFloat(trimmed.replace(',', '.'));
    if (!isNaN(parsed) && parsed >= 0) {
      if (Math.abs(parsed - effectiveVal) > 0.0001 || (!isCustom && Math.abs(parsed - fallbackBdi) > 0.0001)) {
        onUpdateBdi(parsed);
      } else {
        setVal(effectiveVal.toString());
      }
    } else {
      setVal(effectiveVal.toString());
    }
  };

  return (
    <div className="flex items-center gap-1 group/gbdi" onClick={(e) => e.stopPropagation()}>
      <div className="relative flex items-center">
        <input
          type="number"
          step="0.1"
          min="0"
          max="300"
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onBlur={(e) => handleCommit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              handleCommit(e.currentTarget.value);
              e.currentTarget.blur();
            }
          }}
          className={`h-6 w-14 text-right text-xs font-mono font-bold px-1.5 py-0.5 rounded border transition-all ${
            isCustom
              ? 'border-amber-500/80 bg-amber-500/15 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/30'
              : 'border-border/70 bg-background text-foreground hover:border-primary/50 focus:border-primary focus:ring-1 focus:ring-primary'
          }`}
          title={tooltip}
        />
        <span className="text-[10px] font-mono font-bold text-muted-foreground ml-0.5 select-none">
          %
        </span>
      </div>

      {isCustom && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onUpdateBdi(undefined);
            setVal(fallbackBdi.toString());
          }}
          className="text-muted-foreground hover:text-amber-600 p-0.5"
          title={resetTitle}
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}

/**
 * Célula de edição inline do BDI (%) do item
 */
function BdiInputCell({
  item,
  globalBdi,
  onUpdateBdi,
}: {
  item: BudgetItem;
  globalBdi: number;
  onUpdateBdi: (itemId: string, newBdi: number | undefined) => void;
}) {
  const hasItemBdi = item.bdi !== undefined && item.bdi !== null;
  const effectiveVal = hasItemBdi ? Number(item.bdi) : globalBdi;
  const isCustom = Boolean(item.bdiCustom) || (hasItemBdi && Math.abs(Number(item.bdi) - globalBdi) > 0.001);
  const [val, setVal] = useState<string>(effectiveVal.toString());

  useEffect(() => {
    setVal(effectiveVal.toString());
  }, [item.bdi, globalBdi, effectiveVal]);

  const handleCommit = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      // Reverter para BDI da subetapa/etapa/obra
      onUpdateBdi(item.id, undefined);
      setVal(globalBdi.toString());
      return;
    }

    const parsed = parseFloat(trimmed.replace(',', '.'));
    if (!isNaN(parsed) && parsed >= 0) {
      if (Math.abs(parsed - effectiveVal) > 0.0001) {
        onUpdateBdi(item.id, parsed);
      } else {
        setVal(effectiveVal.toString());
      }
    } else {
      setVal(effectiveVal.toString());
    }
  };

  const handleResetToGlobal = (e: React.MouseEvent) => {
    e.stopPropagation();
    onUpdateBdi(item.id, undefined);
    setVal(globalBdi.toString());
  };

  return (
    <div className="flex items-center justify-end gap-1 group/bdi">
      <div className="relative flex items-center">
        <input
          type="number"
          step="0.1"
          min="0"
          max="300"
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onBlur={(e) => handleCommit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              handleCommit(e.currentTarget.value);
              e.currentTarget.blur();
            }
          }}
          className={`h-7 w-16 text-right text-xs font-mono font-bold px-1.5 py-0.5 rounded border transition-all ${
            isCustom
              ? 'border-amber-500/80 bg-amber-500/15 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/30'
              : 'border-border/70 bg-background text-foreground hover:border-primary/50 focus:border-primary focus:ring-1 focus:ring-primary'
          }`}
          title={
            isCustom
              ? `BDI individual de ${val}%. Padrão da obra é ${globalBdi.toFixed(1)}%.`
              : `Usando BDI padrão da obra (${globalBdi.toFixed(1)}%). Digite para personalizar.`
          }
        />
        <span className="text-[11px] font-mono font-bold text-muted-foreground ml-1 select-none">
          %
        </span>
      </div>

      {isCustom && (
        <button
          type="button"
          onClick={handleResetToGlobal}
          className="opacity-0 group-hover/bdi:opacity-100 transition-opacity text-muted-foreground hover:text-amber-600 p-0.5"
          title={`Redefinir para o BDI geral da obra (${globalBdi.toFixed(1)}%)`}
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}

/**
 * Célula de edição inline da Quantidade do item
 */
function QuantityInputCell({
  item,
  onUpdateQty,
}: {
  item: BudgetItem;
  onUpdateQty: (itemId: string, newQty: number) => void;
}) {
  const [val, setVal] = useState<string>(String(item.quantity || 0));

  useEffect(() => {
    setVal(String(item.quantity || 0));
  }, [item.quantity]);

  const handleCommit = (raw: string) => {
    const parsed = parseFloat(raw.replace(',', '.'));
    if (!isNaN(parsed) && parsed >= 0) {
      onUpdateQty(item.id, parsed);
    } else {
      setVal(String(item.quantity || 0));
    }
  };

  return (
    <div className="flex items-center justify-end">
      <input
        type="number"
        step="0.01"
        min="0"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onBlur={(e) => handleCommit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            handleCommit(e.currentTarget.value);
            e.currentTarget.blur();
          }
        }}
        className="h-7 w-16 text-right text-xs font-mono font-semibold px-1.5 py-0.5 rounded border border-border/70 bg-background text-foreground hover:border-primary/50 focus:border-primary focus:ring-1 focus:ring-primary"
        title="Quantidade do serviço"
      />
    </div>
  );
}

/**
 * Campo de edição inline de Observação do Item (ex: Bloco A e B, etc)
 */
function ItemNotesInput({
  item,
  onUpdateNotes,
}: {
  item: BudgetItem;
  onUpdateNotes: (itemId: string, notes: string) => void;
}) {
  const [val, setVal] = useState(item.notes || '');

  useEffect(() => {
    setVal(item.notes || '');
  }, [item.notes]);

  const handleBlur = () => {
    if (val !== (item.notes || '')) {
      onUpdateNotes(item.id, val.trim());
    }
  };

  return (
    <div className="mt-1.5 w-full">
      <input
        type="text"
        placeholder="Adicionar observação sobre o item..."
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onBlur={handleBlur}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            handleBlur();
            e.currentTarget.blur();
          }
        }}
        className={`w-full h-6 text-[11px] px-2 py-0.5 rounded border transition-colors ${
          val
            ? 'border-border/80 bg-background text-foreground font-medium shadow-2xs'
            : 'border-dashed border-border/60 bg-muted/20 text-muted-foreground/70 hover:border-border hover:bg-background'
        } focus:border-primary focus:bg-background focus:text-foreground focus:ring-1 focus:ring-primary focus:outline-none`}
        title="Observação técnica ou especificação deste serviço (ex: BLOCOS A e B)"
      />
    </div>
  );
}

/**
 * Linha de Item Orçamentário com a coluna de BDI (%) individual e campo de Observação
 */
function BudgetItemRow({
  item,
  fallbackCode,
  viewMode,
  globalBdi,
  onOpenComposition,
  onDelete,
  onUpdateBdi,
  onUpdateQty,
  onUpdateNotes,
  onUpdateCode,
}: {
  item: BudgetItem;
  fallbackCode: string;
  viewMode: 'cost' | 'selling';
  globalBdi: number;
  onOpenComposition: (item: BudgetItem) => void;
  onDelete: (itemId: string) => void;
  onUpdateBdi: (itemId: string, newBdi: number | undefined) => void;
  onUpdateQty: (itemId: string, newQty: number) => void;
  onUpdateNotes: (itemId: string, notes: string) => void;
  onUpdateCode: (itemId: string, code: string) => void;
}) {
  const itemEffectiveBdi = item.bdi !== undefined ? Number(item.bdi) : globalBdi;
  const unitCost = item.unitCostTotal || 0;
  const unitSelling = unitCost * (1 + itemEffectiveBdi / 100);
  const itemTotal = (viewMode === 'selling' ? unitSelling : unitCost) * (item.quantity || 0);
  const resolvedCode = /^\d+(\.\d+)*$/.test((item.code || '').trim()) ? item.code : fallbackCode;
  const [codeVal, setCodeVal] = useState(resolvedCode);

  useEffect(() => {
    setCodeVal(resolvedCode);
  }, [resolvedCode]);

  const commitCode = () => {
    const trimmed = codeVal.trim();
    if (trimmed && trimmed !== item.code) {
      onUpdateCode(item.id, trimmed);
    } else {
      setCodeVal(resolvedCode);
    }
  };

  return (
    <div className="p-3 sm:px-3 sm:py-2.5 hover:bg-muted/30 transition-colors flex flex-col lg:grid lg:grid-cols-12 items-start lg:items-center gap-2 text-xs">
      {/* 1. Item Code (1.1.1, 1.1.2...) */}
      <div className="lg:col-span-1 flex flex-col items-start gap-0.5 font-mono text-[11px] text-muted-foreground">
        <input
          type="text"
          value={codeVal}
          onChange={(e) => setCodeVal(e.target.value)}
          onBlur={commitCode}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitCode();
              e.currentTarget.blur();
            }
          }}
          className="font-bold text-foreground bg-transparent border border-transparent hover:border-border/80 focus:border-primary focus:bg-background rounded px-1 py-0.5 w-14 text-[11px] font-mono focus:outline-none"
          title="Índice do item (ex: 1.1.1). Clique para editar e depois use 'Ordenar índices'."
        />
        <span className="text-[8px] px-1 py-0 rounded font-semibold border bg-primary/10 text-primary border-primary/20 ml-1">
          {item.source === 'sinapi'
            ? 'SINAPI'
            : item.source === 'catalogo'
            ? 'Comp.'
            : 'PROP'}
        </span>
      </div>

      {/* 2. Descrição do Serviço + Campo de Observação */}
      <div className="lg:col-span-4 pr-2 flex flex-col justify-center">
        <p className="font-medium text-foreground text-xs leading-snug">
          {item.description}
        </p>
        {item.composition && item.composition.length > 0 ? (
          <button
            type="button"
            onClick={() => onOpenComposition(item)}
            className="inline-flex items-center gap-1 text-[10px] text-primary hover:underline mt-0.5 font-medium w-fit"
          >
            <Layers className="w-3 h-3" /> Editar Composição CPU ({item.composition.length} insumos)
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onOpenComposition(item)}
            className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-primary hover:underline mt-0.5 font-medium w-fit opacity-70 group-hover/item:opacity-100 transition-opacity"
          >
            <Layers className="w-3 h-3" /> + Composição CPU (adicionar insumos)
          </button>
        )}

        {/* CAMPO DE OBSERVAÇÃO DO ITEM (CONFORME MOCKUP) */}
        <ItemNotesInput item={item} onUpdateNotes={onUpdateNotes} />
      </div>

      {/* 3. Unidade */}
      <div className="lg:col-span-1 text-left lg:text-center text-muted-foreground font-mono">
        <span className="lg:hidden text-[10px] text-muted-foreground mr-1">Un:</span>
        {item.unit}
      </div>

      {/* 4. Quantidade (Editável Direto no Input) */}
      <div className="lg:col-span-1 text-left lg:text-right font-medium">
        <span className="lg:hidden text-[10px] text-muted-foreground mr-1">Qtd:</span>
        <QuantityInputCell item={item} onUpdateQty={onUpdateQty} />
      </div>

      {/* 5. Custo Unitário Direto */}
      <div className="lg:col-span-1 text-left lg:text-right text-muted-foreground font-mono">
        <span className="lg:hidden text-[10px] text-muted-foreground mr-1">Custo:</span>
        {formatCurrency(unitCost)}
      </div>

      {/* 6. COLUNA DE BDI (%) INDIVIDUAL (EDITÁVEL DIRETAMENTE) */}
      <div className="lg:col-span-1 text-left lg:text-right">
        <span className="lg:hidden text-[10px] text-muted-foreground mr-1">BDI:</span>
        <BdiInputCell
          item={item}
          globalBdi={globalBdi}
          onUpdateBdi={onUpdateBdi}
        />
      </div>

      {/* 7. Unitário com BDI */}
      <div className="lg:col-span-1 text-left lg:text-right text-foreground font-mono font-medium">
        <span className="lg:hidden text-[10px] text-muted-foreground mr-1">Unit. c/ BDI:</span>
        {formatCurrency(unitSelling)}
      </div>

      {/* 8. Total */}
      <div className="lg:col-span-1 text-left lg:text-right font-bold text-foreground font-mono">
        <span className="lg:hidden text-[10px] text-muted-foreground mr-1">Total:</span>
        {formatCurrency(itemTotal)}
      </div>

      {/* 9. Ações */}
      <div className="lg:col-span-1 flex items-center justify-end gap-1 w-full lg:w-auto pt-1 lg:pt-0">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onOpenComposition(item)}
          className="h-7 w-7 text-muted-foreground hover:text-primary"
          title="Abrir / Editar Composição CPU (adicionar insumos)"
        >
          <Layers className="w-3.5 h-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onDelete(item.id)}
          className="h-7 w-7 text-muted-foreground hover:text-destructive"
          title="Remover Item"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
}

/**
 * Tabela de Itens com Cabeçalho e Coluna de BDI (%) Destacada
 */
function BudgetItemTable({
  items,
  parentCode,
  emptyMessage,
  onAddItem,
  addItemLabel,
  viewMode,
  globalBdi,
  onOpenComposition,
  onDelete,
  onUpdateBdi,
  onUpdateQty,
  onUpdateNotes,
  onUpdateCode,
}: {
  items: BudgetItem[];
  parentCode: string;
  emptyMessage: string;
  onAddItem: () => void;
  addItemLabel: string;
  viewMode: 'cost' | 'selling';
  globalBdi: number;
  onOpenComposition: (item: BudgetItem) => void;
  onDelete: (itemId: string) => void;
  onUpdateBdi: (itemId: string, newBdi: number | undefined) => void;
  onUpdateQty: (itemId: string, newQty: number) => void;
  onUpdateNotes: (itemId: string, notes: string) => void;
  onUpdateCode: (itemId: string, code: string) => void;
}) {
  const safeItems = items || [];

  return (
    <div className="divide-y divide-border/60">
      {/* Cabeçalho da tabela com Coluna de BDI clara e explícita */}
      <div className="grid grid-cols-12 bg-muted/25 px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground border-b hidden lg:grid select-none">
        <span className="col-span-1">Item</span>
        <span className="col-span-4">Descrição do Serviço</span>
        <span className="col-span-1 text-center">Unid</span>
        <span className="col-span-1 text-right">Qtd</span>
        <span className="col-span-1 text-right">Custo Unit.</span>
        <span className="col-span-1 text-right text-amber-600 dark:text-amber-400 font-extrabold flex items-center justify-end gap-0.5">
          <span>BDI (%)</span>
        </span>
        <span className="col-span-1 text-right">Unit. c/ BDI</span>
        <span className="col-span-1 text-right">Total</span>
        <span className="col-span-1 text-right">Ações</span>
      </div>

      {safeItems.length === 0 ? (
        <div className="p-5 text-center text-xs text-muted-foreground">
          {emptyMessage}{' '}
          <button
            type="button"
            onClick={onAddItem}
            className="text-primary underline font-medium ml-1 cursor-pointer hover:text-primary/80"
          >
            {addItemLabel}
          </button>
        </div>
      ) : (
        safeItems.map((item, idx) => (
          <BudgetItemRow
            key={item.id}
            item={item}
            fallbackCode={`${parentCode}.${idx + 1}`}
            viewMode={viewMode}
            globalBdi={globalBdi}
            onOpenComposition={onOpenComposition}
            onDelete={onDelete}
            onUpdateBdi={onUpdateBdi}
            onUpdateQty={onUpdateQty}
            onUpdateNotes={onUpdateNotes}
            onUpdateCode={onUpdateCode}
          />
        ))
      )}
    </div>
  );
}

interface BudgetSpreadsheetProps {
  onOpenSinapiModal: (stageId: string, substageId?: string) => void;
}

export function BudgetSpreadsheet({ onOpenSinapiModal }: BudgetSpreadsheetProps) {
  const {
    activeProject,
    viewMode,
    bdiRate,
    stageSummaries,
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
    updateItem,
    deleteItem,
    sortProjectIndices,
  } = useBudget();

  // Expansão de Etapas (Nível 1)
  const [expandedStages, setExpandedStages] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    activeProject?.stages.forEach((s) => (init[s.id] = true));
    return init;
  });

  // Expansão de Subetapas (Nível 2)
  const [expandedSubstages, setExpandedSubstages] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    activeProject?.stages.forEach((s) => {
      s.substages?.forEach((sub) => {
        init[sub.id] = true;
      });
    });
    return init;
  });

  const [searchFilter, setSearchFilter] = useState('');
  const [selectedCompositionItem, setSelectedCompositionItem] = useState<BudgetItem | null>(null);
  const [isCompModalOpen, setIsCompModalOpen] = useState(false);
  const [isGlobalInputModalOpen, setIsGlobalInputModalOpen] = useState(false);

  // Criação de Nova Etapa (Nível 1)
  const [isAddingStage, setIsAddingStage] = useState(false);
  const [newStageTitle, setNewStageTitle] = useState('');

  // Criação de Nova Subetapa (Nível 2)
  const [addingSubstageForStageId, setAddingSubstageForStageId] = useState<string | null>(null);
  const [newSubstageTitle, setNewSubstageTitle] = useState('');

  // Edição (renomear) Etapa e Subetapa
  const [editingStageId, setEditingStageId] = useState<string | null>(null);
  const [editingStageCode, setEditingStageCode] = useState('');
  const [editingStageTitle, setEditingStageTitle] = useState('');
  const [editingSubstageId, setEditingSubstageId] = useState<string | null>(null);
  const [editingSubstageCode, setEditingSubstageCode] = useState('');
  const [editingSubstageTitle, setEditingSubstageTitle] = useState('');

  // Drag-and-drop de Etapas e Subetapas
  const [draggedStageId, setDraggedStageId] = useState<string | null>(null);
  const [dragOverStageId, setDragOverStageId] = useState<string | null>(null);
  const [draggedSubstage, setDraggedSubstage] = useState<{ stageId: string; substageId: string } | null>(null);
  const [dragOverSubstageId, setDragOverSubstageId] = useState<string | null>(null);

  const toggleStage = (stageId: string) => {
    setExpandedStages((prev) => ({ ...prev, [stageId]: !prev[stageId] }));
  };

  const toggleSubstage = (substageId: string) => {
    setExpandedSubstages((prev) => ({ ...prev, [substageId]: !prev[substageId] }));
  };

  const handleUpdateItemBdi = (itemId: string, newBdi: number | undefined) => {
    updateItem(itemId, { bdi: newBdi });
  };

  const handleUpdateItemQty = (itemId: string, newQty: number) => {
    updateItem(itemId, { quantity: newQty });
  };

  const handleUpdateItemNotes = (itemId: string, notes: string) => {
    updateItem(itemId, { notes });
  };

  const handleUpdateItemCode = (itemId: string, code: string) => {
    updateItem(itemId, { code });
  };

  const handleCreateStage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStageTitle.trim()) return;
    addStage(newStageTitle.trim());
    setNewStageTitle('');
    setIsAddingStage(false);
  };

  const handleCreateSubstage = (stageId: string, e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubstageTitle.trim()) return;
    addSubstage(stageId, newSubstageTitle.trim());
    setNewSubstageTitle('');
    setAddingSubstageForStageId(null);
  };

  if (!activeProject) {
    return (
      <div className="p-12 text-center text-muted-foreground">
        Nenhum orçamento selecionado.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* BARRA SUPERIOR DE PESQUISA E AÇÕES */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-card p-3 rounded-2xl border shadow-sm">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={sortProjectIndices}
            className="h-9 rounded-xl text-xs flex items-center gap-1.5 font-semibold text-primary border-primary/30 hover:bg-primary/10 shrink-0"
            title="Ordenar índices do menor para o maior (etapas 1, 2... subetapas 1.1, 1.2... e itens 1.1.1, 1.1.2...)"
          >
            <ArrowDown10 className="w-4 h-4 text-primary" />
            Ordenar índices
          </Button>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-muted-foreground" />
            <Input
              placeholder="Filtrar serviços por nome, código..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              className="pl-9 h-9 rounded-xl text-xs"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsGlobalInputModalOpen(true)}
            className="h-9 rounded-xl text-xs flex items-center gap-1.5 font-semibold text-foreground border-border/80 hover:bg-muted/60"
            title="Atualizar o valor de um insumo (ex: Pedreiro) em todas as ocorrências do orçamento"
          >
            <RefreshCw className="w-3.5 h-3.5 text-primary" />
            Atualizar Insumo no Orçamento
          </Button>
          {isAddingStage ? (
            <form onSubmit={handleCreateStage} className="flex items-center gap-2">
              <Input
                placeholder="Nome da Nova Etapa (ex: Alvenaria)..."
                value={newStageTitle}
                onChange={(e) => setNewStageTitle(e.target.value)}
                className="h-9 text-xs rounded-xl w-56 sm:w-64"
                autoFocus
              />
              <Button type="submit" size="sm" className="h-9 rounded-xl text-xs">
                Salvar
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsAddingStage(false)}
                className="h-9 rounded-xl text-xs"
              >
                Cancelar
              </Button>
            </form>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsAddingStage(true)}
              className="h-9 rounded-xl text-xs flex items-center gap-1.5 font-semibold text-primary border-primary/30 hover:bg-primary/5"
            >
              <FolderPlus className="w-3.5 h-3.5 text-primary" />
              + Nova Etapa
            </Button>
          )}
        </div>
      </div>

      {/* LISTA HIERÁRQUICA: ETAPAS -> (SUBETAPAS / ITENS) */}
      <div className="space-y-4">
        {activeProject.stages.map((stage, stageIdx) => {
          const summary = stageSummaries.find((s) => s.stageId === stage.id);
          const isStageExpanded = expandedStages[stage.id] !== false;

          // Contagem total de itens na etapa (subetapas + itens diretos)
          const subItemsAll = stage.substages?.flatMap((s) => s.items || []) || [];
          const directItemsAll = stage.items || [];
          const allStageItems = [...subItemsAll, ...directItemsAll];

          // Filtro de pesquisa
          const q = searchFilter.toLowerCase();
          const hasMatchingItems =
            !q ||
            stage.title.toLowerCase().includes(q) ||
            stage.code.toLowerCase().includes(q) ||
            allStageItems.some(
              (it) =>
                it.description.toLowerCase().includes(q) ||
                it.code.toLowerCase().includes(q) ||
                (it.sinapiCode && it.sinapiCode.includes(q))
            );

          if (!hasMatchingItems) return null;

          const stageTotal = viewMode === 'selling' ? summary?.sellingPrice || 0 : summary?.directCost || 0;
          const hasSubstages = stage.substages && stage.substages.length > 0;
          const stageFallbackBdi =
            allStageItems.length > 0 &&
            allStageItems.every((it) => it.bdi !== undefined && it.bdi === allStageItems[0].bdi)
              ? Number(allStageItems[0].bdi)
              : bdiRate;
          const stageEffectiveBdi =
            stage.bdi !== undefined && stage.bdi !== null ? Number(stage.bdi) : stageFallbackBdi;

          // Itens diretos filtrados (para etapas sem subetapas ou com itens diretos)
          const filteredDirectItems = directItemsAll.filter((it) => {
            return (
              !q ||
              it.description.toLowerCase().includes(q) ||
              it.code.toLowerCase().includes(q) ||
              (it.sinapiCode && it.sinapiCode.includes(q))
            );
          });

          return (
            <div
              key={stage.id}
              draggable={editingStageId !== stage.id}
              onDragStart={(e) => {
                setDraggedStageId(stage.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (!draggedStageId || draggedStageId === stage.id) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setDragOverStageId(stage.id);
              }}
              onDragLeave={() => {
                if (dragOverStageId === stage.id) setDragOverStageId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (draggedStageId && draggedStageId !== stage.id) {
                  moveStageToPosition(draggedStageId, stageIdx + 1);
                }
                setDraggedStageId(null);
                setDragOverStageId(null);
              }}
              onDragEnd={() => {
                setDraggedStageId(null);
                setDragOverStageId(null);
              }}
              className={`rounded-2xl border bg-card text-card-foreground shadow-sm overflow-hidden transition-all ${
                dragOverStageId === stage.id ? 'ring-2 ring-primary border-primary' : ''
              } ${draggedStageId === stage.id ? 'opacity-60' : ''}`}
            >
              {/* NÍVEL 1: HEADER DA ETAPA (Número 01, 02...) */}
              <div
                onClick={() => toggleStage(stage.id)}
                className="p-3.5 sm:p-4 bg-muted/40 hover:bg-muted/70 transition-colors flex items-center justify-between cursor-pointer select-none border-b"
              >
                <div className="flex items-center gap-2 sm:gap-2.5">
                  <span
                    className="text-muted-foreground/50 hover:text-foreground cursor-grab active:cursor-grabbing p-0.5"
                    title="Arraste para mover esta Etapa (ou digite o número / use as setas)"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <GripVertical className="w-4 h-4" />
                  </span>

                  <div className="flex flex-col items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      disabled={stageIdx === 0}
                      onClick={() => moveStageToPosition(stage.id, stageIdx)}
                      className="text-muted-foreground hover:text-primary disabled:opacity-25 disabled:pointer-events-none p-0.5 rounded hover:bg-background/80"
                      title="Mover Etapa para cima"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={stageIdx === activeProject.stages.length - 1}
                      onClick={() => moveStageToPosition(stage.id, stageIdx + 2)}
                      className="text-muted-foreground hover:text-primary disabled:opacity-25 disabled:pointer-events-none p-0.5 rounded hover:bg-background/80"
                      title="Mover Etapa para baixo"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>

                  <button className="text-muted-foreground p-1 hover:text-foreground">
                    {isStageExpanded ? (
                      <ChevronDown className="w-4 h-4" />
                    ) : (
                      <ChevronRight className="w-4 h-4" />
                    )}
                  </button>

                  <SequenceBadgeInput
                    code={stage.code}
                    variant="stage"
                    onCommitPosition={(pos) => moveStageToPosition(stage.id, pos)}
                    title="Clique e digite o número desejado para esta Etapa (ex: 1, 2, 3) e pressione Enter para mover e renumerar tudo em ordem crescente"
                  />

                  <div>
                    {editingStageId === stage.id ? (
                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <Input
                          value={editingStageCode}
                          onChange={(e) => setEditingStageCode(e.target.value)}
                          placeholder="1"
                          className="h-7 text-xs font-mono font-bold w-14 bg-background text-center"
                          title="Índice da Etapa (ex: 1, 2)"
                        />
                        <Input
                          autoFocus
                          value={editingStageTitle}
                          onChange={(e) => setEditingStageTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              if (editingStageTitle.trim()) {
                                updateStage(stage.id, editingStageTitle.trim(), editingStageCode.trim() || stage.code);
                              }
                              setEditingStageId(null);
                            } else if (e.key === 'Escape') {
                              setEditingStageId(null);
                            }
                          }}
                          className="h-7 text-sm font-bold w-56 sm:w-72 bg-background"
                        />
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-emerald-600 hover:bg-emerald-500/10"
                          onClick={() => {
                            if (editingStageTitle.trim()) {
                              updateStage(stage.id, editingStageTitle.trim(), editingStageCode.trim() || stage.code);
                            }
                            setEditingStageId(null);
                          }}
                          title="Salvar etapa"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:bg-muted"
                          onClick={() => setEditingStageId(null)}
                          title="Cancelar"
                        >
                          <X className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 group/stage">
                        <h3 className="text-sm sm:text-base font-bold font-display text-foreground leading-tight">
                          {stage.title}
                        </h3>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingStageId(stage.id);
                            setEditingStageCode(stage.code);
                            setEditingStageTitle(stage.title);
                          }}
                          className="text-muted-foreground/60 hover:text-primary p-1 rounded hover:bg-background/80 transition-colors"
                          title="Editar índice e nome da Etapa"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteStage(stage.id);
                          }}
                          className="text-muted-foreground/60 hover:text-destructive p-1 rounded hover:bg-destructive/10 transition-colors"
                          title="Excluir Etapa"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    <span className="text-[11px] text-muted-foreground font-mono">
                      {hasSubstages ? `${stage.substages!.length} subetapas • ` : ''}
                      {allStageItems.length} serviços
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-1.5 bg-background/80 px-2.5 py-1 rounded-xl border border-border/70"
                  >
                    <span className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">
                      BDI Etapa:
                    </span>
                    <GroupBdiInputCell
                      value={stage.bdi}
                      fallbackBdi={stageFallbackBdi}
                      isCustom={stage.bdi !== undefined && stage.bdi !== null}
                      onUpdateBdi={(newBdi) => updateStageBdi(stage.id, newBdi)}
                      tooltip="BDI geral desta Etapa. Altera o BDI da etapa (mantendo subetapas/itens personalizados)."
                      resetTitle={`Redefinir etapa para o BDI geral da obra (${bdiRate.toFixed(1)}%)`}
                    />
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-muted-foreground block uppercase font-medium">
                      Subtotal {viewMode === 'selling' ? 'c/ BDI' : 'Direto'}
                    </span>
                    <span className="text-sm sm:text-base font-black font-display text-foreground">
                      {formatCurrency(stageTotal)}
                    </span>
                  </div>
                  {summary && summary.percentageOfTotal > 0 && (
                    <span className="text-[10px] bg-secondary text-secondary-foreground font-semibold px-2 py-0.5 rounded-full hidden md:inline-flex">
                      {formatPercent(summary.percentageOfTotal, 1)}
                    </span>
                  )}
                </div>
              </div>

              {/* CORPO DA ETAPA */}
              {isStageExpanded && (
                <div className="p-3 sm:p-4 space-y-3 bg-muted/10">
                  {/* CASO A: ETAPA POSSUI SUBETAPAS (NÍVEL 2) */}
                  {hasSubstages && (
                    <div className="space-y-3">
                      {stage.substages!.map((substage, subIdx) => {
                        const isSubExpanded = expandedSubstages[substage.id] !== false;
                        const subItems = substage.items || [];
                        const subFallbackBdi =
                          stage.bdi !== undefined && stage.bdi !== null
                            ? Number(stage.bdi)
                            : subItems.length > 0 &&
                              subItems.every((it) => it.bdi !== undefined && it.bdi === subItems[0].bdi)
                            ? Number(subItems[0].bdi)
                            : stageEffectiveBdi;
                        const subEffectiveBdi =
                          substage.bdi !== undefined && substage.bdi !== null
                            ? Number(substage.bdi)
                            : subFallbackBdi;

                        const filteredSubItems = subItems.filter((it) => {
                          return (
                            !q ||
                            it.description.toLowerCase().includes(q) ||
                            it.code.toLowerCase().includes(q) ||
                            (it.sinapiCode && it.sinapiCode.includes(q))
                          );
                        });

                        // Subtotal da subetapa
                        let subTotal = 0;
                        subItems.forEach((it) => {
                          const itemEffectiveBdi = it.bdi !== undefined ? Number(it.bdi) : subEffectiveBdi;
                          const mult = viewMode === 'selling' ? 1 + itemEffectiveBdi / 100 : 1;
                          subTotal += (it.unitCostTotal || 0) * mult * (it.quantity || 0);
                        });

                        return (
                          <div
                            key={substage.id}
                            draggable={editingSubstageId !== substage.id}
                            onDragStart={(e) => {
                              e.stopPropagation();
                              setDraggedSubstage({ stageId: stage.id, substageId: substage.id });
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragOver={(e) => {
                              if (
                                !draggedSubstage ||
                                draggedSubstage.stageId !== stage.id ||
                                draggedSubstage.substageId === substage.id
                              )
                                return;
                              e.preventDefault();
                              e.stopPropagation();
                              e.dataTransfer.dropEffect = 'move';
                              setDragOverSubstageId(substage.id);
                            }}
                            onDragLeave={() => {
                              if (dragOverSubstageId === substage.id) setDragOverSubstageId(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (
                                draggedSubstage &&
                                draggedSubstage.stageId === stage.id &&
                                draggedSubstage.substageId !== substage.id
                              ) {
                                moveSubstageToPosition(stage.id, draggedSubstage.substageId, subIdx + 1);
                              }
                              setDraggedSubstage(null);
                              setDragOverSubstageId(null);
                            }}
                            onDragEnd={() => {
                              setDraggedSubstage(null);
                              setDragOverSubstageId(null);
                            }}
                            className={`rounded-xl border bg-card/80 shadow-xs overflow-hidden transition-all ${
                              dragOverSubstageId === substage.id ? 'ring-2 ring-sky-500 border-sky-500' : ''
                            } ${draggedSubstage?.substageId === substage.id ? 'opacity-60' : ''}`}
                          >
                            {/* HEADER DA SUBETAPA (1.1, 1.2...) */}
                            <div
                              onClick={() => toggleSubstage(substage.id)}
                              className="px-3 py-2.5 bg-muted/30 hover:bg-muted/50 transition-colors flex items-center justify-between cursor-pointer select-none border-b text-xs"
                            >
                              <div className="flex items-center gap-1.5 sm:gap-2">
                                <span
                                  className="text-muted-foreground/50 hover:text-foreground cursor-grab active:cursor-grabbing p-0.5"
                                  title="Arraste para mover esta Subetapa"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <GripVertical className="w-3.5 h-3.5" />
                                </span>

                                <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    disabled={subIdx === 0}
                                    onClick={() => moveSubstageToPosition(stage.id, substage.id, subIdx)}
                                    className="text-muted-foreground hover:text-primary disabled:opacity-25 disabled:pointer-events-none p-0.5 rounded hover:bg-background/80"
                                    title="Mover Subetapa para cima"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={subIdx === (stage.substages?.length || 1) - 1}
                                    onClick={() => moveSubstageToPosition(stage.id, substage.id, subIdx + 2)}
                                    className="text-muted-foreground hover:text-primary disabled:opacity-25 disabled:pointer-events-none p-0.5 rounded hover:bg-background/80"
                                    title="Mover Subetapa para baixo"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                </div>

                                <button className="text-muted-foreground p-0.5 hover:text-foreground">
                                  {isSubExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <SequenceBadgeInput
                                  code={substage.code}
                                  variant="substage"
                                  onCommitPosition={(pos) => moveSubstageToPosition(stage.id, substage.id, pos)}
                                  title="Clique e digite a posição da Subetapa (ex: 1.1, 1.2 ou apenas 1, 2) e pressione Enter para mover e renumerar em ordem crescente"
                                />
                                {editingSubstageId === substage.id ? (
                                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                    <Input
                                      value={editingSubstageCode}
                                      onChange={(e) => setEditingSubstageCode(e.target.value)}
                                      placeholder="1.1"
                                      className="h-6 text-xs font-mono font-bold w-14 bg-background text-center"
                                      title="Índice da Subetapa (ex: 1.1, 1.2)"
                                    />
                                    <Input
                                      autoFocus
                                      value={editingSubstageTitle}
                                      onChange={(e) => setEditingSubstageTitle(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          if (editingSubstageTitle.trim()) {
                                            updateSubstage(
                                              stage.id,
                                              substage.id,
                                              editingSubstageTitle.trim(),
                                              editingSubstageCode.trim() || substage.code
                                            );
                                          }
                                          setEditingSubstageId(null);
                                        } else if (e.key === 'Escape') {
                                          setEditingSubstageId(null);
                                        }
                                      }}
                                      className="h-6 text-xs font-bold w-48 sm:w-64 bg-background"
                                    />
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className="h-6 w-6 text-emerald-600 hover:bg-emerald-500/10"
                                      onClick={() => {
                                        if (editingSubstageTitle.trim()) {
                                          updateSubstage(
                                            stage.id,
                                            substage.id,
                                            editingSubstageTitle.trim(),
                                            editingSubstageCode.trim() || substage.code
                                          );
                                        }
                                        setEditingSubstageId(null);
                                      }}
                                      title="Salvar subetapa"
                                    >
                                      <Check className="w-3 h-3" />
                                    </Button>
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className="h-6 w-6 text-muted-foreground hover:bg-muted"
                                      onClick={() => setEditingSubstageId(null)}
                                      title="Cancelar"
                                    >
                                      <X className="w-3 h-3" />
                                    </Button>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1">
                                    <span className="font-bold text-foreground">
                                      {substage.title}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setEditingSubstageId(substage.id);
                                        setEditingSubstageCode(substage.code);
                                        setEditingSubstageTitle(substage.title);
                                      }}
                                      className="text-muted-foreground/60 hover:text-primary p-0.5 rounded hover:bg-background/80 transition-colors"
                                      title="Editar índice e nome da Subetapa"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        deleteSubstage(stage.id, substage.id);
                                      }}
                                      className="text-muted-foreground/60 hover:text-destructive p-0.5 rounded hover:bg-destructive/10 transition-colors"
                                      title="Excluir Subetapa"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                )}
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  ({substage.items?.length || 0} itens)
                                </span>
                              </div>

                              <div className="flex items-center gap-3">
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex items-center gap-1.5 bg-background/80 px-2 py-0.5 rounded-lg border border-border/60"
                                >
                                  <span className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">
                                    BDI Subetapa:
                                  </span>
                                  <GroupBdiInputCell
                                    value={substage.bdi}
                                    fallbackBdi={subFallbackBdi}
                                    isCustom={Boolean(
                                      substage.bdiCustom &&
                                        substage.bdi !== undefined &&
                                        substage.bdi !== null
                                    )}
                                    onUpdateBdi={(newBdi) =>
                                      updateSubstageBdi(stage.id, substage.id, newBdi)
                                    }
                                    tooltip="BDI individual desta Subetapa. Altera o BDI dos itens desta subetapa."
                                    resetTitle={`Redefinir subetapa para o BDI da etapa (${stageEffectiveBdi.toFixed(1)}%)`}
                                  />
                                </div>
                                <span className="font-bold font-mono text-foreground">
                                  {formatCurrency(subTotal)}
                                </span>
                              </div>
                            </div>

                            {/* TABELA DE ITENS DA SUBETAPA COM COLUNA DE BDI */}
                            {isSubExpanded && (
                              <div>
                                <BudgetItemTable
                                  items={filteredSubItems}
                                  parentCode={substage.code}
                                  emptyMessage="Nenhum item cadastrado nesta subetapa."
                                  onAddItem={() => onOpenSinapiModal(stage.id, substage.id)}
                                  addItemLabel={`Adicionar item a ${substage.code} agora`}
                                  viewMode={viewMode}
                                  globalBdi={subEffectiveBdi}
                                  onOpenComposition={(item) => {
                                    setSelectedCompositionItem(item);
                                    setIsCompModalOpen(true);
                                  }}
                                  onDelete={deleteItem}
                                  onUpdateBdi={handleUpdateItemBdi}
                                  onUpdateQty={handleUpdateItemQty}
                                  onUpdateNotes={handleUpdateItemNotes}
                                  onUpdateCode={handleUpdateItemCode}
                                />

                                {/* Barra de Ações da Subetapa */}
                                <div className="p-2 bg-muted/20 flex justify-between items-center text-xs border-t">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => onOpenSinapiModal(stage.id, substage.id)}
                                    className="h-7 rounded-lg text-xs text-primary font-bold hover:bg-primary/10 flex items-center gap-1"
                                  >
                                    <Plus className="w-3 h-3" />
                                    Adicionar Item a {substage.code}
                                  </Button>

                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => deleteSubstage(stage.id, substage.id)}
                                    className="h-7 rounded-lg text-[11px] text-muted-foreground hover:text-destructive"
                                  >
                                    Excluir Subetapa {substage.code}
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* CASO B: ETAPA SEM SUBETAPAS (OU ITENS DIRETOS DA ETAPA) */}
                  {(!hasSubstages || filteredDirectItems.length > 0) && (
                    <div className="rounded-xl border bg-card/80 shadow-xs overflow-hidden">
                      {hasSubstages && (
                        <div className="px-3 py-1.5 bg-muted/40 border-b text-[11px] font-semibold text-muted-foreground">
                          Itens Diretos da Etapa {stage.code}
                        </div>
                      )}
                      <BudgetItemTable
                        items={filteredDirectItems}
                        parentCode={stage.code}
                        emptyMessage="Nenhum item cadastrado nesta etapa."
                        onAddItem={() => onOpenSinapiModal(stage.id)}
                        addItemLabel="Adicionar serviço agora"
                        viewMode={viewMode}
                        globalBdi={stageEffectiveBdi}
                        onOpenComposition={(item) => {
                          setSelectedCompositionItem(item);
                          setIsCompModalOpen(true);
                        }}
                        onDelete={deleteItem}
                        onUpdateBdi={handleUpdateItemBdi}
                        onUpdateQty={handleUpdateItemQty}
                        onUpdateNotes={handleUpdateItemNotes}
                        onUpdateCode={handleUpdateItemCode}
                      />
                    </div>
                  )}

                  {/* BARRA DE AÇÕES DA ETAPA: ADICIONAR ITEM, ADICIONAR SUBETAPA, EXCLUIR */}
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/40">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="default"
                        size="sm"
                        onClick={() => onOpenSinapiModal(stage.id)}
                        className="h-8 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        + Adicionar Item a {stage.code}
                      </Button>

                      {addingSubstageForStageId === stage.id ? (
                        <form
                          onSubmit={(e) => handleCreateSubstage(stage.id, e)}
                          className="flex items-center gap-2"
                        >
                          <Input
                            autoFocus
                            placeholder={`Nome da Subetapa (ex: ${stage.code}.${(stage.substages?.length || 0) + 1} Tapume)...`}
                            value={newSubstageTitle}
                            onChange={(e) => setNewSubstageTitle(e.target.value)}
                            className="h-8 text-xs w-60 rounded-xl"
                          />
                          <Button type="submit" size="sm" className="h-8 px-3 text-xs rounded-xl">
                            Salvar Subetapa
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setAddingSubstageForStageId(null)}
                            className="h-8 text-xs rounded-xl"
                          >
                            Cancelar
                          </Button>
                        </form>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setAddingSubstageForStageId(stage.id)}
                          className="h-8 rounded-xl text-xs text-primary font-semibold flex items-center gap-1.5 border-primary/30 hover:bg-primary/5"
                        >
                          <Plus className="w-3.5 h-3.5 text-primary" />
                          + Adicionar Subetapa a {stage.code}
                        </Button>
                      )}
                    </div>

                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => deleteStage(stage.id)}
                      className="h-8 rounded-xl text-xs text-muted-foreground hover:text-destructive"
                    >
                      Excluir Etapa {stage.code}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* SEÇÃO NO FINAL DO ORÇAMENTO: TABELA POR ETAPA E ÁREA DE OBRA + GRÁFICO DONUT */}
      <AreaBreakdownTable />

      <CompositionDetailModal
        item={selectedCompositionItem}
        open={isCompModalOpen}
        onOpenChange={setIsCompModalOpen}
      />

      <GlobalInputPriceModal
        open={isGlobalInputModalOpen}
        onOpenChange={setIsGlobalInputModalOpen}
      />
    </div>
  );
}
