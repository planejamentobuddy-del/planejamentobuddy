import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { BudgetItem, CompositionInput } from '@/types/budget';
import {
  Insumo,
  Composicao,
  InsumoGrupo,
  INSUMO_GRUPO_LABELS,
  INSUMO_GRUPO_COLORS,
} from '@/types/catalog';
import { useBudget } from '@/hooks/useBudget';
import { useCatalog } from '@/hooks/useCatalog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Layers,
  Hammer,
  Users,
  Wrench,
  Briefcase,
  Package,
  RefreshCw,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

function formatCurrency(val: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);
}

function formatNumber(val: number, dec: number = 2): string {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).format(val || 0);
}

function parseNumeric(val: string): number {
  const n = parseFloat((val || '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
}

function getTypeIcon(type: CompositionInput['type']) {
  switch (type) {
    case 'labor':
      return <Users className="w-3.5 h-3.5 text-emerald-500" />;
    case 'equipment':
      return <Wrench className="w-3.5 h-3.5 text-amber-500" />;
    case 'outsourced':
      return <Briefcase className="w-3.5 h-3.5 text-cyan-500" />;
    case 'other':
      return <Package className="w-3.5 h-3.5 text-purple-500" />;
    default:
      return <Hammer className="w-3.5 h-3.5 text-blue-500" />;
  }
}

function calculateCompositionBreakdown(composition: CompositionInput[]) {
  let mat = 0;
  let lab = 0;
  let eq = 0;
  let out = 0;
  let oth = 0;

  composition.forEach((c) => {
    const sub = (c.coefficient || 0) * (c.unitCost || 0);
    if (c.type === 'labor') lab += sub;
    else if (c.type === 'equipment') eq += sub;
    else if (c.type === 'outsourced') out += sub;
    else if (c.type === 'other') oth += sub;
    else mat += sub;
  });

  const unitCostMaterial = Number(mat.toFixed(2));
  const unitCostLabor = Number(lab.toFixed(2));
  const unitCostEquipment = Number(eq.toFixed(2));
  const unitCostOutsourced = Number(out.toFixed(2));
  const unitCostOther = Number(oth.toFixed(2));
  const unitCostTotal = Number(
    (unitCostMaterial + unitCostLabor + unitCostEquipment + unitCostOutsourced + unitCostOther).toFixed(2)
  );

  return {
    unitCostMaterial,
    unitCostLabor,
    unitCostEquipment,
    unitCostOutsourced,
    unitCostOther,
    unitCostTotal,
  };
}

function CompositionInputRow({
  comp,
  onUpdateLocal,
  onDelete,
  onUpdateGlobalPrice,
}: {
  comp: CompositionInput;
  onUpdateLocal: (id: string, updates: Partial<CompositionInput>) => void;
  onDelete: (id: string) => void;
  onUpdateGlobalPrice: (match: { code?: string; description: string }, newPrice: number) => void;
}) {
  const [coefStr, setCoefStr] = useState<string>(String(comp.coefficient ?? 0));
  const [priceStr, setPriceStr] = useState<string>(String(comp.unitCost ?? 0));

  useEffect(() => {
    setCoefStr(String(comp.coefficient ?? 0));
  }, [comp.coefficient]);

  useEffect(() => {
    setPriceStr(String(comp.unitCost ?? 0));
  }, [comp.unitCost]);

  const parsedCoef = parseNumeric(coefStr);
  const parsedPrice = parseNumeric(priceStr);
  const priceChanged =
    !isNaN(parsedPrice) && parsedPrice >= 0 && Math.abs(parsedPrice - comp.unitCost) > 0.0001;
  const coefChanged =
    !isNaN(parsedCoef) && parsedCoef >= 0 && Math.abs(parsedCoef - comp.coefficient) > 0.00001;

  const lineSubtotal = (comp.coefficient || 0) * (comp.unitCost || 0);

  const commitCoef = () => {
    const val = parseNumeric(coefStr);
    if (val >= 0 && Math.abs(val - comp.coefficient) > 0.00001) {
      onUpdateLocal(comp.id, { coefficient: val });
    } else {
      setCoefStr(String(comp.coefficient ?? 0));
    }
  };

  const commitPriceLocal = () => {
    const val = parseNumeric(priceStr);
    if (val >= 0 && Math.abs(val - comp.unitCost) > 0.0001) {
      onUpdateLocal(comp.id, { unitCost: val });
    } else {
      setPriceStr(String(comp.unitCost ?? 0));
    }
  };

  const handleApplyGlobal = () => {
    const val = parseNumeric(priceStr);
    if (val >= 0) {
      onUpdateGlobalPrice({ code: comp.code, description: comp.description }, val);
    } else {
      setPriceStr(String(comp.unitCost ?? 0));
    }
  };

  return (
    <div className="grid grid-cols-12 p-2.5 items-center hover:bg-muted/40 transition-colors gap-1.5">
      {/* Tipo */}
      <div className="col-span-1 flex items-center" title={INSUMO_GRUPO_LABELS[comp.type] || comp.type}>
        {getTypeIcon(comp.type)}
      </div>

      {/* Descrição e Código */}
      <div className="col-span-4 pr-1 min-w-0">
        <p className="font-medium text-foreground truncate" title={comp.description}>
          {comp.description}
        </p>
        <div className="flex items-center gap-1.5 mt-0.5">
          {comp.code && (
            <span className="text-[10px] text-muted-foreground font-mono">Cód: {comp.code}</span>
          )}
          <span
            className={`text-[9px] px-1.5 py-0 rounded border font-medium ${
              INSUMO_GRUPO_COLORS[comp.type] || 'bg-muted text-muted-foreground border-border'
            }`}
          >
            {INSUMO_GRUPO_LABELS[comp.type] || comp.type}
          </span>
        </div>
      </div>

      {/* Unidade */}
      <span className="col-span-1 text-center text-muted-foreground font-mono text-[11px]">
        {comp.unit || 'und'}
      </span>

      {/* Coeficiente editável */}
      <div className="col-span-2 flex justify-end">
        <input
          type="number"
          step="0.0001"
          min="0"
          value={coefStr}
          onChange={(e) => setCoefStr(e.target.value)}
          onBlur={commitCoef}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitCoef();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              setCoefStr(String(comp.coefficient ?? 0));
              e.currentTarget.blur();
            }
          }}
          className={`h-7 w-20 text-right text-xs font-mono px-1.5 py-0.5 rounded border bg-background text-foreground focus:border-primary focus:ring-1 focus:ring-primary ${
            coefChanged ? 'border-primary' : 'border-border/70'
          }`}
          title="Coeficiente de consumo por unidade do serviço (Enter para salvar)"
        />
      </div>

      {/* Preço unitário + Atualizar Global */}
      <div className="col-span-3 flex items-center justify-end gap-1">
        <span className="text-[10px] text-muted-foreground font-mono">R$</span>
        <input
          type="number"
          step="0.01"
          min="0"
          value={priceStr}
          onChange={(e) => setPriceStr(e.target.value)}
          onBlur={commitPriceLocal}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitPriceLocal();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              setPriceStr(String(comp.unitCost ?? 0));
              e.currentTarget.blur();
            }
          }}
          className={`h-7 w-20 text-right text-xs font-mono font-semibold px-1.5 py-0.5 rounded border bg-background text-foreground focus:border-primary focus:ring-1 focus:ring-primary ${
            priceChanged ? 'border-primary' : 'border-border/70'
          }`}
          title="Valor unitário (sai do campo p/ atualizar só esta composição, ou clique em 'Todos' p/ atualizar em todo o orçamento)"
        />
        <Button
          type="button"
          size="sm"
          variant={priceChanged ? 'default' : 'outline'}
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleApplyGlobal}
          className="h-7 px-1.5 text-[10px] font-bold gap-0.5 shrink-0"
          title={`Atualizar "${comp.description}" para R$ ${priceStr} em todas as ocorrências do orçamento`}
        >
          <RefreshCw className="w-3 h-3" />
          Todos
        </Button>
      </div>

      {/* Subtotal + Remover */}
      <div className="col-span-1 flex items-center justify-end gap-1">
        <span
          className="text-[11px] font-mono font-semibold text-foreground hidden sm:inline"
          title={`Parcial: ${formatCurrency(lineSubtotal)}`}
        >
          {formatNumber(lineSubtotal, 2)}
        </span>
        <button
          type="button"
          onClick={() => onDelete(comp.id)}
          className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
          title="Remover insumo desta composição"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

