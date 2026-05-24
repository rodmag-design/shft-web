import type { FinancialPlan, Goal, Shift, SimulationScenario, UserProfile } from '../types/domain';

const n = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);

export const valorLiquidoPlantao = (valorBrutoPlantao: number, impostoPercentual: number) => {
  const imposto = Math.min(Math.max(impostoPercentual, 0), 100);
  return n(valorBrutoPlantao) * (1 - imposto / 100);
};

export const custoFixoAnual = (custoFixoMensal: number) => n(custoFixoMensal) * 12;
export const investimentoAnual = (investimentoMensal: number) => n(investimentoMensal) * 12;
export const somaObjetivosAnuais = (goals: Goal[]) =>
  goals.reduce((s, g) => s + Math.max(n(g.valorAnual) - n(g.valorJaTem ?? 0), 0), 0);

export const orcamentoAnualNecessario = (custoMensal: number, viagemAnual: number, investimentoMensalV: number, goals: Goal[]) =>
  custoFixoAnual(custoMensal) + n(viagemAnual) + investimentoAnual(investimentoMensalV) + somaObjetivosAnuais(goals);

export const plantoesAno = (orcamentoAnual: number, valorLiquido: number) => (n(valorLiquido) <= 0 ? 0 : Math.ceil(n(orcamentoAnual) / n(valorLiquido)));
export const plantoesMes = (plantoesAnoValor: number, mesesRestantes = 12) => Math.ceil(n(plantoesAnoValor) / Math.max(n(mesesRestantes), 1));

export const progressoMensalPercentual = (plantoesRealizadosMes: number, plantoesMesMeta: number) =>
  plantoesMesMeta <= 0 ? 0 : Math.min((n(plantoesRealizadosMes) / n(plantoesMesMeta)) * 100, 100);

export const plantoesRestantesMes = (plantoesMesMeta: number, realizadosMes: number) => Math.max(n(plantoesMesMeta) - n(realizadosMes), 0);

export const countCompletedShiftsInMonth = (shifts: Shift[], month = new Date().getMonth(), year = new Date().getFullYear()) =>
  shifts.filter((s) => {
    const d = new Date(s.data);
    return s.concluido && d.getMonth() === month && d.getFullYear() === year;
  }).length;

const receitaLiquidaAno = (shifts: Shift[], impostoPercentual: number, year = new Date().getFullYear()) => {
  const fatorLiquido = 1 - Math.min(Math.max(impostoPercentual, 0), 100) / 100;
  return shifts
    .filter((s) => s.concluido && new Date(s.data).getFullYear() === year)
    .reduce((sum, s) => sum + n(s.valor) * fatorLiquido, 0);
};

export const buildPlan = (profile: UserProfile, goals: Goal[], shifts: Shift[] = []): FinancialPlan => {
  const valorLiquido = valorLiquidoPlantao(profile.valorPlantao, profile.impostoPercentual);
  const orcamento = orcamentoAnualNecessario(profile.custoFixoMensal, profile.viagemAnual, profile.aposentadoriaMensal, goals);
  const mesesRestantesAno = Math.max(12 - new Date().getMonth(), 1);
  const orcamentoAteFimAno = orcamento * (mesesRestantesAno / 12);
  const receitaAno = receitaLiquidaAno(shifts, profile.impostoPercentual);
  const orcamentoRestante = Math.max(orcamentoAteFimAno - receitaAno, 0);
  const ano = plantoesAno(orcamentoRestante, valorLiquido);
  return {
    custoAnual: custoFixoAnual(profile.custoFixoMensal),
    metaMensal: mesesRestantesAno > 0 ? orcamentoRestante / mesesRestantesAno : orcamentoRestante,
    plantoesAno: ano,
    plantoesMes: plantoesMes(ano, mesesRestantesAno),
    valorLiquidoPlantao: valorLiquido,
    orcamentoAnualNecessario: orcamento,
    mesesRestantesAno,
    orcamentoAteFimAno,
    receitaLiquidaAno: receitaAno,
    orcamentoRestanteAteFimAno: orcamentoRestante
  };
};

export const runSimulation = (profile: UserProfile, currentPlan: FinancialPlan, simulatedValue: number): SimulationScenario => {
  const liquido = valorLiquidoPlantao(simulatedValue, profile.impostoPercentual);
  const restanteBase = Number.isFinite(currentPlan.orcamentoRestanteAteFimAno)
    ? currentPlan.orcamentoRestanteAteFimAno
    : currentPlan.orcamentoAteFimAno;
  const ano = plantoesAno(restanteBase, liquido);
  const mes = plantoesMes(ano, currentPlan.mesesRestantesAno);
  const economiaAno = Math.max(currentPlan.plantoesAno - ano, 0);
  const economiaMes = Math.max(currentPlan.plantoesMes - mes, 0);
  const liberdade = currentPlan.plantoesAno ? (economiaAno / currentPlan.plantoesAno) * 100 : 0;
  return {
    valorPlantaoSimulado: simulatedValue,
    plantoesAnoSimulado: ano,
    plantoesMesSimulado: mes,
    economiaPlantoesAno: economiaAno,
    economiaPlantoesMes: economiaMes,
    liberdadePercentual: liberdade
  };
};
