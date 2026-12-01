import jsPDF from 'jspdf';
import autoTable, { UserOptions } from 'jspdf-autotable';
import {
  BudgetItem,
  BudgetProject,
  BudgetProposalMeta,
  BudgetStage,
  calculateBdiRate,
} from '@/types/budget';

export type BudgetPdfMode = 'summary' | 'detailed';
export type BudgetPdfPriceMode = 'both' | 'selling' | 'cost';
export type BudgetPdfOrientation = 'auto' | 'portrait' | 'landscape';

export interface BudgetPdfOptions {
  /** 'summary' = Etapas Totais (Sintético) | 'detailed' = Tudo Aberto (Etapas, Subetapas e Itens) */
  mode?: BudgetPdfMode;
  /** Quais colunas de valores exibir no PDF */
  priceMode?: BudgetPdfPriceMode;
  /** Orientação da página */
  orientation?: BudgetPdfOrientation;
  /** Inclui o quadro "Orçamento por Etapa e Área de Obra" + Gráfico de Rosca */
  includeAreaBreakdown?: boolean;
  /** Inclui o Gráfico de Rosca (Donut) junto ao resumo por etapa e área */
  includeDonutChart?: boolean;
  /** No modo 'detailed', expande também os insumos das composições de cada serviço */
  includeCompositions?: boolean;
  /** Inclui bloco de assinaturas no final */
  includeSignatures?: boolean;
  /** Sobrescrita opcional dos metadados da proposta (introdução, observações, prazo, etc.) */
  proposalMetaOverride?: BudgetProposalMeta;
}

const COMPANY_INFO = {
  name: 'BUDDY BOUTIQUE CONSTRUTORA',
  address: 'Estrada Cavalo Bravo, S/N, Andar 1 Sala 1, CRUZ - CE 62595-000',
  email: 'buddyconstrutora@gmail.com',
  phone: '(88) 98848-0555',
  instagram: '@buddy_construtora',
};

// Paleta Teal Buddy (nosso design)
const COLOR_TEAL: [number, number, number] = [15, 76, 92];
const COLOR_TEAL_LIGHT: [number, number, number] = [226, 240, 244];
const COLOR_AMBER: [number, number, number] = [217, 119, 6];
const COLOR_SLATE_900: [number, number, number] = [15, 23, 42];
const COLOR_SLATE_700: [number, number, number] = [51, 65, 85];
const COLOR_SLATE_500: [number, number, number] = [100, 116, 139];
const COLOR_SLATE_200: [number, number, number] = [226, 232, 240];
const COLOR_SLATE_100: [number, number, number] = [241, 245, 249];
const COLOR_SLATE_50: [number, number, number] = [248, 250, 252];
const COLOR_RED_TEXT: [number, number, number] = [185, 28, 28]; // red-700
const COLOR_RED_BG: [number, number, number] = [254, 242, 242]; // red-50
const COLOR_RED_BORDER: [number, number, number] = [254, 202, 202]; // red-200

const DONUT_COLORS = [
  '#0f4c5c', // Buddy Teal
  '#f97316', // orange-500
  '#06b6d4', // cyan-500
  '#3b82f6', // blue-500
  '#ef4444', // red-500
  '#10b981', // emerald-500
  '#8b5cf6', // purple-500
  '#f59e0b', // amber-500
  '#ec4899', // pink-500
  '#6366f1', // indigo-500
  '#14b8a6', // teal-500
  '#64748b', // slate-500
  '#84cc16', // lime-500
  '#0284c7', // sky-600
  '#e11d48', // rose-600
];

const COMP_TYPE_LABEL: Record<string, string> = {
  material: 'MAT',
  labor: 'M.O.',
  equipment: 'EQP',
  outsourced: 'TERC',
  other: 'OUT',
};

function formatCurrency(val: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);
}

function formatNumber(val: number, dec = 2): string {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).format(val || 0);
}

function formatPercent(val: number): string {
  return `${(val || 0).toFixed(2).replace('.', ',')}%`;
}

function getEffectiveItemUnitCost(item: BudgetItem): number {
  const calculatedUnitTotal =
    (item.unitCostMaterial || 0) +
    (item.unitCostLabor || 0) +
    (item.unitCostEquipment || 0) +
    (item.unitCostOutsourced || 0) +
    (item.unitCostOther || 0);
  return item.unitCostTotal || calculatedUnitTotal;
}

function getEffectiveItemBdi(item: BudgetItem, fallbackBdi: number): number {
  if (item.bdi !== undefined && item.bdi !== null && !isNaN(Number(item.bdi))) {
    return Number(item.bdi);
  }
  return fallbackBdi;
}

