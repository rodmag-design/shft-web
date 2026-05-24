import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { mockGoals, mockProfile, mockShifts } from '../mocks/seed';
import type { FinancialPlan, Goal, Shift, ShiftType, SimulationScenario, UserProfile } from '../types/domain';
import { buildPlan, countCompletedShiftsInMonth, plantoesRestantesMes, progressoMensalPercentual, runSimulation } from '../utils/calculations';

interface AddShiftInput { data: string; tipo: ShiftType; }

type Tab = 'home' | 'metas' | 'simulacao' | 'plantoes' | 'perfil';

interface AppState {
  onboardingCompleted: boolean;
  tab: Tab;
  profile: UserProfile;
  goals: Goal[];
  shifts: Shift[];
  plan: FinancialPlan;
  monthlyProgressPercent: number;
  remainingMonthlyShifts: number;
  simulation: SimulationScenario | null;
  completeOnboarding: () => void;
  setTab: (tab: Tab) => void;
  updateProfile: (patch: Partial<UserProfile>) => void;
  addGoal: (goal: Omit<Goal, 'id'>) => void;
  addShift: (input: AddShiftInput) => void;
  updateShift: (id: string, patch: Partial<Shift>) => void;
  removeShift: (id: string) => void;
  runScenario: (shiftValue: number) => void;
  clearSimulation: () => void;
  recompute: () => void;
  resetToMock: () => void;
  restartOnboarding: () => void;
}

const initial = () => {
  const plan = buildPlan(mockProfile, mockGoals, mockShifts);
  const completed = countCompletedShiftsInMonth(mockShifts);
  return {
    onboardingCompleted: false,
    tab: 'home' as Tab,
    profile: mockProfile,
    goals: mockGoals,
    shifts: mockShifts,
    plan,
    monthlyProgressPercent: progressoMensalPercentual(completed, plan.plantoesMes),
    remainingMonthlyShifts: plantoesRestantesMes(plan.plantoesMes, completed),
    simulation: null
  };
};

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      ...initial(),
      completeOnboarding: () => set({ onboardingCompleted: true }),
      setTab: (tab) => set({ tab }),
      updateProfile: (patch) => {
        set((s) => ({ profile: { ...s.profile, ...patch } }));
        get().recompute();
      },
      addGoal: (goal) => {
        set((s) => ({ goals: [...s.goals, { ...goal, id: `${Date.now()}` }] }));
        get().recompute();
      },
      addShift: ({ data, tipo }) => {
        const p = get().profile;
        const base = p.valorPlantao;
        const acrescimo = tipo === 'noturno' ? p.adicionalNoturno : tipo === 'final_de_semana' ? p.adicionalFinalSemana : 0;
        const valor = base + acrescimo;
        set((s) => ({ shifts: [...s.shifts, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, valor, data, tipo, concluido: true }] }));
        get().recompute();
      },
      updateShift: (id, patch) => {
        set((s) => ({
          shifts: s.shifts.map((shift) => (shift.id === id ? { ...shift, ...patch } : shift))
        }));
        get().recompute();
      },
      removeShift: (id) => {
        set((s) => ({ shifts: s.shifts.filter((shift) => shift.id !== id) }));
        get().recompute();
      },
      runScenario: (shiftValue) => {
        const s = get();
        set({ simulation: runSimulation(s.profile, s.plan, shiftValue) });
      },
      clearSimulation: () => set({ simulation: null }),
      recompute: () => {
        const s = get();
        const plan = buildPlan(s.profile, s.goals, s.shifts);
        const completed = countCompletedShiftsInMonth(s.shifts);
        set({
          plan,
          monthlyProgressPercent: progressoMensalPercentual(completed, plan.plantoesMes),
          remainingMonthlyShifts: plantoesRestantesMes(plan.plantoesMes, completed)
        });
      },
      resetToMock: () => set(initial()),
      restartOnboarding: () => {
        const currentName = get().profile.nome;
        set((s) => ({
          onboardingCompleted: false,
          tab: 'home',
          goals: [],
          profile: {
            ...s.profile,
            nome: currentName,
            valorPlantao: 0,
            adicionalNoturno: 0,
            adicionalFinalSemana: 0,
            impostoPercentual: 0,
            custoFixoMensal: 0,
            aposentadoriaMensal: 0,
            viagemAnual: 0
          }
        }));
        get().recompute();
      }
    }),
    { name: 'plantoes-web-v3', storage: createJSONStorage(() => localStorage) }
  )
);