interface CompositionDetailModalProps {
  item: BudgetItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CompositionDetailModal({
  item,
  open,
  onOpenChange,
}: CompositionDetailModalProps) {
  const { activeProject, updateItem, updateInputPriceGlobally } = useBudget();
  const { insumos = [], composicoes = [], units = [], addInsumo, getNextInsumoCode } = useCatalog();

  const [showAddPanel, setShowAddPanel] = useState(false);
  const [addTab, setAddTab] = useState<'catalog' | 'manual'>('catalog');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCoefMap, setCatalogCoefMap] = useState<Record<string, string>>({});

  // Formulário manual de novo insumo
  const [manualType, setManualType] = useState<InsumoGrupo>('material');
  const [manualCode, setManualCode] = useState('');
  const [manualDesc, setManualDesc] = useState('');
  const [manualUnit, setManualUnit] = useState('und');
  const [manualCoef, setManualCoef] = useState('1');
  const [manualUnitCost, setManualUnitCost] = useState('0');
  const [saveToCatalog, setSaveToCatalog] = useState(false);

  // Reseta estado do painel de adição ao trocar de item ou fechar modal
  useEffect(() => {
    if (!open) {
      setShowAddPanel(false);
      setCatalogSearch('');
    }
  }, [open, item?.id]);

