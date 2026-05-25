import type { ShiftRow } from '../types/database';
import { getSupabaseClient } from './client';

export interface ListShiftFilters {
  from?: string;
  to?: string;
  type?: ShiftRow['shift_type'];
  includeIncomplete?: boolean;
}

export const shiftsRepository = {
  async listCurrentUserShifts(filters: ListShiftFilters = {}) {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) return [];

    let query = client
      .from('shifts')
      .select('*')
      .eq('user_id', userId)
      .order('shift_date', { ascending: false });

    if (filters.from) query = query.gte('shift_date', filters.from);
    if (filters.to) query = query.lte('shift_date', filters.to);
    if (filters.type) query = query.eq('shift_type', filters.type);
    if (!filters.includeIncomplete) query = query.eq('is_completed', true);

    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []) as ShiftRow[];
  },

  async createShift(input: Omit<ShiftRow, 'id' | 'user_id' | 'created_at' | 'updated_at'>) {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) throw new Error('No authenticated user.');

    const { data, error } = await client
      .from('shifts')
      .insert({ user_id: userId, ...input })
      .select('*')
      .single();

    if (error) throw error;
    return data as ShiftRow;
  },

  async updateShift(shiftId: string, patch: Partial<Omit<ShiftRow, 'id' | 'user_id' | 'created_at' | 'updated_at'>>) {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('shifts')
      .update(patch)
      .eq('id', shiftId)
      .select('*')
      .single();

    if (error) throw error;
    return data as ShiftRow;
  },

  async deleteShift(shiftId: string) {
    const client = getSupabaseClient();
    const { error } = await client.from('shifts').delete().eq('id', shiftId);
    if (error) throw error;
  }
};
