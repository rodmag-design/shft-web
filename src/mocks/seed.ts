import type { Goal, Shift, UserProfile } from '../types/domain';

export const mockProfile: UserProfile = {
  nome: 'Rodrigo',
  valorPlantao: 1200,
  adicionalNoturno: 250,
  adicionalFinalSemana: 300,
  impostoPercentual: 6,
  custoFixoMensal: 14000,
  aposentadoriaMensal: 2000,
  viagemAnual: 12000
};

export const mockGoals: Goal[] = [];

export const mockShifts: Shift[] = [];