function getAllStageItems(stage: BudgetStage): BudgetItem[] {
  const subItems =
    stage.substages && stage.substages.length > 0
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

function getExtraDirectItems(stage: BudgetStage): BudgetItem[] {
  const subItems =
    stage.substages && stage.substages.length > 0
      ? stage.substages.flatMap((sub) => sub.items || [])
      : [];
  const directItems = stage.items || [];
  if (subItems.length > 0) {
    const subItemIds = new Set(subItems.map((i) => i.id));
    return directItems.filter((i) => !subItemIds.has(i.id));
  }
  return directItems;
}

interface ComputedStageStats {
  stage: BudgetStage;
  direct: number;
  selling: number;
  // Categorias no modo selecionado (direto ou com BDI proporcional)
  labor: number;
  material: number;
  equipment: number;
  others: number; // outsourced + other + eventual ajuste de unitCostTotal
  displayTotal: number;
}

type StageTableRowType = 'substage' | 'item' | 'composition';

interface StageTableRowMeta {
  type: StageTableRowType;
  code?: string;
  title?: string;
  notes?: string;
  isZero?: boolean;
}

/**
 * Gera um gráfico de rosca (Donut) de alta resolução em Canvas PNG para embutir no PDF.
 */
function renderDonutChartDataUrl(
  stageStats: ComputedStageStats[],
  grandDisplayTotal: number,
  totalArea: number
): string | null {
  if (typeof document === 'undefined' || grandDisplayTotal <= 0) return null;

  const slices = stageStats
    .filter((s) => s.displayTotal > 0)
    .map((s, idx) => ({
      code: s.stage.code,
      title: s.stage.title,
      value: s.displayTotal,
      pct: (s.displayTotal / grandDisplayTotal) * 100,
      perM2: totalArea > 0 ? s.displayTotal / totalArea : 0,
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
    }));

  if (slices.length === 0) return null;

  // Ordena para a legenda exibir as etapas mais relevantes primeiro
  const sortedForLegend = [...slices].sort((a, b) => b.value - a.value);
  const maxLegendItems = 10;
  const visibleLegend = sortedForLegend.slice(0, maxLegendItems);
  const remainingLegendCount = sortedForLegend.length - visibleLegend.length;

  const scale = 3; // Alta nitidez (DPI)
  const width = 760;
  const height = 270;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);

  // Fundo branco limpo
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Rosca à esquerda
  const cx = 135;
  const cy = height / 2;
  const outerR = 102;
  const innerR = 60;

  let startAngle = -Math.PI / 2;
  slices.forEach((slice) => {
    const sliceAngle = (slice.value / grandDisplayTotal) * Math.PI * 2;
    const endAngle = startAngle + sliceAngle;

    ctx.beginPath();
    ctx.arc(cx, cy, outerR, startAngle, endAngle);
    ctx.arc(cx, cy, innerR, endAngle, startAngle, true);
    ctx.closePath();
    ctx.fillStyle = slice.color;
    ctx.fill();

    // Separador sutil branco entre fatias
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    startAngle = endAngle;
  });

  // Texto central da rosca
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 9px Helvetica, Arial, sans-serif';
  ctx.fillText('TOTAL DA OBRA', cx, cy - 12);

  ctx.fillStyle = '#0f4c5c';
  ctx.font = 'bold 12px Helvetica, Arial, sans-serif';
  ctx.fillText(formatCurrency(grandDisplayTotal), cx, cy + 2);

  if (totalArea > 0) {
    ctx.fillStyle = '#d97706';
    ctx.font = 'bold 9.5px Helvetica, Arial, sans-serif';
    ctx.fillText(`${formatCurrency(grandDisplayTotal / totalArea)} / m²`, cx, cy + 16);
  }

  // Legenda em 2 colunas à direita
  const legendStartX = 268;
  const colWidth = 242;
  const rowHeight = 44;
  const itemsPerCol = Math.ceil(visibleLegend.length / 2);
  const startY = Math.max(24, (height - itemsPerCol * rowHeight) / 2 + 8);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  visibleLegend.forEach((item, idx) => {
    const col = idx < itemsPerCol ? 0 : 1;
    const row = col === 0 ? idx : idx - itemsPerCol;
    const x = legendStartX + col * colWidth;
    const y = startY + row * rowHeight;

    // Indicador colorido
    ctx.fillStyle = item.color;
    ctx.beginPath();
    ctx.roundRect(x, y + 2, 10, 10, 2.5);
    ctx.fill();

    // Título da etapa (truncado se longo)
    const rawTitle = `Etapa ${item.code} - ${item.title.toUpperCase()}`;
    const maxChars = 30;
    const labelTitle = rawTitle.length > maxChars ? `${rawTitle.slice(0, maxChars - 1)}…` : rawTitle;

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 10px Helvetica, Arial, sans-serif';
    ctx.fillText(labelTitle, x + 15, y);

    // Valor + %
    ctx.fillStyle = '#334155';
    ctx.font = '10px Helvetica, Arial, sans-serif';
    ctx.fillText(`${formatCurrency(item.value)} (${formatPercent(item.pct)})`, x + 15, y + 13);

    // Valor por m²
    if (totalArea > 0) {
      ctx.fillStyle = '#0f4c5c';
      ctx.font = 'bold 9.5px Helvetica, Arial, sans-serif';
      ctx.fillText(`${formatCurrency(item.perM2)} / m²`, x + 15, y + 26);
    }
  });

  if (remainingLegendCount > 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = 'italic 9px Helvetica, Arial, sans-serif';
    ctx.fillText(
      `+ ${remainingLegendCount} outra(s) etapa(s) listadas na tabela acima`,
      legendStartX,
      height - 16
    );
  }

  return canvas.toDataURL('image/png');
}