  // Buscar versão em tempo real do item no activeProject para refletir recálculos imediatos
  const liveItem = useMemo(() => {
    if (!item) return null;
    return (
      activeProject?.stages
        .flatMap((s) => [
          ...(s.items || []),
          ...(s.substages?.flatMap((sub) => sub.items || []) || []),
        ])
        .find((i) => i.id === item.id) || item
    );
  }, [activeProject, item]);

  const filteredCatalogInsumos = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const active = insumos.filter((i) => i.status !== 'inactive');
    if (!q) return active.slice(0, 30);
    return active
      .filter(
        (i) =>
          i.description.toLowerCase().includes(q) ||
          i.code.toLowerCase().includes(q) ||
          (i.type || '').toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [insumos, catalogSearch]);

  const filteredCatalogComposicoes = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const active = composicoes.filter((c) => c.status !== 'inactive');
    if (!q) return active.slice(0, 15);
    return active
      .filter(
        (c) =>
          c.description.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          (c.type || '').toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [composicoes, catalogSearch]);

  if (!liveItem) return null;

  const compositions = liveItem.composition || [];

  const applyCompositionUpdate = (nextComposition: CompositionInput[]) => {
    const breakdown = calculateCompositionBreakdown(nextComposition);
    updateItem(liveItem.id, {
      composition: nextComposition,
      ...breakdown,
    });
  };

  const handleUpdateInputLocal = (inputId: string, updates: Partial<CompositionInput>) => {
    const next = compositions.map((c) => (c.id === inputId ? { ...c, ...updates } : c));
    applyCompositionUpdate(next);
  };

  const handleDeleteInput = (inputId: string) => {
    const removed = compositions.find((c) => c.id === inputId);
    const next = compositions.filter((c) => c.id !== inputId);
    applyCompositionUpdate(next);
    if (removed) {
      toast.success(`"${removed.description}" removido da composição`);
    }
  };

