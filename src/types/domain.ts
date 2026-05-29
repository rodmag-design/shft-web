export type GoalCategory = 'carro' | 'consultorio' | 'curso' | 'mudanca' | 'equipamentos' | 'outro';
export type ShiftType = 'semana' | 'final_de_semana' | 'noturno' | 'extra';
export type ShiftStatus = 'planned' | 'completed' | 'paid' | 'canceled';
export type ShiftModality = 'plantao' | 'meio_plantao' | 'horas';

export interface UserProfile {
  nome: string;
  valorPlantao: number;
  adicionalNoturno: number;
  adicionalFinalSemana: number;
  impostoPercentual: number;
  custoFixoMensal: number;
  aposentadoriaMensal: number;
  viagemAnual: number;
}

export interface Goal {
  id: string;
  nome: string;
  valorAnual: number;
  valorJaTem?: number;
  dataFinal?: string | null;
  categoria: GoalCategory;
}

export interface Shift {
  id: string;
  data: string;
  valor: number;
  tipo: ShiftType;
  concluido: boolean;
  status: ShiftStatus;
  modalidade: ShiftModality;
  horas?: number | null;
  localId?: string | null;
  dataPrevistaPagamento?: string | null;
  dataPagamento?: string | null;
}

export interface Location {
  id: string;
  nome: string;
  cor: string;
  valorPlantaoPadrao: number;
  adicionalNoturno: number;
  adicionalFinalSemana: number;
  prazoPagamentoDias: number;
  ativo: boolean;
}

export interface FinancialPlan {
  custoAnual: number;
  metaMensal: number;
  plantoesAno: number;
  plantoesMes: number;
  valorLiquidoPlantao: number;
  orcamentoAnualNecessario: number;
  mesesRestantesAno: number;
  orcamentoAteFimAno: number;
  receitaLiquidaAno: number;
  orcamentoRestanteAteFimAno: number;
}

export interface SimulationScenario {
  valorPlantaoSimulado: number;
  plantoesAnoSimulado: number;
  plantoesMesSimulado: number;
  economiaPlantoesAno: number;
  economiaPlantoesMes: number;
  liberdadePercentual: number;
}