export function exportBudgetToPdf(project: BudgetProject, options: BudgetPdfOptions = {}) {
  const mode: BudgetPdfMode = options.mode ?? 'summary';
  const priceMode: BudgetPdfPriceMode = options.priceMode ?? 'selling';
  const includeAreaBreakdown = options.includeAreaBreakdown ?? true;
  const includeDonutChart = options.includeDonutChart ?? true;
  const includeCompositions = options.includeCompositions ?? false;
  const includeSignatures = options.includeSignatures ?? true;

  const meta: BudgetProposalMeta = {
    ...(project.proposalMeta || {}),
    ...(options.proposalMetaOverride || {}),
  };

  const resolvedOrientation: 'portrait' | 'landscape' =
    options.orientation && options.orientation !== 'auto'
      ? options.orientation
      : mode === 'detailed' && priceMode === 'both'
      ? 'landscape'
      : 'portrait';

  const doc = new jsPDF({
    orientation: resolvedOrientation,
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 16;

  const bdiRate = calculateBdiRate(project.bdiConfig);
  const area = project.totalArea || 0;
  const useSellingInBreakdown = priceMode !== 'cost';

  // ── CÁLCULOS CONSOLIDADOS POR ETAPA E CATEGORIA ──
  let totalDirect = 0;
  let totalSelling = 0;
  let totalItemsCount = 0;
  let grandLabor = 0;
  let grandMaterial = 0;
  let grandEquipment = 0;
  let grandOthers = 0;

  const stageStats: ComputedStageStats[] = project.stages.map((stage) => {
    let stageDirect = 0;
    let stageSelling = 0;
    let stageLabor = 0;
    let stageMaterial = 0;
    let stageEquipment = 0;
    let stageOthers = 0;

    const items = getAllStageItems(stage);
    totalItemsCount += items.length;

    items.forEach((it) => {
      const q = it.quantity || 0;
      const unitDirect = getEffectiveItemUnitCost(it);
      const itDirect = unitDirect * q;
      const effectiveBdi = getEffectiveItemBdi(it, bdiRate);
      const mult = useSellingInBreakdown ? 1 + effectiveBdi / 100 : 1;
      const itSelling = itDirect * (1 + effectiveBdi / 100);

      const lab = (it.unitCostLabor || 0) * q * mult;
      const mat = (it.unitCostMaterial || 0) * q * mult;
      const eq = (it.unitCostEquipment || 0) * q * mult;
      const outAndOth = ((it.unitCostOutsourced || 0) + (it.unitCostOther || 0)) * q * mult;
      const catSum = lab + mat + eq + outAndOth;
      const targetVal = itDirect * mult;
      // Se unitCostTotal foi preenchido manualmente sem quebrar nas categorias, aloca a diferença em Outros para fechar 100%
      const remainder = Math.max(0, targetVal - catSum);

      stageLabor += lab;
      stageMaterial += mat;
      stageEquipment += eq;
      stageOthers += outAndOth + remainder;
      stageDirect += itDirect;
      stageSelling += itSelling;
    });

    totalDirect += stageDirect;
    totalSelling += stageSelling;
    grandLabor += stageLabor;
    grandMaterial += stageMaterial;
    grandEquipment += stageEquipment;
    grandOthers += stageOthers;

    return {
      stage,
      direct: stageDirect,
      selling: stageSelling,
      labor: stageLabor,
      material: stageMaterial,
      equipment: stageEquipment,
      others: stageOthers,
      displayTotal: useSellingInBreakdown ? stageSelling : stageDirect,
    };
  });

  const grandDisplayTotal = useSellingInBreakdown ? totalSelling : totalDirect;
  const sellingPerM2 = area > 0 ? totalSelling / area : 0;
  const directPerM2 = area > 0 ? totalDirect / area : 0;

  // Helper para desenhar cabeçalho compacto de continuação (quando necessário)
  const ensureSpace = (currentY: number, neededHeight: number): number => {
    if (currentY + neededHeight > bottomLimit) {
      doc.addPage();
      return 18;
    }
    return currentY;
  };

  // Helper para desenhar bloco de texto multilinha com quebra automática entre páginas
  const renderCardTextSection = (
    title: string,
    text: string,
    startY: number
  ): number => {
    let y = ensureSpace(startY, 24);
    const padX = 4;
    const maxTextW = contentWidth - padX * 2;
    const rawParagraphs = text.split('\n');
    const allLines: string[] = [];

    rawParagraphs.forEach((para) => {
      if (para.trim() === '') {
        allLines.push('');
      } else {
        const wrapped = doc.splitTextToSize(para, maxTextW);
        allLines.push(...wrapped);
      }
    });

    const lineH = 4.2;
    // Se couber inteiro em uma página, desenha dentro de um card elegante (nosso design!)
    const cardHeight = 12 + allLines.length * lineH + 3;
    if (y + cardHeight <= bottomLimit) {
      doc.setFillColor(...COLOR_SLATE_50);
      doc.setDrawColor(...COLOR_SLATE_200);
      doc.setLineWidth(0.25);
      doc.roundedRect(marginX, y, contentWidth, cardHeight, 2, 2, 'FD');

      // Barra lateral Teal de acento (nosso design)
      doc.setFillColor(...COLOR_TEAL);
      doc.rect(marginX, y, 1.4, cardHeight, 'F');

      doc.setFontSize(9.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...COLOR_TEAL);
      doc.text(title, marginX + padX + 1.5, y + 6.5);

      doc.setFontSize(8.2);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...COLOR_SLATE_700);
      let textY = y + 12;
      allLines.forEach((line) => {
        if (line !== '') {
          doc.text(line, marginX + padX + 1.5, textY);
        }
        textY += lineH;
      });

      return y + cardHeight + 5;
    }

    // Caso o texto ultrapasse uma página (ex: 30 itens de "Fora de Escopo"), flui limpo por páginas
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...COLOR_TEAL);
    doc.text(title, marginX, y + 4);
    doc.setDrawColor(...COLOR_TEAL_LIGHT);
    doc.setLineWidth(0.4);
    doc.line(marginX, y + 6, pageWidth - marginX, y + 6);
    y += 11;

    doc.setFontSize(8.2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...COLOR_SLATE_700);

    allLines.forEach((line) => {
      if (y + lineH > bottomLimit) {
        doc.addPage();
        y = 18;
      }
      if (line !== '') {
        doc.text(line, marginX + 1, y);
      }
      y += lineH;
    });

    return y + 4;
  };

  // =========================================================================
  // PÁGINA 1 — CAPA / APRESENTAÇÃO DA PROPOSTA (ORGANIZAÇÃO DO PDF + NOSSO DESIGN)
  // =========================================================================

  // 1. Cabeçalho Institucional Buddy Boutique Construtora (nosso design Teal)
  doc.setFillColor(...COLOR_TEAL);
  doc.rect(0, 0, pageWidth, 28, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text(COMPANY_INFO.name, marginX, 11);

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  const headerSub =
    mode === 'summary'
      ? 'PROPOSTA COMERCIAL & ORÇAMENTO SINTÉTICO POR ETAPAS'
      : 'PROPOSTA COMERCIAL & ORÇAMENTO ANALÍTICO COMPLETO';
  doc.text(headerSub, marginX, 17);
  doc.setTextColor(203, 213, 225);
  doc.setFontSize(7);
  doc.text(COMPANY_INFO.address, marginX, 23);

  // Dados de contato à direita no header
  const rightContacts = [COMPANY_INFO.email, COMPANY_INFO.phone, COMPANY_INFO.instagram];
  doc.setFontSize(7.5);
  doc.setTextColor(226, 240, 244);
  rightContacts.forEach((line, idx) => {
    doc.text(line, pageWidth - marginX - doc.getTextWidth(line), 10 + idx * 5);
  });

  // 2. Faixa Nº Orçamento (esquerda) & Emissão (direita)
  let currentY = 35;
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...COLOR_SLATE_700);
  const budgetNoText = meta.budgetNumber
    ? `Nº Orçamento: ${meta.budgetNumber}`
    : `Ref.: ${project.id.slice(0, 12).toUpperCase()}`;
  doc.text(budgetNoText, marginX, currentY);

  const emissionText = `Emissão: ${new Date().toLocaleDateString('pt-BR')}`;
  doc.text(emissionText, pageWidth - marginX - doc.getTextWidth(emissionText), currentY);

  // 3. Título Principal Centralizado: "Proposta Comercial - {Obra}"
  currentY += 9;
  doc.setFontSize(13.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...COLOR_SLATE_900);
  const mainTitle = `Proposta Comercial — ${project.title}`;
  doc.text(mainTitle, pageWidth / 2, currentY, { align: 'center' });

  doc.setDrawColor(...COLOR_AMBER);
  doc.setLineWidth(0.6);
  doc.line(pageWidth / 2 - 28, currentY + 2.5, pageWidth / 2 + 28, currentY + 2.5);

  currentY += 9;

  // 4. Cards de Resumo Financeiro (nosso design Buddy!)
  const cardH = 18;
  const cardGap = 4;
  const cardW = (contentWidth - cardGap * 2) / 3;

  interface SummaryCard {
    label: string;
    value: string;
    sub?: string;
    color: [number, number, number];
  }

  let cards: SummaryCard[] = [];
  if (priceMode === 'both') {
    cards = [
      {
        label: 'CUSTO DIRETO TOTAL',
        value: formatCurrency(totalDirect),
        sub: directPerM2 > 0 ? `${formatCurrency(directPerM2)} / m²` : undefined,
        color: COLOR_TEAL,
      },
      {
        label: 'TAXA DE BDI PADRÃO',
        value: formatPercent(bdiRate),
        sub: `${project.stages.length} etapas · ${totalItemsCount} serviços`,
        color: COLOR_TEAL,
      },
      {
        label: 'PREÇO TOTAL DA PROPOSTA',
        value: formatCurrency(totalSelling),
        sub: sellingPerM2 > 0 ? `${formatCurrency(sellingPerM2)} / m²` : undefined,
        color: COLOR_AMBER,
      },
    ];
  } else if (priceMode === 'selling') {
    cards = [
      {
        label: 'VALOR TOTAL DA PROPOSTA',
        value: formatCurrency(totalSelling),
        sub: 'Valores finais com BDI incluso',
        color: COLOR_AMBER,
      },
      {
        label: area > 0 ? 'VALOR POR m²' : 'ESTRUTURA DA OBRA',
        value: area > 0 ? `${formatCurrency(sellingPerM2)} / m²` : `${project.stages.length} etapas`,
        sub: area > 0 ? `Área construída: ${formatNumber(area, 2)} m²` : `${totalItemsCount} itens orçados`,
        color: COLOR_TEAL,
      },
      {
        label: 'ESCOPO ORÇADO',
        value: `${project.stages.length} Etapas`,
        sub: `${totalItemsCount} serviços detalhados`,
        color: COLOR_TEAL,
      },
    ];
  } else {
    cards = [
      {
        label: 'CUSTO DIRETO TOTAL',
        value: formatCurrency(totalDirect),
        sub: 'Sem incidência de BDI',
        color: COLOR_TEAL,
      },
      {
        label: area > 0 ? 'CUSTO DIRETO POR m²' : 'TAXA BDI REFERÊNCIA',
        value: area > 0 ? `${formatCurrency(directPerM2)} / m²` : formatPercent(bdiRate),
        sub: area > 0 ? `Área construída: ${formatNumber(area, 2)} m²` : 'Configurada na obra',
        color: COLOR_TEAL,
      },
      {
        label: 'ESCOPO ORÇADO',
        value: `${project.stages.length} Etapas`,
        sub: `${totalItemsCount} serviços detalhados`,
        color: COLOR_TEAL,
      },
    ];
  }

  cards.forEach((card, idx) => {
    const x = marginX + idx * (cardW + cardGap);
    doc.setFillColor(...COLOR_SLATE_100);
    doc.roundedRect(x, currentY, cardW, cardH, 2, 2, 'F');

    doc.setFontSize(6.8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...COLOR_SLATE_500);
    doc.text(card.label, x + 3.5, currentY + 5);

    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(card.color[0], card.color[1], card.color[2]);
    doc.text(card.value, x + 3.5, currentY + 11.5);

    if (card.sub) {
      doc.setFontSize(6.8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...COLOR_SLATE_500);
      doc.text(card.sub, x + 3.5, currentY + 15.6);
    }
  });

  currentY += cardH + 6;

  // 5. Bloco "Introdução" (Escopo do Projeto e Áreas — igual à Página 1 do PDF)
  const defaultIntroLines = [
    `Escopo do Projeto:`,
    `Execução de obra civil referente ao empreendimento "${project.title}", localizado em ${project.location || 'local a definir'}.`,
    area > 0 ? `Área Construída Total: ${formatNumber(area, 2)} m².` : '',
    project.dateBase ? `Referência / Data-Base: ${project.dateBase}.` : '',
    `O orçamento está estruturado em ${project.stages.length} etapa(s) construtiva(s) totalizando ${totalItemsCount} item(ns) de serviço.`,
    '',
    'OBS: Demais informações e especificações técnicas constam na Planilha Orçamentária a seguir.',
  ]
    .filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''))
    .join('\n');

  const introText = meta.introduction && meta.introduction.trim() ? meta.introduction.trim() : defaultIntroLines;
  currentY = renderCardTextSection('Introdução', introText, currentY);

  // 6. Bloco "Dados do Cliente" (igual à Página 1 do PDF)
  const clientLines = [
    `Nome: ${project.clientName || 'Não informado'}`,
    `Endereço / Localização: ${project.location || 'Não informado'}`,
    `Obra: ${project.title}`,
    meta.clientPhone ? `Telefone: ${meta.clientPhone}` : '',
    meta.clientEmail ? `E-mail: ${meta.clientEmail}` : '',
    area > 0 ? `Área Construída: ${formatNumber(area, 2)} m²` : '',
    project.dateBase ? `Data-Base: ${project.dateBase}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  currentY = renderCardTextSection('Dados do Cliente', clientLines, currentY);

  // =========================================================================
  // HELPER: RENDERIZAR QUADRO "ORÇAMENTO POR ETAPA E ÁREA DE OBRA" + DONUT
  // (Páginas 33-36 do PDF referência, adaptado ao nosso design Teal Buddy)
  // =========================================================================
  const renderAreaBreakdownAndDonut = (startOnNewPage: boolean) => {
    if (startOnNewPage) {
      doc.addPage();
      currentY = 18;
    } else {
      currentY = ensureSpace(currentY, 55);
    }

    // Título da seção
    doc.setFontSize(11.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...COLOR_TEAL);
    doc.text('Orçamento por Etapa e Área de Obra', marginX, currentY);

    const modeBadge = useSellingInBreakdown ? 'Modo: Preço (+BDI)' : 'Modo: Custo Direto';
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...COLOR_SLATE_500);
    doc.text(modeBadge, pageWidth - marginX - doc.getTextWidth(modeBadge), currentY);

    doc.setDrawColor(...COLOR_TEAL);
    doc.setLineWidth(0.5);
    doc.line(marginX, currentY + 2.2, pageWidth - marginX, currentY + 2.2);
    currentY += 6;

    const formatCellWithPerM2 = (val: number) => {
      if (area > 0) {
        return `${formatCurrency(val)}\n${formatCurrency(val / area)} / m²`;
      }
      return formatCurrency(val);
    };

    const breakdownHead = [
      'Etapa',
      'Mão de Obra',
      'Material',
      'Equipamento',
      'Outros',
      useSellingInBreakdown ? 'Preço Total' : 'Custo Total',
      '% Obra',
    ];

    const breakdownBody: any[][] = stageStats.map((st) => {
      const pct = grandDisplayTotal > 0 ? (st.displayTotal / grandDisplayTotal) * 100 : 0;
      return [
        `Etapa ${st.stage.code}  ${st.stage.title.toUpperCase()}`,
        formatCellWithPerM2(st.labor),
        formatCellWithPerM2(st.material),
        formatCellWithPerM2(st.equipment),
        formatCellWithPerM2(st.others),
        formatCellWithPerM2(st.displayTotal),
        formatPercent(pct),
      ];
    });

    const totalRowIndex = breakdownBody.length;
    breakdownBody.push([
      'TOTAL GERAL',
      formatCellWithPerM2(grandLabor),
      formatCellWithPerM2(grandMaterial),
      formatCellWithPerM2(grandEquipment),
      formatCellWithPerM2(grandOthers),
      formatCellWithPerM2(grandDisplayTotal),
      '100,00%',
    ]);

    const isLandscape = pageWidth > 220;
    const numColW = isLandscape ? 32 : 24;
    const totalColW = isLandscape ? 35 : 26;
    const pctColW = isLandscape ? 18 : 14;

    autoTable(doc, {
      startY: currentY,
      margin: { left: marginX, right: marginX, bottom: 16 },
      head: [breakdownHead],
      body: breakdownBody,
      theme: 'striped',
      styles: {
        fontSize: isLandscape ? 7.5 : 6.6,
        cellPadding: { top: 2.3, bottom: 2.3, left: 2, right: 2 },
        lineColor: COLOR_SLATE_200,
        lineWidth: 0.15,
        textColor: COLOR_SLATE_900,
        valign: 'middle',
      },
      headStyles: {
        fillColor: COLOR_TEAL,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: isLandscape ? 7.8 : 7,
        halign: 'center',
      },
      alternateRowStyles: {
        fillColor: COLOR_SLATE_50,
      },
      columnStyles: {
        0: { cellWidth: 'auto', halign: 'left', fontStyle: 'bold' },
        1: { cellWidth: numColW, halign: 'right' },
        2: { cellWidth: numColW, halign: 'right' },
        3: { cellWidth: numColW, halign: 'right' },
        4: { cellWidth: numColW, halign: 'right' },
        5: { cellWidth: totalColW, halign: 'right', fontStyle: 'bold' },
        6: { cellWidth: pctColW, halign: 'center', fontStyle: 'bold' },
      },
      didParseCell: (hookData) => {
        if (hookData.section === 'body' && hookData.row.index === totalRowIndex) {
          hookData.cell.styles.fillColor = COLOR_TEAL;
          hookData.cell.styles.textColor = [255, 255, 255];
          hookData.cell.styles.fontStyle = 'bold';
          hookData.cell.styles.fontSize = isLandscape ? 7.8 : 7;
        } else if (hookData.section === 'body' && hookData.row.index < stageStats.length) {
          const st = stageStats[hookData.row.index];
          if (st && st.displayTotal <= 0) {
            hookData.cell.styles.fillColor = COLOR_RED_BG;
            hookData.cell.styles.textColor = COLOR_RED_TEXT;
          }
        }
      },
    });

    currentY = ((doc as any).lastAutoTable?.finalY || currentY + 40) + 8;

    // Gráfico de Rosca (Donut Chart) logo abaixo da tabela
    if (includeDonutChart && grandDisplayTotal > 0) {
      const chartImg = renderDonutChartDataUrl(stageStats, grandDisplayTotal, area);
      if (chartImg) {
        const imgW = Math.min(contentWidth, 185);
        const imgH = (imgW * 270) / 760;
        const needed = imgH + 14;
        currentY = ensureSpace(currentY, needed);

        doc.setFontSize(9.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...COLOR_TEAL);
        doc.text('Distribuição Gráfica do Orçamento por Etapa', marginX, currentY);
        currentY += 3;

        const imgX = marginX + (contentWidth - imgW) / 2;
        doc.setDrawColor(...COLOR_SLATE_200);
        doc.setLineWidth(0.25);
        doc.roundedRect(imgX - 1, currentY, imgW + 2, imgH + 2, 2, 2, 'S');
        doc.addImage(chartImg, 'PNG', imgX, currentY + 1, imgW, imgH);
        currentY += imgH + 8;
      }
    }
  };

  // =========================================================================
  // HELPER: RENDERIZAR OBSERVAÇÕES + PRAZO + CARD TOTAL + ASSINATURAS
  // (Páginas 31-32 do PDF referência, adaptado ao nosso design Teal Buddy)
  // =========================================================================
  const renderObservationsAndFooterSummary = () => {
    // Observações / Fora de Escopo
    const defaultObs = [
      '• Preços válidos conforme prazo informado abaixo, sujeitos a revisão após o vencimento.',
      '• Composição de BDI e encargos sociais calculados conforme critérios técnicos de engenharia.',
      '• Eventuais alterações de projeto ou serviços adicionais não contemplados nesta planilha serão objeto de aditivo.',
    ].join('\n');

    const obsText = meta.observations && meta.observations.trim() ? meta.observations.trim() : defaultObs;
    currentY = renderCardTextSection('Observações', obsText, currentY);

    // Prazo da Proposta
    const deadlineText = meta.proposalDeadline?.trim() || '15 dias a partir da data de emissão';
    currentY = ensureSpace(currentY, 26);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...COLOR_SLATE_700);
    doc.text(`Prazo da Proposta: ${deadlineText}`, marginX, currentY + 2);
    currentY += 7;

    // Card TOTAL Geral destacado (igual à pág. 32 do PDF, com nosso design Teal + Âmbar!)
    const totalBoxH = priceMode === 'both' ? 22 : 18;
    currentY = ensureSpace(currentY, totalBoxH + 6);

    doc.setFillColor(...COLOR_TEAL);
    doc.roundedRect(marginX, currentY, contentWidth, totalBoxH, 2.5, 2.5, 'F');

    // Lado esquerdo: Condição de Pagamento
    const paymentText = meta.paymentTerms?.trim() || 'A negociar';
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(226, 240, 244);
    doc.text('Condição de Pagamento:', marginX + 5, currentY + 7);
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(255, 255, 255);
    doc.text(paymentText, marginX + 5, currentY + 13);

    // Lado direito: TOTAL Geral
    const totalLabel =
      priceMode === 'cost'
        ? `TOTAL (CUSTO DIRETO): ${formatCurrency(totalDirect)}`
        : `TOTAL: ${formatCurrency(totalSelling)}`;
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(253, 224, 71); // destaque dourado/âmbar suave sobre o Teal
    doc.text(totalLabel, pageWidth - marginX - 5, currentY + (priceMode === 'both' ? 8.5 : 10.5), {
      align: 'right',
    });

    if (priceMode === 'both') {
      const subDirect = `Custo Direto: ${formatCurrency(totalDirect)}  |  BDI Padrão: ${formatPercent(bdiRate)}`;
      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(226, 240, 244);
      doc.text(subDirect, pageWidth - marginX - 5, currentY + 15.5, { align: 'right' });
    } else if (area > 0) {
      const perM2Label = `${formatCurrency(grandDisplayTotal / area)} / m²`;
      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(226, 240, 244);
      doc.text(perM2Label, pageWidth - marginX - 5, currentY + 15, { align: 'right' });
    }

    currentY += totalBoxH + 10;

    // Assinaturas (opcional)
    if (includeSignatures) {
      const sigHeight = 32;
      currentY = ensureSpace(currentY, sigHeight);

      const lineY = currentY + 16;
      const sigWidth = Math.min(76, (contentWidth - 24) / 2);
      const rightSigX = pageWidth - marginX - sigWidth;

      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.3);
      doc.line(marginX, lineY, marginX + sigWidth, lineY);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...COLOR_SLATE_700);
      doc.text('Buddy Boutique Construtora', marginX, lineY + 4.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...COLOR_SLATE_500);
      doc.text('Responsável Técnico / Engenharia', marginX, lineY + 8.5);

      doc.line(rightSigX, lineY, rightSigX + sigWidth, lineY);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...COLOR_SLATE_700);
      doc.text(project.clientName || 'Cliente', rightSigX, lineY + 4.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...COLOR_SLATE_500);
      doc.text('De Acordo / Aceite da Proposta', rightSigX, lineY + 8.5);

      currentY = lineY + 12;
    }
  };

  // =========================================================================
  // FLUXO CONFORME MODO ESCOLHIDO
  // =========================================================================

  if (mode === 'summary') {
    // ── MODO ETAPAS TOTAIS (SINTÉTICO) ──
    // Página 2: Orçamento por Etapa e Área de Obra + Gráfico Donut
    renderAreaBreakdownAndDonut(true);
    // Seguido de Observações, Prazo, Card TOTAL e Assinaturas
    renderObservationsAndFooterSummary();
  } else {
    // ── MODO TUDO ABERTO (ANALÍTICO — ORGANIZADO EM BLOCOS POR ETAPA COMO NO PDF) ──
    doc.addPage();
    currentY = 16;

    // Título da seção "Serviço" (igual à Página 2 do PDF)
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...COLOR_TEAL);
    doc.text('Serviço', marginX, currentY);
    doc.setDrawColor(...COLOR_TEAL);
    doc.setLineWidth(0.5);
    doc.line(marginX, currentY + 2, pageWidth - marginX, currentY + 2);
    currentY += 6;

    // Conta itens com valor zerado para exibir legenda visual clara ao cliente
    let zeroItemsCount = 0;
    project.stages.forEach((st) => {
      getAllStageItems(st).forEach((it) => {
        const val = getEffectiveItemUnitCost(it) * (it.quantity || 0);
        if (val <= 0) zeroItemsCount++;
      });
    });

    if (zeroItemsCount > 0) {
      const legendH = 8;
      doc.setFillColor(...COLOR_RED_BG);
      doc.setDrawColor(...COLOR_RED_BORDER);
      doc.setLineWidth(0.25);
      doc.roundedRect(marginX, currentY, contentWidth, legendH, 1.5, 1.5, 'FD');

      doc.setFillColor(...COLOR_RED_TEXT);
      doc.roundedRect(marginX + 3, currentY + 2.4, 3.2, 3.2, 0.6, 0.6, 'F');

      doc.setFontSize(7.6);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...COLOR_RED_TEXT);
      doc.text(
        `Atenção: ${zeroItemsCount} item(ns) destacado(s) em vermelho consta(m) no escopo com valor zerado (aguardando definição ou orçamento).`,
        marginX + 8.5,
        currentY + 5.2
      );
      currentY += legendH + 4;
    } else {
      currentY += 2;
    }

    const headRow =
      priceMode === 'both'
        ? ['Item', 'Qtde', 'Unit. Direto', 'Total Direto', 'BDI', 'Preço Unit.', 'Preço Item']
        : priceMode === 'selling'
        ? ['Item', 'Qtde', 'Preço Unit.', 'Preço Item']
        : ['Item', 'Qtde', 'Custo Unit.', 'Custo Item'];

    const isLandscape = pageWidth > 220;
    const columnStyles: UserOptions['columnStyles'] =
      priceMode === 'both'
        ? {
            0: { cellWidth: 'auto', halign: 'left' },
            1: { cellWidth: isLandscape ? 25 : 20, halign: 'right' },
            2: { cellWidth: isLandscape ? 26 : 21, halign: 'right' },
            3: { cellWidth: isLandscape ? 28 : 22, halign: 'right' },
            4: { cellWidth: isLandscape ? 14 : 12, halign: 'center' },
            5: { cellWidth: isLandscape ? 26 : 21, halign: 'right' },
            6: { cellWidth: isLandscape ? 29 : 23, halign: 'right', fontStyle: 'bold' },
          }
        : {
            0: { cellWidth: 'auto', halign: 'left' },
            1: { cellWidth: 26, halign: 'right' },
            2: { cellWidth: 28, halign: 'right' },
            3: { cellWidth: 31, halign: 'right', fontStyle: 'bold' },
          };

    stageStats.forEach((stStat) => {
      const { stage } = stStat;
      const pctStage =
        grandDisplayTotal > 0 ? (stStat.displayTotal / grandDisplayTotal) * 100 : 0;

      // Garante que o cabeçalho da etapa não fique órfão no fim da página
      currentY = ensureSpace(currentY, 34);

      // Faixa de Título da Etapa (Nosso Design Teal Buddy!)
      const stageHeaderH = 8;
      doc.setFillColor(...COLOR_TEAL);
      doc.roundedRect(marginX, currentY, contentWidth, stageHeaderH, 1.5, 1.5, 'F');

      doc.setFontSize(8.8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(255, 255, 255);
      const stageTitle = `Etapa ${stage.code}: ${stage.title.toUpperCase()}`;
      doc.text(stageTitle, marginX + 3.5, currentY + 5.3);

      const pctLabel = `${formatPercent(pctStage)} da obra`;
      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(226, 240, 244);
      doc.text(pctLabel, pageWidth - marginX - 3.5, currentY + 5.3, { align: 'right' });

      currentY += stageHeaderH + 1.5;

      const bodyRows: any[][] = [];
      const rowMeta: StageTableRowMeta[] = [];

      const pushSubstageRow = (
        code: string,
        title: string,
        subDirect: number,
        subSelling: number
      ) => {
        const label = `${code}   ${title}`;
        if (priceMode === 'both') {
          bodyRows.push([
            label,
            '',
            '',
            formatCurrency(subDirect),
            '',
            '',
            formatCurrency(subSelling),
          ]);
        } else if (priceMode === 'selling') {
          bodyRows.push([label, '', '', formatCurrency(subSelling)]);
        } else {
          bodyRows.push([label, '', '', formatCurrency(subDirect)]);
        }
        rowMeta.push({ type: 'substage', code, title });
      };

      const pushItemRow = (item: BudgetItem) => {
        const q = item.quantity || 0;
        const unitDirect = getEffectiveItemUnitCost(item);
        const itemDirect = unitDirect * q;
        const effectiveBdi = getEffectiveItemBdi(item, bdiRate);
        const unitSelling = unitDirect * (1 + effectiveBdi / 100);
        const itemSelling = itemDirect * (1 + effectiveBdi / 100);
        const isZeroValue = (priceMode === 'cost' ? itemDirect : itemSelling) <= 0;

        const mainText = `${item.code}   ${item.description}`;
        const notesText = item.notes && item.notes.trim() ? item.notes.trim() : '';
        const fullItemText = notesText ? `${mainText}\n       ${notesText}` : mainText;
        const qtyWithUnit = `${formatNumber(q, 2)} ${(item.unit || '').toUpperCase()}`.trim();

        if (priceMode === 'both') {
          bodyRows.push([
            fullItemText,
            qtyWithUnit,
            formatCurrency(unitDirect),
            formatCurrency(itemDirect),
            `${effectiveBdi.toFixed(1).replace('.', ',')}%`,
            formatCurrency(unitSelling),
            formatCurrency(itemSelling),
          ]);
        } else if (priceMode === 'selling') {
          bodyRows.push([
            fullItemText,
            qtyWithUnit,
            formatCurrency(unitSelling),
            formatCurrency(itemSelling),
          ]);
        } else {
          bodyRows.push([
            fullItemText,
            qtyWithUnit,
            formatCurrency(unitDirect),
            formatCurrency(itemDirect),
          ]);
        }
        rowMeta.push({
          type: 'item',
          code: item.code,
          title: item.description,
          notes: notesText || undefined,
          isZero: isZeroValue,
        });

        // Insumos da composição (opcional)
        if (includeCompositions && item.composition && item.composition.length > 0) {
          item.composition.forEach((comp) => {
            const compTag = COMP_TYPE_LABEL[comp.type] || comp.type.toUpperCase();
            const compTotalDirect = (comp.coefficient || 0) * (comp.unitCost || 0) * q;
            const compTotalSelling = compTotalDirect * (1 + effectiveBdi / 100);
            const compLabel = `      ↳ [${compTag}] ${comp.description} (coef: ${formatNumber(comp.coefficient, 4)})`;
            const compQty = `${formatNumber((comp.coefficient || 0) * q, 2)} ${(comp.unit || '').toUpperCase()}`.trim();

            if (priceMode === 'both') {
              bodyRows.push([
                compLabel,
                compQty,
                formatCurrency(comp.unitCost || 0),
                formatCurrency(compTotalDirect),
                '',
                '',
                formatCurrency(compTotalSelling),
              ]);
            } else if (priceMode === 'selling') {
              bodyRows.push([
                compLabel,
                compQty,
                formatCurrency((comp.unitCost || 0) * (1 + effectiveBdi / 100)),
                formatCurrency(compTotalSelling),
              ]);
            } else {
              bodyRows.push([
                compLabel,
                compQty,
                formatCurrency(comp.unitCost || 0),
                formatCurrency(compTotalDirect),
              ]);
            }
            rowMeta.push({ type: 'composition' });
          });
        }
      };

      const substages = stage.substages || [];
      if (substages.length > 0) {
        substages.forEach((sub) => {
          let subDirect = 0;
          let subSelling = 0;
          const subItems = sub.items || [];
          subItems.forEach((it) => {
            const unitDirect = getEffectiveItemUnitCost(it);
            const itDirect = unitDirect * (it.quantity || 0);
            const effBdi = getEffectiveItemBdi(it, bdiRate);
            subDirect += itDirect;
            subSelling += itDirect * (1 + effBdi / 100);
          });

          pushSubstageRow(sub.code, sub.title, subDirect, subSelling);
          subItems.forEach((it) => pushItemRow(it));
        });

        // Itens diretos extras que não pertençam a nenhuma subetapa
        const extraDirect = getExtraDirectItems(stage);
        extraDirect.forEach((it) => pushItemRow(it));
      } else {
        const directItems = stage.items || [];
        directItems.forEach((it) => pushItemRow(it));
      }

      if (bodyRows.length === 0) {
        bodyRows.push(
          priceMode === 'both'
            ? ['Nenhum serviço cadastrado nesta etapa.', '', '', '', '', '', '']
            : ['Nenhum serviço cadastrado nesta etapa.', '', '', '']
        );
        rowMeta.push({ type: 'composition' });
      }

      autoTable(doc, {
        startY: currentY,
        margin: { left: marginX, right: marginX, bottom: 16 },
        head: [headRow],
        body: bodyRows,
        theme: 'plain',
        styles: {
          fontSize: priceMode === 'both' ? 7 : 7.6,
          cellPadding: { top: 2.1, bottom: 2.1, left: 2.2, right: 2.2 },
          lineColor: COLOR_SLATE_200,
          lineWidth: { bottom: 0.2, top: 0, left: 0, right: 0 },
          overflow: 'linebreak',
          textColor: COLOR_SLATE_900,
          valign: 'middle',
        },
        headStyles: {
          fillColor: COLOR_SLATE_100,
          textColor: COLOR_SLATE_700,
          fontStyle: 'bold',
          fontSize: priceMode === 'both' ? 7.2 : 7.8,
          lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
          lineColor: COLOR_TEAL,
        },
        columnStyles,
        didParseCell: (hookData) => {
          if (hookData.section === 'head' && hookData.column.index > 0) {
            hookData.cell.styles.halign = hookData.column.index === 4 && priceMode === 'both' ? 'center' : 'right';
          }
          if (hookData.section !== 'body') return;
          const m = rowMeta[hookData.row.index];
          if (!m) return;

          if (m.type === 'substage') {
            hookData.cell.styles.fillColor = COLOR_TEAL_LIGHT;
            hookData.cell.styles.textColor = COLOR_TEAL;
            hookData.cell.styles.fontStyle = 'bold';
            hookData.cell.styles.lineColor = COLOR_TEAL;
            hookData.cell.styles.lineWidth = { bottom: 0.35, top: 0.2, left: 0, right: 0 };
          } else if (m.type === 'item' && m.isZero) {
            hookData.cell.styles.fillColor = COLOR_RED_BG;
            hookData.cell.styles.textColor = COLOR_RED_TEXT;
            hookData.cell.styles.lineColor = COLOR_RED_BORDER;
            if (hookData.column.index >= (priceMode === 'both' ? 5 : 2)) {
              hookData.cell.styles.fontStyle = 'bold';
            }
          } else if (m.type === 'composition') {
            hookData.cell.styles.fillColor = COLOR_SLATE_50;
            hookData.cell.styles.textColor = COLOR_SLATE_500;
            hookData.cell.styles.fontStyle = 'italic';
            hookData.cell.styles.fontSize = 6.5;
          }
        },
      });

      currentY = ((doc as any).lastAutoTable?.finalY || currentY + 15) + 2;

      // Cartão de Total da Etapa alinhado à direita (organização do PDF + nosso design!)
      const stageBoxH = priceMode === 'both' ? 12 : 9.5;
      const stageBoxW = priceMode === 'both' ? 96 : 64;
      currentY = ensureSpace(currentY, stageBoxH + 4);

      const boxX = pageWidth - marginX - stageBoxW;
      doc.setFillColor(...COLOR_SLATE_100);
      doc.setDrawColor(...COLOR_SLATE_200);
      doc.setLineWidth(0.25);
      doc.roundedRect(boxX, currentY, stageBoxW, stageBoxH, 2, 2, 'FD');

      // Pequeno acento Teal na lateral direita do card de total da etapa
      doc.setFillColor(...COLOR_TEAL);
      doc.rect(boxX + stageBoxW - 1.5, currentY, 1.5, stageBoxH, 'F');

      if (priceMode === 'both') {
        doc.setFontSize(8.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...COLOR_TEAL);
        doc.text(
          `Total Proposta: ${formatCurrency(stStat.selling)}`,
          boxX + stageBoxW - 4,
          currentY + 5,
          { align: 'right' }
        );
        doc.setFontSize(7.2);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...COLOR_SLATE_500);
        doc.text(
          `Custo Direto: ${formatCurrency(stStat.direct)}`,
          boxX + stageBoxW - 4,
          currentY + 9.5,
          { align: 'right' }
        );
      } else {
        doc.setFontSize(9);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...COLOR_TEAL);
        const stTotalTxt = `Total: ${formatCurrency(stStat.displayTotal)}`;
        doc.text(stTotalTxt, boxX + stageBoxW - 4, currentY + 6.2, { align: 'right' });
      }

      currentY += stageBoxH + 7;
    });

    // Observações (Fora de Escopo) + Prazo + Card TOTAL Geral + Assinaturas
    renderObservationsAndFooterSummary();

    // Páginas finais: Orçamento por Etapa e Área de Obra + Gráfico Donut (igual às págs. 33-36 do PDF!)
    if (includeAreaBreakdown) {
      renderAreaBreakdownAndDonut(true);
    }
  }

  // =========================================================================
  // RODAPÉ EM TODAS AS PÁGINAS (PAGINAÇÃO X DE Y)
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...COLOR_SLATE_200);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 11, pageWidth - marginX, pageHeight - 11);

    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(148, 163, 184);
    const footerLeft = `Buddy Boutique Construtora — Proposta Comercial: ${project.title}`;
    doc.text(footerLeft, marginX, pageHeight - 7);

    const footerRight = `Página ${i} de ${totalPages}`;
    doc.text(footerRight, pageWidth - marginX - doc.getTextWidth(footerRight), pageHeight - 7);
  }

  const safeName = project.title.replace(/[^a-zA-Z0-9_\-]/g, '_');
  const suffix = mode === 'summary' ? 'Etapas_Totais' : 'Tudo_Aberto';
  doc.save(`Proposta_${suffix}_${safeName}.pdf`);
}
