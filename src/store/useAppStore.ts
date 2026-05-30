import { create } from 'zustand';
import { financialSettingsRepository, goalsRepository, locationsRepository, profileRepository, shiftsRepository, simulationsRepository } from '../repositories';
import type { GoalCategoryDb, GoalRow, ShiftRow } from '../types/database';
import type { FinancialPlan, Goal, Location, Shift, ShiftModality, ShiftStatus, ShiftType, SimulationScenario, UserProfile } from '../types/domain';
import { buildPlan, countCompletedShiftsInMonth, plantoesRestantesMes, progressoMensalPercentual, runSimulation } from '../utils/calculations';

const HOURS_PER_PLANTAO = 12;

interface AddShiftInput {
  data: string;
  tipo: ShiftType;
  modalidade?: 'plantao' | 'meio_plantao' | 'horas';
  horas?: number;
  localId?: string | null;
  status?: ShiftStatus;
}
type Tab = 'home' | 'metas' | 'simulacao' | 'plantoes' | 'pagamentos' | 'agenda' | 'locais' | 'perfil';

interface AppState {
  isHydratedFromCloud: boolean;
  onboardingCompleted: boolean;
  tab: Tab;
  profile: UserProfile;
  locations: Location[];
  goals: Goal[];
  shifts: Shift[];
  plan: FinancialPlan;
  monthlyProgressPercent: number;
  remainingMonthlyShifts: number;
  simulation: SimulationScenario | null;
  completeOnboarding: () => Promise<void>;
  markHydrationPending: () => void;
  hydrateFromSupabase: () => Promise<void>;
  setTab: (tab: Tab) => void;
  updateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  addLocation: (location: Omit<Location, 'id'>) => Promise<void>;
  updateLocation: (id: string, patch: Partial<Omit<Location, 'id'>>) => Promise<void>;
  removeLocation: (id: string) => Promise<void>;
  addGoal: (goal: Omit<Goal, 'id'>) => Promise<void>;
  updateGoal: (id: string, patch: Partial<Omit<Goal, 'id'>>) => Promise<void>;
  removeGoal: (id: string) => Promise<void>;
  addShift: (input: AddShiftInput) => Promise<void>;
  updateShift: (id: string, patch: Partial<Shift>) => Promise<void>;
  removeShift: (id: string) => Promise<void>;
  runScenario: (shiftValue: number) => Promise<void>;
  clearSimulation: () => void;
  recompute: () => void;
  resetToMock: () => void;
  restartOnboarding: () => Promise<void>;
}

const initial = () => {
  const profile: UserProfile = {
    nome: 'Usuário',
    valorPlantao: 0,
    adicionalNoturno: 0,
    adicionalFinalSemana: 0,
    impostoPercentual: 0,
    custoFixoMensal: 0,
    aposentadoriaMensal: 0,
    viagemAnual: 0
  };
  const goals: Goal[] = [];
  const shifts: Shift[] = [];
  const plan = buildPlan(profile, goals, shifts);
  const completed = countCompletedShiftsInMonth(shifts, new Date().getMonth(), new Date().getFullYear(), Math.max(profile.valorPlantao, 1));
  return {
    isHydratedFromCloud: false,
    onboardingCompleted: false,
    tab: 'home' as Tab,
    profile,
    locations: [],
    goals,
    shifts,
    plan,
    monthlyProgressPercent: progressoMensalPercentual(completed, plan.plantoesMes),
    remainingMonthlyShifts: plantoesRestantesMes(plan.plantoesMes, completed),
    simulation: null
  };
};

const mapGoalCategory = (value: string): Goal['categoria'] => {
  const allowed: GoalCategoryDb[] = ['carro', 'consultorio', 'curso', 'mudanca', 'equipamentos', 'outro'];
  return (allowed.includes(value as GoalCategoryDb) ? value : 'outro') as Goal['categoria'];
};

const mapShiftType = (value: string): ShiftType =>
  value === 'noturno' || value === 'final_de_semana' || value === 'extra' ? value : 'semana';
const mapShiftStatus = (value: string): ShiftStatus =>
  value === 'planned' || value === 'paid' || value === 'canceled' ? value : 'completed';
