export type ShiftTypeDb = 'semana' | 'final_de_semana' | 'noturno' | 'extra';
export type ShiftStatusDb = 'planned' | 'completed' | 'paid' | 'canceled';
export type ShiftModalityDb = 'plantao' | 'meio_plantao' | 'horas';
export type GoalCategoryDb = 'carro' | 'consultorio' | 'curso' | 'mudanca' | 'equipamentos' | 'outro';

export interface ProfileRow {
  user_id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  role: 'admin' | 'user';
  created_at: string;
  updated_at: string;
}

export interface FinancialSettingsRow {
  id: string;
  user_id: string;
  base_shift_value: number;
  night_shift_extra: number;
  weekend_shift_extra: number;
  tax_percent: number;
  monthly_fixed_cost: number;
  retirement_monthly: number;
  travel_annual_target: number;
  started_tracking_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GoalRow {
  id: string;
  user_id: string;
  name: string;
  category: GoalCategoryDb;
  annual_target_value: number;
  already_saved_value: number;
  target_date?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ShiftRow {
  id: string;
  user_id: string;
  shift_date: string;
  shift_type: ShiftTypeDb;
  shift_status: ShiftStatusDb;
  modality: ShiftModalityDb;
  hours: number | null;
  location_id: string | null;
  payment_due_date: string | null;
  paid_at: string | null;
  gross_value: number;
  net_value: number;
  is_completed: boolean;
  source: 'manual' | 'onboarding' | 'import';
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface LocationRow {
  id: string;
  user_id: string;
  name: string;
  color: string;
  default_shift_value: number;
  night_shift_extra: number;
  weekend_shift_extra: number;
  payment_term_days: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SimulationRow {
  id: string;
  user_id: string;
  simulated_shift_value: number;
  required_shifts_until_year_end: number;
  monthly_reduction: number;
  annual_reduction: number;
  freedom_percent: number;
  created_at: string;
}
