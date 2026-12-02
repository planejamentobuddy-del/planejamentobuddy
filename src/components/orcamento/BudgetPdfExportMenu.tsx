import React, { useState, useEffect } from 'react';
import { BudgetProject, BudgetProposalMeta } from '@/types/budget';
import { useBudget } from '@/hooks/useBudget';
import {
  exportBudgetToPdf,
  BudgetPdfMode,
  BudgetPdfPriceMode,
  BudgetPdfOrientation,
  BudgetPdfOptions,
} from '@/utils/exportPdf';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  FileText,
  ChevronDown,
  Layers,
  ListTree,
  SlidersHorizontal,
  Download,
  FileEdit,
} from 'lucide-react';
import { toast } from 'sonner';

interface BudgetPdfExportMenuProps {
  project: BudgetProject;
  /** Modo de visualização atual da tela ('selling' | 'cost') usado como referência */
  currentViewMode?: 'selling' | 'cost';
  /** Classes adicionais aplicadas ao botão principal */
  className?: string;
  /** Rótulo do botão (padrão: 'Proposta PDF') */
  label?: string;
}

export function BudgetPdfExportMenu({
  project,
  currentViewMode = 'selling',
  className = '',
  label = 'Proposta PDF',
}: BudgetPdfExportMenuProps) {
  const { updateProject } = useBudget();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'format' | 'proposal'>('format');

  // Opções de formato
  const [mode, setMode] = useState<BudgetPdfMode>('detailed');
  const [priceMode, setPriceMode] = useState<BudgetPdfPriceMode>('selling');
  const [orientation, setOrientation] = useState<BudgetPdfOrientation>('auto');
  const [includeAreaBreakdown, setIncludeAreaBreakdown] = useState<boolean>(true);
  const [includeDonutChart, setIncludeDonutChart] = useState<boolean>(true);
  const [includeCompositions, setIncludeCompositions] = useState<boolean>(false);
  const [includeSignatures, setIncludeSignatures] = useState<boolean>(true);

  // Textos da proposta (persistidos em project.proposalMeta)
  const [budgetNumber, setBudgetNumber] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [introduction, setIntroduction] = useState('');
  const [observations, setObservations] = useState('');
  const [proposalDeadline, setProposalDeadline] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');

  useEffect(() => {
    if (isModalOpen) {
      const m = project.proposalMeta || {};
      setBudgetNumber(m.budgetNumber || '');
      setClientPhone(m.clientPhone || '');
      setClientEmail(m.clientEmail || '');
      setIntroduction(m.introduction || '');
      setObservations(m.observations || '');
      setProposalDeadline(m.proposalDeadline || '');
      setPaymentTerms(m.paymentTerms || 'A negociar');
    }
  }, [isModalOpen, project.id, project.proposalMeta]);

  const runExport = (opts: BudgetPdfOptions, successMsg: string) => {
    try {
      exportBudgetToPdf(project, opts);
      toast.success(successMsg);
    } catch (e) {
      console.error('[BudgetPdfExportMenu] Erro ao gerar PDF:', e);
      toast.error('Erro ao gerar o PDF do orçamento.');
    }
  };

  const handleQuickSummary = () => {
    runExport(
      {
        mode: 'summary',
        priceMode: currentViewMode === 'cost' ? 'cost' : 'selling',
        orientation: 'portrait',
        includeAreaBreakdown: true,
        includeDonutChart: true,
        includeSignatures: true,
      },
      'PDF Sintético (Etapas Totais + Resumo por m²) gerado com sucesso!'
    );
  };

  const handleQuickDetailed = () => {
    runExport(
      {
        mode: 'detailed',
        priceMode: currentViewMode === 'cost' ? 'cost' : 'selling',
        orientation: 'auto',
        includeAreaBreakdown: true,
        includeDonutChart: true,
        includeCompositions: false,
        includeSignatures: true,
      },
      'PDF Completo (Tudo Aberto + Resumo por Etapa e m²) gerado com sucesso!'
    );
  };

  const handleCustomExport = () => {
    const proposalMeta: BudgetProposalMeta = {
      budgetNumber: budgetNumber.trim() || undefined,
      clientPhone: clientPhone.trim() || undefined,
      clientEmail: clientEmail.trim() || undefined,
      introduction: introduction.trim() || undefined,
      observations: observations.trim() || undefined,
      proposalDeadline: proposalDeadline.trim() || undefined,
      paymentTerms: paymentTerms.trim() || undefined,
    };

    // Persiste os dados da proposta no orçamento para futuras exportações
    updateProject(project.id, { proposalMeta });

    runExport(
      {
        mode,
        priceMode,
        orientation,
        includeAreaBreakdown: mode === 'summary' ? true : includeAreaBreakdown,
        includeDonutChart,
        includeCompositions: mode === 'detailed' ? includeCompositions : false,
        includeSignatures,
        proposalMetaOverride: proposalMeta,
      },
      mode === 'summary'
        ? 'PDF Sintético (Etapas Totais) gerado com sucesso!'
        : 'PDF Completo (Tudo Aberto) gerado com sucesso!'
    );
    setIsModalOpen(false);
  };

  const openCustomModal = (tab: 'format' | 'proposal' = 'format') => {
    setPriceMode(currentViewMode === 'cost' ? 'cost' : 'selling');
    setModalTab(tab);
    setIsModalOpen(true);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={`rounded-xl text-xs flex items-center gap-1.5 text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/5 ${className}`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{label}</span>
            <ChevronDown className="w-3 h-3 opacity-70" />
          </Button>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
            Exportar Proposta em PDF
          </DropdownMenuLabel>
          <DropdownMenuSeparator />

          <DropdownMenuItem
            onClick={handleQuickSummary}
            className="flex items-start gap-2.5 py-2.5 cursor-pointer"
          >
            <Layers className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <div className="flex flex-col">
              <span className="font-semibold text-xs">Etapas Totais (Sintético)</span>
              <span className="text-[11px] text-muted-foreground leading-tight">
                Capa, tabela por etapa e m², gráfico de rosca e observações
              </span>
            </div>
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={handleQuickDetailed}
            className="flex items-start gap-2.5 py-2.5 cursor-pointer"
          >
            <ListTree className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="flex flex-col">
              <span className="font-semibold text-xs">Tudo Aberto (Analítico Completo)</span>
              <span className="text-[11px] text-muted-foreground leading-tight">
                Capa, blocos por etapa (subetapas e itens), observações e resumo por m²
              </span>
            </div>
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuItem
            onClick={() => openCustomModal('format')}
            className="flex items-center gap-2 py-2 cursor-pointer text-xs font-medium"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-muted-foreground" />
            Personalizar opções do PDF...
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={() => openCustomModal('proposal')}
            className="flex items-center gap-2 py-2 cursor-pointer text-xs font-medium"
          >
            <FileEdit className="w-3.5 h-3.5 text-muted-foreground" />
            Editar textos da proposta (Introdução / Fora de Escopo)...
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="sm:max-w-[580px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <FileText className="w-4 h-4 text-rose-600" />
              Gerar PDF da Proposta Comercial
            </DialogTitle>
            <DialogDescription className="text-xs">
              Configure o formato e os textos da proposta de{' '}
              <strong className="text-foreground">{project.title}</strong>.
            </DialogDescription>
          </DialogHeader>

          <Tabs
            value={modalTab}
            onValueChange={(v) => setModalTab(v as 'format' | 'proposal')}
            className="w-full"
          >
            <TabsList className="grid w-full grid-cols-2 h-9">
              <TabsTrigger value="format" className="text-xs gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Formato & Colunas
              </TabsTrigger>
              <TabsTrigger value="proposal" className="text-xs gap-1.5">
                <FileEdit className="w-3.5 h-3.5" />
                Textos da Proposta
              </TabsTrigger>
            </TabsList>

            {/* ABA 1: FORMATO E COLUNAS */}
            <TabsContent value="format" className="space-y-4 pt-3">
              {/* 1. Nível de Detalhamento */}
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Nível de Detalhamento
                </Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setMode('summary')}
                    className={`text-left p-3.5 rounded-xl border-2 transition-all ${
                      mode === 'summary'
                        ? 'border-primary bg-primary/5 shadow-sm'
                        : 'border-border hover:border-primary/40 hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <Layers
                        className={`w-4 h-4 ${
                          mode === 'summary' ? 'text-primary' : 'text-muted-foreground'
                        }`}
                      />
                      <span className="font-bold text-xs text-foreground">
                        Etapas Totais
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      Capa + Tabela consolidada por Etapa e m² (M.O., Material, Equip., Terceirizados) + Gráfico + Observações.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('detailed')}
                    className={`text-left p-3.5 rounded-xl border-2 transition-all ${
                      mode === 'detailed'
                        ? 'border-primary bg-primary/5 shadow-sm'
                        : 'border-border hover:border-primary/40 hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <ListTree
                        className={`w-4 h-4 ${
                          mode === 'detailed' ? 'text-primary' : 'text-muted-foreground'
                        }`}
                      />
                      <span className="font-bold text-xs text-foreground">
                        Tudo Aberto
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      Capa + Blocos por Etapa (Subetapas, Itens e Total por Etapa) + Observações + Resumo por m² e Gráfico.
                    </p>
                  </button>
                </div>
              </div>

              {/* 2. Exibição de Valores */}
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Valores Exibidos
                </Label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setPriceMode('selling')}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium transition-all ${
                      priceMode === 'selling'
                        ? 'border-primary bg-primary/10 text-primary font-semibold'
                        : 'border-border text-muted-foreground hover:bg-muted/50'
                    }`}
                  >
                    Preço Venda (+BDI)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPriceMode('both')}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium transition-all ${
                      priceMode === 'both'
                        ? 'border-primary bg-primary/10 text-primary font-semibold'
                        : 'border-border text-muted-foreground hover:bg-muted/50'
                    }`}
                  >
                    Direto + Venda
                  </button>
                  <button
                    type="button"
                    onClick={() => setPriceMode('cost')}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium transition-all ${
                      priceMode === 'cost'
                        ? 'border-primary bg-primary/10 text-primary font-semibold'
                        : 'border-border text-muted-foreground hover:bg-muted/50'
                    }`}
                  >
                    Só Custo Direto
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {priceMode === 'selling' &&
                    'Ideal para enviar ao cliente: colunas limpas (Item, Qtde, Preço Unit., Preço Item) já com BDI.'}
                  {priceMode === 'both' &&
                    'Visão gerencial completa: exibe Custo Direto, BDI e Preço de Venda lado a lado.'}
                  {priceMode === 'cost' &&
                    'Visão técnica interna: exibe apenas os custos diretos sem incidência de BDI.'}
                </p>
              </div>

              {/* 3. Orientação da Página */}
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Orientação da Página
                </Label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'auto', label: 'Automática' },
                      { id: 'portrait', label: 'Retrato (A4)' },
                      { id: 'landscape', label: 'Paisagem (A4)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOrientation(opt.id)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                        orientation === opt.id
                          ? 'border-primary bg-primary/10 text-primary font-semibold'
                          : 'border-border text-muted-foreground hover:bg-muted/50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. Seções e Opções Adicionais */}
              <div className="space-y-2.5 pt-2 border-t">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Seções Incluídas no Relatório
                </Label>

                {mode === 'detailed' && (
                  <>
                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                      <Checkbox
                        checked={includeAreaBreakdown}
                        onCheckedChange={(checked) => setIncludeAreaBreakdown(checked === true)}
                      />
                      <span className="text-xs text-foreground">
                        Incluir anexo final "Orçamento por Etapa e Área de Obra" (valores por m²)
                      </span>
                    </label>

                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                      <Checkbox
                        checked={includeCompositions}
                        onCheckedChange={(checked) => setIncludeCompositions(checked === true)}
                      />
                      <span className="text-xs text-foreground">
                        Abrir insumos das composições dentro de cada serviço
                      </span>
                    </label>
                  </>
                )}

                {(mode === 'summary' || includeAreaBreakdown) && (
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <Checkbox
                      checked={includeDonutChart}
                      onCheckedChange={(checked) => setIncludeDonutChart(checked === true)}
                    />
                    <span className="text-xs text-foreground">
                      Incluir gráfico de rosca (distribuição percentual por etapa)
                    </span>
                  </label>
                )}

                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <Checkbox
                    checked={includeSignatures}
                    onCheckedChange={(checked) => setIncludeSignatures(checked === true)}
                  />
                  <span className="text-xs text-foreground">
                    Incluir bloco de assinaturas (Construtora e Cliente)
                  </span>
                </label>
              </div>
            </TabsContent>

            {/* ABA 2: TEXTOS DA PROPOSTA (CAPA E OBSERVAÇÕES) */}
            <TabsContent value="proposal" className="space-y-3.5 pt-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="pdf-num" className="text-xs">
                    Nº Orçamento
                  </Label>
                  <Input
                    id="pdf-num"
                    placeholder="Ex: 16"
                    value={budgetNumber}
                    onChange={(e) => setBudgetNumber(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pdf-phone" className="text-xs">
                    Telefone do Cliente
                  </Label>
                  <Input
                    id="pdf-phone"
                    placeholder="(85) 99999-9999"
                    value={clientPhone}
                    onChange={(e) => setClientPhone(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pdf-email" className="text-xs">
                    E-mail do Cliente
                  </Label>
                  <Input
                    id="pdf-email"
                    placeholder="financeiro@cliente.com"
                    value={clientEmail}
                    onChange={(e) => setClientEmail(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="pdf-intro" className="text-xs">
                  Introdução (Escopo do Projeto e Áreas — Página 1)
                </Label>
                <Textarea
                  id="pdf-intro"
                  rows={5}
                  placeholder={
                    'Escopo do Projeto:\n- Estrutura Principal em Concreto Armado;\n- Vedação em Alvenaria Cerâmica...\n\nÁreas:\n- Área Construída Total = ... m²'
                  }
                  value={introduction}
                  onChange={(e) => setIntroduction(e.target.value)}
                  className="text-xs resize-y"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="pdf-obs" className="text-xs">
                  Observações / Fora de Escopo (Final da Proposta)
                </Label>
                <Textarea
                  id="pdf-obs"
                  rows={5}
                  placeholder={
                    'Fora de Escopo:\n1- Paisagismo;\n2- Sistema Fotovoltaico;\n3- Móveis e Eletrodomésticos...'
                  }
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  className="text-xs resize-y"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="pdf-deadline" className="text-xs">
                    Prazo / Validade da Proposta
                  </Label>
                  <Input
                    id="pdf-deadline"
                    placeholder="Ex: 30/04/2026 ou 15 dias"
                    value={proposalDeadline}
                    onChange={(e) => setProposalDeadline(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pdf-payment" className="text-xs">
                    Condição de Pagamento
                  </Label>
                  <Input
                    id="pdf-payment"
                    placeholder="Ex: A negociar"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              <p className="text-[11px] text-muted-foreground">
                Os textos preenchidos aqui são salvos automaticamente neste orçamento ao gerar o PDF.
              </p>
            </TabsContent>
          </Tabs>

          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" size="sm" onClick={handleCustomExport} className="gap-1.5">
              <Download className="w-3.5 h-3.5" />
              Gerar PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