const mapShiftModality = (value: string): ShiftModality =>
  value === 'meio_plantao' || value === 'horas' ? value : 'plantao';

const toDomainProfile = (fullName: string | null, settings: Awaited<ReturnType<typeof financialSettingsRepository.getCurrentUserSettings>>): UserProfile => ({
  nome: fullName?.trim() || 'Usuário',
  valorPlantao: Number(settings?.base_shift_value ?? 0),
  adicionalNoturno: Number(settings?.night_shift_extra ?? 0),
  adicionalFinalSemana: Number(settings?.weekend_shift_extra ?? 0),
  impostoPercentual: Number(settings?.tax_percent ?? 0),
  custoFixoMensal: Number(settings?.monthly_fixed_cost ?? 0),
  aposentadoriaMensal: Number(settings?.retirement_monthly ?? 0),
  viagemAnual: Number(settings?.travel_annual_target ?? 0)
});

const toDomainGoal = (goal: GoalRow): Goal => ({
  id: goal.id,
  nome: goal.name,
  valorAnual: Number(goal.annual_target_value),
  valorJaTem: Number(goal.already_saved_value),
  dataFinal: goal.target_date ?? null,
  categoria: mapGoalCategory(goal.category)
});

const toDomainShift = (shift: ShiftRow): Shift => ({
  id: shift.id,
  data: new Date(`${shift.shift_date}T12:00:00`).toISOString(),
  valor: Number(shift.gross_value),
  tipo: mapShiftType(shift.shift_type),
  concluido: shift.is_completed,
  status: mapShiftStatus(shift.shift_status),
  modalidade: mapShiftModality(shift.modality),
  horas: shift.hours,
  localId: shift.location_id,
  dataPrevistaPagamento: shift.payment_due_date,
  dataPagamento: shift.paid_at
});

const toDomainLocation = (location: Awaited<ReturnType<typeof locationsRepository.listCurrentUserLocations>>[number]): Location => ({
  id: location.id,
  nome: location.name,
  cor: location.color,
  valorPlantaoPadrao: Number(location.default_shift_value),
  adicionalNoturno: Number(location.night_shift_extra),
  adicionalFinalSemana: Number(location.weekend_shift_extra),
  prazoPagamentoDias: Number(location.payment_term_days),
  ativo: Boolean(location.is_active)
});

const toDbShiftType = (tipo: ShiftType): ShiftRow['shift_type'] =>
  tipo === 'noturno' || tipo === 'final_de_semana' || tipo === 'extra' ? tipo : 'semana';
const toDbShiftStatus = (status: ShiftStatus): ShiftRow['shift_status'] =>
  status === 'planned' || status === 'paid' || status === 'canceled' ? status : 'completed';
const toDbShiftModality = (modality: ShiftModality): ShiftRow['modality'] =>
  modality === 'meio_plantao' || modality === 'horas' ? modality : 'plantao';

