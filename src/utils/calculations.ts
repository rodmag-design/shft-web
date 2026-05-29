import type { FinancialPlan, Goal, Shift, SimulationScenario, UserProfile } from '../types/domain';

const n = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
const money = (v: number) => Math.round(n(v));

export const valorLiquidoPlantao = (valorBrutoPlantao: number) => money(valorBrutoPlantao);

export const custoFixoAnual = (custoFixoMensal: number) => money(n(custoFixoMensal) * 12);
export const investimentoAnual = (investimentoMensal: number) => money(n(investimentoMensal) * 12);
export const somaObjetivosAnuais = (goals: Goal[]) =>
  money(goals.reduce((s, g) => s + Math.max(n(g.valorAnual) - n(g.valorJaTem ?? 0), 0), 0));

export const orcamentoAnualNecessario = (custoMensal: number, viagemAnual: number, investimentoMensalV: number, goals: Goal[]) =>
  money(custoFixoAnual(custoMensal) + n(viagemAnual) + investimentoAnual(investimentoMensalV) + somaObjetivosAnuais(goals));

export const plantoesAno = (orcamentoAnual: number, valorLiquido: number) => (n(valorLiquido) <= 0 ? 0 : Math.ceil(n(orcamentoAnual) / n(valorLiquido)));
export const plantoesMes = (plantoesAnoValor: number, mesesRestantes = 12) => Math.ceil(n(plantoesAnoValor) / Math.max(n(mesesRestantes), 1));

export const progressoMensalPercentual = (plantoesRealizadosMes: number, plantoesMesMeta: number) =>
  plantoesMesMeta <= 0 ? 0 : Math.min((n(plantoesRealizadosMes) / n(plantoesMesMeta)) * 100, 100);

export const plantoesRestantesMes = (plantoesMesMeta: number, realizadosMes: number) =>
  Math.ceil(Math.max(n(plantoesMesMeta) - n(realizadosMes), 0));

export const countCompletedShiftsInMonth = (
  shifts: Shift[],
  month = new Date().getMonth(),
  year = new Date().getFullYear(),
  baseShiftValue = 1
) =>
  shifts
    .filter((s) => {
      const d = new Date(s.data);
      return s.concluido && d.getMonth() === month && d.getFullYear() === year;
    })
    .reduce((sum, s) => sum + (baseShiftValue > 0 ? n(s.valor) / baseShiftValue : 0), 0);

const receitaLiquidaAno = (shifts: Shift[], year = new Date().getFullYear()) => {
  return money(shifts
    .filter((s) => s.concluido && new Date(s.data).getFullYear() === year)
    .reduce((sum, s) => sum + n(s.valor), 0));
};

const isGoalUntilYearEnd = (goal: Goal) => {
  const nome = goal.nome.toLowerCase();
  if (goal.categoria === 'carro' || goal.categoria === 'mudanca') return true;
  if (nome.includes('congresso')) return true;
  return false;
};

export const buildPlan = (profile: UserProfile, goals: Goal[], shifts: Shift[] = []): FinancialPlan => {
  const valorLiquido = valorLiquidoPlantao(profile.valorPlantao);
  const mesesRestantesAno = Math.max(12 - new Date().getMonth(), 1);

  const objetivosMensalizados = goals.filter((goal) => !isGoalUntilYearEnd(goal));
  const objetivosAteFimAno = goals.filter(isGoalUntilYearEnd);

  const baseAnualMensalizada =
    custoFixoAnual(profile.custoFixoMensal) +
    investimentoAnual(profile.aposentadoriaMensal) +
    somaObjetivosAnuais(objetivosMensalizados);
  const baseAteFimAno = money(baseAnualMensalizada * (mesesRestantesAno / 12));

  const metasAteFimAno =
    money(n(profile.viagemAnual) + somaObjetivosAnuais(objetivosAteFimAno));

  const orcamentoAteFimAno = money(baseAteFimAno + metasAteFimAno);
  const orcamentoAnualNecessarioTotal = money(baseAnualMensalizada + metasAteFimAno);
  const receitaAno = receitaLiquidaAno(shifts);
  const orcamentoRestante = money(Math.max(orcamentoAteFimAno - receitaAno, 0));
  const ano = plantoesAno(orcamentoRestante, valorLiquido);
  return {
    custoAnual: custoFixoAnual(profile.custoFixoMensal),
    metaMensal: money(mesesRestantesAno > 0 ? orcamentoRestante / mesesRestantesAno : orcamentoRestante),
    plantoesAno: ano,
    plantoesMes: plantoesMes(ano, mesesRestantesAno),
    valorLiquidoPlantao: valorLiquido,
    orcamentoAnualNecessario: orcamentoAnualNecessarioTotal,
    mesesRestantesAno,
    orcamentoAteFimAno,
    receitaLiquidaAno: receitaAno,
    orcamentoRestanteAteFimAno: orcamentoRestante
  };
};

export const runSimulation = (profile: UserProfile, currentPlan: FinancialPlan, simulatedValue: number): SimulationScenario => {
  const liquido = valorLiquidoPlantao(simulatedValue);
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
