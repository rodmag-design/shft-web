import type { FinancialSettingsRow } from '../types/database';
import { getSupabaseClient } from './client';

export const financialSettingsRepository = {
  async getCurrentUserSettings() {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) return null;

    const { data, error } = await client
      .from('financial_settings')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw error;
    if (data) return data as FinancialSettingsRow;

    const { data: created, error: createError } = await client
      .from('financial_settings')
      .upsert({ user_id: userId }, { onConflict: 'user_id' })
      .select('*')
      .single();

    if (createError) throw createError;
    return created as FinancialSettingsRow;
  },

  async getSettingsByUserId(userId: string) {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('financial_settings')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw error;
    return data as FinancialSettingsRow | null;
  },

  async upsertSettingsForUser(
    userId: string,
    input: Partial<Pick<FinancialSettingsRow, 'base_shift_value' | 'night_shift_extra' | 'weekend_shift_extra' | 'monthly_fixed_cost'>>
  ) {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('financial_settings')
      .upsert({ user_id: userId, ...input }, { onConflict: 'user_id' })
      .select('*')
      .single();

    if (error) throw error;
    return data as FinancialSettingsRow;
  },

  async upsertCurrentUserSettings(
    input: Partial<
      Pick<
        FinancialSettingsRow,
        | 'base_shift_value'
        | 'night_shift_extra'
        | 'weekend_shift_extra'
        | 'tax_percent'
        | 'monthly_fixed_cost'
        | 'retirement_monthly'
        | 'travel_annual_target'
        | 'started_tracking_at'
      >
    >
  ) {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) throw new Error('No authenticated user.');

    const { data, error } = await client
      .from('financial_settings')
      .upsert({ user_id: userId, ...input }, { onConflict: 'user_id' })
      .select('*')
      .single();

    if (error) throw error;
    return data as FinancialSettingsRow;
  }
};