export const useAppStore = create<AppState>()((set, get) => ({
  ...initial(),
  markHydrationPending: () => set({ isHydratedFromCloud: false }),
  completeOnboarding: async () => {
    set({ onboardingCompleted: true, tab: 'home' });
    const s = get();
    try {
      await financialSettingsRepository.upsertCurrentUserSettings({
        started_tracking_at: new Date().toISOString().slice(0, 10)
      });
    } catch (error) {
      console.error('Failed to persist onboarding completion', error);
    }
  },
  hydrateFromSupabase: async () => {
    const timeoutMs = 8000;
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('Hydration timeout')), timeoutMs);
    });

    try {
      const [profileRow, settings, goalsRows, shiftsRows, locationsRows] = await Promise.race([
        Promise.all([
          profileRepository.getCurrentUserProfile(),
          financialSettingsRepository.getCurrentUserSettings(),
          goalsRepository.listCurrentUserGoals(false),
          shiftsRepository.listCurrentUserShifts({ includeIncomplete: true }),
          locationsRepository.listCurrentUserLocations(false)
        ]),
        timeoutPromise
      ]);

      if (!settings) {
        set((s) => ({ isHydratedFromCloud: true, onboardingCompleted: s.onboardingCompleted }));
        return;
      }

      const profile = toDomainProfile(profileRow?.full_name ?? null, settings);
      const locations = locationsRows.map(toDomainLocation);
      const goals = goalsRows.map(toDomainGoal);
      const shifts = shiftsRows.map(toDomainShift);
      const plan = buildPlan(profile, goals, shifts);
      const completed = countCompletedShiftsInMonth(shifts, new Date().getMonth(), new Date().getFullYear(), Math.max(profile.valorPlantao, 1));
      const onboardingCompleted = Boolean(settings.started_tracking_at);

      set((s) => ({
        isHydratedFromCloud: true,
        onboardingCompleted: s.onboardingCompleted || onboardingCompleted,
        profile,
        locations,
        goals,
        shifts,
        plan,
        monthlyProgressPercent: progressoMensalPercentual(completed, plan.plantoesMes),
        remainingMonthlyShifts: plantoesRestantesMes(plan.plantoesMes, completed),
        simulation: null
      }));
    } catch (error) {
      console.error('Failed to hydrate from Supabase', error);
      set({ isHydratedFromCloud: true });
    }
  },
  setTab: (tab) => set({ tab }),
  updateProfile: async (patch) => {
    set((s) => ({ profile: { ...s.profile, ...patch } }));
    get().recompute();

    const next = get().profile;
    try {
      await Promise.all([
        profileRepository.upsertProfile({
          full_name: next.nome
        }),
        financialSettingsRepository.upsertCurrentUserSettings({
          base_shift_value: next.valorPlantao,
          night_shift_extra: next.adicionalNoturno,
          weekend_shift_extra: next.adicionalFinalSemana,
          tax_percent: next.impostoPercentual,
          monthly_fixed_cost: next.custoFixoMensal,
          retirement_monthly: next.aposentadoriaMensal,
          travel_annual_target: next.viagemAnual
        })
      ]);
    } catch (error) {
      console.error('Failed to persist profile', error);
    }
  },
  addLocation: async (location) => {
    const optimisticLocation: Location = { ...location, id: `tmp-${Date.now()}` };
    set((s) => ({ locations: [...s.locations, optimisticLocation] }));
    try {
      await locationsRepository.createLocation({
        name: location.nome,
        color: location.cor,
        default_shift_value: location.valorPlantaoPadrao,
        night_shift_extra: location.adicionalNoturno,
        weekend_shift_extra: location.adicionalFinalSemana,
        payment_term_days: location.prazoPagamentoDias,
        is_active: location.ativo
      });
      await get().hydrateFromSupabase();
    } catch (error) {
      console.error('Failed to add location', error);
      await get().hydrateFromSupabase();
    }
  },
  updateLocation: async (id, patch) => {
    set((s) => ({
      locations: s.locations.map((location) => (location.id === id ? { ...location, ...patch } : location))
    }));
    try {
      if (id.startsWith('tmp-')) return;
      await locationsRepository.updateLocation(id, {
        name: patch.nome,
        color: patch.cor,
        default_shift_value: patch.valorPlantaoPadrao,
        night_shift_extra: patch.adicionalNoturno,
        weekend_shift_extra: patch.adicionalFinalSemana,
        payment_term_days: patch.prazoPagamentoDias,
        is_active: patch.ativo
      });
      await get().hydrateFromSupabase();
    } catch (error) {
      console.error('Failed to update location', error);
      await get().hydrateFromSupabase();
    }
  },
  removeLocation: async (id) => {
    set((s) => ({ locations: s.locations.filter((location) => location.id !== id) }));
    try {
      if (!id.startsWith('tmp-')) {
        await locationsRepository.deleteLocation(id);
      }
      await get().hydrateFromSupabase();
    } catch (error) {
      console.error('Failed to remove location', error);
      await get().hydrateFromSupabase();
    }
  },
  addGoal: async (goal) => {
    const optimisticGoal: Goal = { ...goal, id: `tmp-${Date.now()}` };
    set((s) => ({ goals: [...s.goals, optimisticGoal] }));
    get().recompute();
    try {
      await goalsRepository.createGoal({
        name: goal.nome,
        category: goal.categoria,
        annual_target_value: goal.valorAnual,
        already_saved_value: goal.valorJaTem ?? 0,
        target_date: goal.dataFinal ?? null,
        is_active: true
      });
      await get().hydrateFromSupabase();
    } catch (error) {
      console.error('Failed to persist goal', error);
      await get().hydrateFromSupabase();
    }
  },
  updateGoal: async (id, patch) => {
    set((s) => ({
      goals: s.goals.map((goal) => (goal.id === id ? { ...goal, ...patch } : goal))
    }));
    get().recompute();
    try {
      if (!id.startsWith('tmp-')) {
        await goalsRepository.updateGoal(id, {
          name: patch.nome,
          annual_target_value: patch.valorAnual,
          already_saved_value: patch.valorJaTem,
          target_date: patch.dataFinal,
          category: patch.categoria
        });
      }
    } catch (error) {
      console.error('Failed to update goal', error);
      await get().hydrateFromSupabase();
    }
  },
  removeGoal: async (id) => {
    set((s) => ({ goals: s.goals.filter((goal) => goal.id !== id) }));
    get().recompute();
    try {
      if (!id.startsWith('tmp-')) {
        await goalsRepository.deleteGoal(id);
      }
    } catch (error) {
      console.error('Failed to remove goal', error);
      await get().hydrateFromSupabase();
    }
  },
  addShift: async ({ data, tipo, modalidade = 'plantao', horas = 0, localId = null, status = 'completed' }) => {
    const p = get().profile;
    const local = get().locations.find((l) => l.id === localId);
    const base = local ? local.valorPlantaoPadrao : p.valorPlantao;
    const adicionalNoturno = local ? local.adicionalNoturno : p.adicionalNoturno;
    const adicionalFinalSemana = local ? local.adicionalFinalSemana : p.adicionalFinalSemana;
    const acrescimo = tipo === 'noturno' ? adicionalNoturno : tipo === 'final_de_semana' ? adicionalFinalSemana : 0;
    const valorBaseTipo = base + acrescimo;
    const fator = modalidade === 'meio_plantao'
      ? 0.5
      : modalidade === 'horas'
        ? Math.max(horas, 0) / HOURS_PER_PLANTAO
        : 1;
    const valor = Math.round(valorBaseTipo * fator);
    const concluido = status === 'completed' || status === 'paid';
    const paidAt = status === 'paid' ? new Date().toISOString().slice(0, 10) : null;
    const shiftDate = new Date(data);
    const paymentDueDate = local
      ? new Date(shiftDate.getTime() + Math.max(local.prazoPagamentoDias, 0) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
      : null;
    const optimisticShift: Shift = {
      id: `tmp-${Date.now()}`,
      valor,
      data,
      tipo,
      concluido,
      status,
      modalidade: modalidade === 'meio_plantao' || modalidade === 'horas' ? modalidade : 'plantao',
      horas: modalidade === 'horas' ? Math.max(horas, 0) : null,
      localId,
      dataPrevistaPagamento: paymentDueDate,
      dataPagamento: paidAt
    };
    set((s) => ({ shifts: [...s.shifts, optimisticShift] }));
    get().recompute();
    try {
      await shiftsRepository.createShift({
        shift_date: new Date(data).toISOString().slice(0, 10),
        shift_type: toDbShiftType(tipo),
        shift_status: toDbShiftStatus(status),
        modality: toDbShiftModality(optimisticShift.modalidade),
        hours: optimisticShift.horas ?? null,
        location_id: optimisticShift.localId ?? null,
        payment_due_date: optimisticShift.dataPrevistaPagamento ?? null,
        paid_at: optimisticShift.dataPagamento ?? null,
        gross_value: valor,
        net_value: valor,
        is_completed: concluido,
        source: 'manual',
        notes: null
      });
      await get().hydrateFromSupabase();
    } catch (error) {
      console.error('Failed to persist shift', error);
      await get().hydrateFromSupabase();
    }
  },
  updateShift: async (id, patch) => {
    set((s) => ({
      shifts: s.shifts.map((shift) => (shift.id === id ? { ...shift, ...patch } : shift))
    }));
    get().recompute();
    try {
      const current = get().shifts.find((s) => s.id === id);
      if (!current || current.id.startsWith('tmp-')) return;
      await shiftsRepository.updateShift(id, {
        shift_date: new Date(current.data).toISOString().slice(0, 10),
        shift_type: toDbShiftType(current.tipo),
        shift_status: toDbShiftStatus(current.status),
        modality: toDbShiftModality(current.modalidade),
        hours: current.horas ?? null,
        location_id: current.localId ?? null,
        payment_due_date: current.dataPrevistaPagamento ?? null,
        paid_at: current.dataPagamento ?? null,
        gross_value: current.valor,
        net_value: current.valor,
        is_completed: current.concluido
      });
    } catch (error) {
      console.error('Failed to update shift', error);
      await get().hydrateFromSupabase();
    }
  },
  removeShift: async (id) => {
    set((s) => ({ shifts: s.shifts.filter((shift) => shift.id !== id) }));
    get().recompute();
    try {
      if (!id.startsWith('tmp-')) {
        await shiftsRepository.deleteShift(id);
      }
    } catch (error) {
      console.error('Failed to remove shift', error);
      await get().hydrateFromSupabase();
    }
  },
  runScenario: async (shiftValue) => {
    const s = get();
    const scenario = runSimulation(s.profile, s.plan, shiftValue);
    set({ simulation: scenario });
    try {
      await simulationsRepository.createSimulation({
        simulated_shift_value: scenario.valorPlantaoSimulado,
        required_shifts_until_year_end: scenario.plantoesAnoSimulado,
        monthly_reduction: scenario.economiaPlantoesMes,
        annual_reduction: scenario.economiaPlantoesAno,
        freedom_percent: Number(scenario.liberdadePercentual.toFixed(2))
      });
    } catch (error) {
      console.error('Failed to persist simulation', error);
    }
  },
  clearSimulation: () => set({ simulation: null }),
  recompute: () => {
    const s = get();
    const plan = buildPlan(s.profile, s.goals, s.shifts);
    const completed = countCompletedShiftsInMonth(s.shifts, new Date().getMonth(), new Date().getFullYear(), Math.max(s.profile.valorPlantao, 1));
    set({
      plan,
      monthlyProgressPercent: progressoMensalPercentual(completed, plan.plantoesMes),
      remainingMonthlyShifts: plantoesRestantesMes(plan.plantoesMes, completed)
    });
  },
  resetToMock: () => set(initial()),
  restartOnboarding: async () => {
    const currentName = get().profile.nome;
    const resetProfile: UserProfile = {
      nome: currentName,
      valorPlantao: 0,
      adicionalNoturno: 0,
      adicionalFinalSemana: 0,
      impostoPercentual: 0,
      custoFixoMensal: 0,
      aposentadoriaMensal: 0,
      viagemAnual: 0
    };
    set({
      onboardingCompleted: false,
      tab: 'home',
      goals: [],
      shifts: [],
      profile: resetProfile
    });
    get().recompute();
    try {
      const allGoals = await goalsRepository.listCurrentUserGoals(true);
      await Promise.all(allGoals.map((g) => goalsRepository.deleteGoal(g.id)));
      const allShifts = await shiftsRepository.listCurrentUserShifts({ includeIncomplete: true });
      await Promise.all(allShifts.map((s) => shiftsRepository.deleteShift(s.id)));
      await financialSettingsRepository.upsertCurrentUserSettings({
        base_shift_value: 0,
        night_shift_extra: 0,
        weekend_shift_extra: 0,
        tax_percent: 0,
        monthly_fixed_cost: 0,
        retirement_monthly: 0,
        travel_annual_target: 0,
        started_tracking_at: null
      });
      await profileRepository.upsertProfile({ full_name: currentName });
      await get().hydrateFromSupabase();
    } catch (error) {
      console.error('Failed to restart onboarding in cloud', error);
    }
  }
}));