  const handleAddFromCatalogInsumo = (insumo: Insumo) => {
    const coefRaw = catalogCoefMap[insumo.id] ?? '1';
    const coef = parseNumeric(coefRaw);
    const finalCoef = coef > 0 ? coef : 1;

    const newInput: CompositionInput = {
      id: `ci-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: insumo.group || 'material',
      code: insumo.code || '',
      description: insumo.description,
      unit: insumo.unit || 'und',
      coefficient: finalCoef,
      unitCost: insumo.unitCost || 0,
    };

    applyCompositionUpdate([...compositions, newInput]);
    toast.success(`Insumo "${insumo.description}" adicionado à composição!`);
  };

  const handleAddFromCatalogComposicao = (comp: Composicao) => {
    const coefRaw = catalogCoefMap[`comp-${comp.id}`] ?? '1';
    const coef = parseNumeric(coefRaw);
    const finalCoef = coef > 0 ? coef : 1;

    // Se a composição auxiliar tem subitens, importa os insumos multiplicados pelo coeficiente
    if (comp.items && comp.items.length > 0) {
      const expanded: CompositionInput[] = comp.items.map((ci, idx) => ({
        id: `ci-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        type: ci.group || 'material',
        code: ci.code || comp.code,
        description: ci.description,
        unit: ci.unit || 'und',
        coefficient: Number(((ci.coefficient || 0) * finalCoef).toFixed(4)),
        unitCost: ci.unitCost || 0,
      }));
      applyCompositionUpdate([...compositions, ...expanded]);
      toast.success(
        `${expanded.length} insumo(s) da composição "${comp.description}" adicionados!`
      );
      return;
    }

    // Caso não possua subitens, adiciona a própria composição como item auxiliar
    const newInput: CompositionInput = {
      id: `ci-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'other',
      code: comp.code || '',
      description: comp.description,
      unit: comp.unit || 'und',
      coefficient: finalCoef,
      unitCost: comp.costTotal || 0,
    };
    applyCompositionUpdate([...compositions, newInput]);
    toast.success(`Composição "${comp.description}" adicionada!`);
  };

  const handleAddManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const desc = manualDesc.trim();
    if (!desc) {
      toast.error('Informe a descrição do item.');
      return;
    }

    const coef = parseNumeric(manualCoef);
    const unitCost = parseNumeric(manualUnitCost);
    if (coef <= 0) {
      toast.error('Informe um coeficiente maior que zero.');
      return;
    }

    let finalCode = manualCode.trim();
    if (saveToCatalog) {
      const created = addInsumo({
        code: finalCode || getNextInsumoCode(),
        group: manualType,
        description: desc,
        unit: manualUnit.trim() || 'und',
        type: 'Geral',
        base: 'Própria',
        unitCost: Math.max(0, unitCost),
        status: 'active',
        notes: 'Cadastrado a partir da composição de orçamento',
      });
      finalCode = created.code;
    }

    const newInput: CompositionInput = {
      id: `ci-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: manualType,
      code: finalCode || 'AVULSO',
      description: desc,
      unit: manualUnit.trim() || 'und',
      coefficient: coef,
      unitCost: Math.max(0, unitCost),
    };

    applyCompositionUpdate([...compositions, newInput]);
    toast.success(
      saveToCatalog
        ? `Item "${desc}" adicionado à composição e salvo no Catálogo!`
        : `Item "${desc}" adicionado à composição!`
    );

    // Limpa formulário manual para facilitar adicionar o próximo item
    setManualCode('');
    setManualDesc('');
    setManualCoef('1');
    setManualUnitCost('0');
    setSaveToCatalog(false);
  };

  const availableUnits = Array.from(
    new Set(['und', 'm²', 'm³', 'm', 'kg', 'h', 'l', 'sc', 'vb', 'dia', 'mês', ...units])
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-primary/10 text-primary">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-base">
                Composição Analítica de Custo (CPU)
              </DialogTitle>
              <DialogDescription className="text-xs">
                Adicione, edite ou remova insumos desta composição — o custo unitário do orçamento é recalculado automaticamente
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          {/* RESUMO DO SERVIÇO E BREAKDOWN POR CATEGORIA */}
          <div className="p-3.5 bg-muted/40 rounded-2xl border space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30">
                  {liveItem.source === 'sinapi'
                    ? `SINAPI ${liveItem.sinapiCode || ''}`
                    : liveItem.source === 'catalogo'
                    ? 'Catálogo Buddy'
                    : 'Composição Própria'}
                </span>
                <span className="text-xs text-muted-foreground font-mono">
                  Item {liveItem.code}
                </span>
              </div>
              <span className="text-xs text-muted-foreground">
                Unidade: <strong className="text-foreground">{liveItem.unit}</strong> · Qtd:{' '}
                <strong className="text-foreground font-mono">{formatNumber(liveItem.quantity, 2)}</strong>
              </span>
            </div>

            <p className="text-sm font-semibold text-foreground">{liveItem.description}</p>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-border/60">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground font-mono">
                <span>
                  Mat: <strong className="text-foreground">{formatCurrency(liveItem.unitCostMaterial || 0)}</strong>
                </span>
                <span>
                  M.O.: <strong className="text-foreground">{formatCurrency(liveItem.unitCostLabor || 0)}</strong>
                </span>
                <span>
                  Equip: <strong className="text-foreground">{formatCurrency(liveItem.unitCostEquipment || 0)}</strong>
                </span>
                {(liveItem.unitCostOutsourced || 0) > 0 && (
                  <span>
                    Terc: <strong className="text-foreground">{formatCurrency(liveItem.unitCostOutsourced || 0)}</strong>
                  </span>
                )}
                {(liveItem.unitCostOther || 0) > 0 && (
                  <span>
                    Outros: <strong className="text-foreground">{formatCurrency(liveItem.unitCostOther || 0)}</strong>
                  </span>
                )}
              </div>

              <span className="text-muted-foreground">
                Custo Unitário:{' '}
                <strong className="text-primary font-display text-sm">
                  {formatCurrency(liveItem.unitCostTotal)}
                </strong>
              </span>
            </div>
          </div>

          {/* CABEÇALHO DA LISTA + BOTÃO ADICIONAR ITEM */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Insumos Integrantes da Composição ({compositions.length})
                </h4>
                <span className="text-[11px] text-muted-foreground">
                  Edite o coeficiente ou valor unitário inline · clique em <strong>Todos</strong> para atualizar o preço em todo o orçamento
                </span>
              </div>

              <Button
                type="button"
                size="sm"
                variant={showAddPanel ? 'secondary' : 'default'}
                onClick={() => setShowAddPanel((prev) => !prev)}
                className="rounded-xl text-xs gap-1.5 h-8 shadow-sm"
              >
                {showAddPanel ? (
                  <>
                    <X className="w-3.5 h-3.5" />
                    Fechar Adição
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar Item na Composição
                  </>
                )}
              </Button>
            </div>

            {/* PAINEL EXPANSÍVEL PARA ADICIONAR ITENS (CATÁLOGO OU MANUAL) */}
            {showAddPanel && (
              <div className="rounded-2xl border-2 border-primary/30 bg-card p-3.5 shadow-sm space-y-3">
                <Tabs value={addTab} onValueChange={(v) => setAddTab(v as 'catalog' | 'manual')}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <TabsList className="h-8">
                      <TabsTrigger value="catalog" className="text-xs gap-1.5 h-7">
                        <Search className="w-3.5 h-3.5" />
                        Buscar no Catálogo
                      </TabsTrigger>
                      <TabsTrigger value="manual" className="text-xs gap-1.5 h-7">
                        <Plus className="w-3.5 h-3.5" />
                        Criar Item Avulso
                      </TabsTrigger>
                    </TabsList>

                    {compositions.length === 0 && (liveItem.unitCostTotal || 0) > 0 && (
                      <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                        Ao adicionar o 1º insumo, o custo unitário passará a ser a soma dos insumos.
                      </span>
                    )}
                  </div>

                  {/* ABA 1: BUSCAR NO CATÁLOGO */}
                  <TabsContent value="catalog" className="space-y-2.5 pt-2 m-0">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                      <Input
                        value={catalogSearch}
                        onChange={(e) => setCatalogSearch(e.target.value)}
                        placeholder="Buscar insumo ou composição por nome, código ou disciplina..."
                        className="h-9 pl-8 text-xs rounded-xl"
                        autoFocus
                      />
                    </div>

                    <div className="max-h-56 overflow-y-auto border rounded-xl divide-y divide-border/60 bg-background">
                      {filteredCatalogInsumos.length === 0 &&
                      filteredCatalogComposicoes.length === 0 ? (
                        <div className="p-4 text-center text-xs text-muted-foreground">
                          Nenhum item encontrado no catálogo para "{catalogSearch}". Use a aba{' '}
                          <button
                            type="button"
                            onClick={() => {
                              setManualDesc(catalogSearch);
                              setAddTab('manual');
                            }}
                            className="text-primary font-semibold underline"
                          >
                            Criar Item Avulso
                          </button>
                          .
                        </div>
                      ) : (
                        <>
                          {filteredCatalogInsumos.map((ins) => (
                            <div
                              key={ins.id}
                              className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-muted/40 transition-colors text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                {getTypeIcon(ins.group)}
                                <div className="min-w-0 flex-1">
                                  <p className="font-medium text-foreground truncate" title={ins.description}>
                                    {ins.description}
                                  </p>
                                  <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                                    <span className="font-mono">Cód: {ins.code}</span>
                                    <span>·</span>
                                    <span>{INSUMO_GRUPO_LABELS[ins.group] || ins.group}</span>
                                    <span>·</span>
                                    <span className="font-mono font-semibold text-foreground">
                                      {formatCurrency(ins.unitCost)} / {ins.unit}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[10px] text-muted-foreground">Coef:</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.0001"
                                  value={catalogCoefMap[ins.id] ?? '1'}
                                  onChange={(e) =>
                                    setCatalogCoefMap((prev) => ({
                                      ...prev,
                                      [ins.id]: e.target.value,
                                    }))
                                  }
                                  className="h-7 w-16 text-right text-xs font-mono px-1.5 rounded border border-border bg-background"
                                />
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => handleAddFromCatalogInsumo(ins)}
                                  className="h-7 px-2.5 text-[11px] gap-1"
                                >
                                  <Plus className="w-3 h-3" />
                                  Add
                                </Button>
                              </div>
                            </div>
                          ))}

                          {filteredCatalogComposicoes.length > 0 && (
                            <>
                              <div className="px-3 py-1.5 bg-muted/60 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                Composições Auxiliares do Catálogo
                              </div>
                              {filteredCatalogComposicoes.map((comp) => (
                                <div
                                  key={`comp-${comp.id}`}
                                  className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-muted/40 transition-colors text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <Layers className="w-3.5 h-3.5 text-primary shrink-0" />
                                    <div className="min-w-0 flex-1">
                                      <p
                                        className="font-medium text-foreground truncate"
                                        title={comp.description}
                                      >
                                        {comp.description}
                                      </p>
                                      <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                                        <span className="font-mono">{comp.code}</span>
                                        <span>·</span>
                                        <span>{comp.items?.length || 0} insumo(s)</span>
                                        <span>·</span>
                                        <span className="font-mono font-semibold text-foreground">
                                          {formatCurrency(comp.costTotal)} / {comp.unit}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="text-[10px] text-muted-foreground">Coef:</span>
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0.0001"
                                      value={catalogCoefMap[`comp-${comp.id}`] ?? '1'}
                                      onChange={(e) =>
                                        setCatalogCoefMap((prev) => ({
                                          ...prev,
                                          [`comp-${comp.id}`]: e.target.value,
                                        }))
                                      }
                                      className="h-7 w-16 text-right text-xs font-mono px-1.5 rounded border border-border bg-background"
                                    />
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => handleAddFromCatalogComposicao(comp)}
                                      className="h-7 px-2.5 text-[11px] gap-1 border-primary/40 text-primary hover:bg-primary/5"
                                    >
                                      <Plus className="w-3 h-3" />
                                      Add
                                    </Button>
                                  </div>
                                </div>
                              ))}
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </TabsContent>

                  {/* ABA 2: CRIAR ITEM AVULSO MANUAL */}
                  <TabsContent value="manual" className="pt-2 m-0">
                    <form onSubmit={handleAddManualSubmit} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                        <div className="sm:col-span-3 space-y-1">
                          <Label className="text-[11px]">Categoria *</Label>
                          <Select
                            value={manualType}
                            onValueChange={(v) => setManualType(v as InsumoGrupo)}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="material" className="text-xs">Material</SelectItem>
                              <SelectItem value="labor" className="text-xs">Mão de Obra</SelectItem>
                              <SelectItem value="equipment" className="text-xs">Equipamento</SelectItem>
                              <SelectItem value="outsourced" className="text-xs">Terceirizados</SelectItem>
                              <SelectItem value="other" className="text-xs">Outros</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="sm:col-span-2 space-y-1">
                          <Label className="text-[11px]">Código</Label>
                          <Input
                            value={manualCode}
                            onChange={(e) => setManualCode(e.target.value)}
                            placeholder="Opcional"
                            className="h-8 text-xs font-mono"
                          />
                        </div>

                        <div className="sm:col-span-7 space-y-1">
                          <Label className="text-[11px]">Descrição do Insumo *</Label>
                          <Input
                            required
                            value={manualDesc}
                            onChange={(e) => setManualDesc(e.target.value)}
                            placeholder="Ex: Cimento CP II 50kg, Pedreiro, Argamassa AC-III..."
                            className="h-8 text-xs"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 sm:grid-cols-12 gap-2.5 items-end">
                        <div className="col-span-1 sm:col-span-3 space-y-1">
                          <Label className="text-[11px]">Unidade *</Label>
                          <Input
                            list="comp-detail-units"
                            value={manualUnit}
                            onChange={(e) => setManualUnit(e.target.value)}
                            placeholder="und, kg, m²..."
                            className="h-8 text-xs"
                          />
                          <datalist id="comp-detail-units">
                            {availableUnits.map((u) => (
                              <option key={u} value={u} />
                            ))}
                          </datalist>
                        </div>

                        <div className="col-span-1 sm:col-span-3 space-y-1">
                          <Label className="text-[11px]">Coeficiente *</Label>
                          <Input
                            type="number"
                            step="0.0001"
                            min="0.0001"
                            required
                            value={manualCoef}
                            onChange={(e) => setManualCoef(e.target.value)}
                            className="h-8 text-xs font-mono text-right"
                          />
                        </div>

                        <div className="col-span-1 sm:col-span-3 space-y-1">
                          <Label className="text-[11px]">Valor Unit. (R$) *</Label>
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            required
                            value={manualUnitCost}
                            onChange={(e) => setManualUnitCost(e.target.value)}
                            className="h-8 text-xs font-mono text-right"
                          />
                        </div>

                        <div className="col-span-3 sm:col-span-3">
                          <Button type="submit" size="sm" className="w-full h-8 text-xs gap-1">
                            <Plus className="w-3.5 h-3.5" />
                            Inserir Item
                          </Button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <label className="flex items-center gap-2 cursor-pointer select-none">
                          <Checkbox
                            checked={saveToCatalog}
                            onCheckedChange={(checked) => setSaveToCatalog(checked === true)}
                          />
                          <span className="text-[11px] text-muted-foreground">
                            Salvar também no Catálogo Geral de Insumos para uso em outras obras
                          </span>
                        </label>

                        <span className="text-[11px] font-mono text-muted-foreground">
                          Parcial:{' '}
                          <strong className="text-foreground">
                            {formatCurrency(parseNumeric(manualCoef) * parseNumeric(manualUnitCost))}
                          </strong>
                        </span>
                      </div>
                    </form>
                  </TabsContent>
                </Tabs>
              </div>
            )}

            {/* TABELA DE INSUMOS DA COMPOSIÇÃO */}
            {compositions.length === 0 ? (
              <div className="p-6 text-center text-muted-foreground text-xs border border-dashed rounded-xl bg-muted/20 space-y-2">
                <p>
                  Este serviço foi cadastrado com valores globais e ainda não possui insumos detalhados.
                </p>
                {!showAddPanel && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowAddPanel(true)}
                    className="rounded-xl text-xs gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar Primeiro Insumo na Composição
                  </Button>
                )}
              </div>
            ) : (
              <div className="border rounded-2xl overflow-hidden divide-y divide-border/60 text-xs">
                <div className="grid grid-cols-12 bg-muted/80 p-2.5 font-semibold text-muted-foreground gap-1.5">
                  <span className="col-span-1">Tipo</span>
                  <span className="col-span-4">Insumo / Descrição</span>
                  <span className="col-span-1 text-center">Unid</span>
                  <span className="col-span-2 text-right">Coeficiente</span>
                  <span className="col-span-3 text-right">Unitário / Global</span>
                  <span className="col-span-1 text-right">Parcial</span>
                </div>

                {compositions.map((comp) => (
                  <CompositionInputRow
                    key={comp.id}
                    comp={comp}
                    onUpdateLocal={handleUpdateInputLocal}
                    onDelete={handleDeleteInput}
                    onUpdateGlobalPrice={updateInputPriceGlobally}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
