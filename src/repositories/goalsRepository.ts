import type { GoalRow } from '../types/database';
import { getSupabaseClient } from './client';

export const goalsRepository = {
  async listCurrentUserGoals(includeInactive = true) {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) return [];

    let query = client
      .from('goals')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (!includeInactive) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []) as GoalRow[];
  },

  async createGoal(input: Omit<GoalRow, 'id' | 'user_id' | 'created_at' | 'updated_at'>) {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) throw new Error('No authenticated user.');

    const { data, error } = await client
      .from('goals')
      .insert({ user_id: userId, ...input })
      .select('*')
      .single();

    if (error) throw error;
    return data as GoalRow;
  },

  async updateGoal(goalId: string, patch: Partial<Omit<GoalRow, 'id' | 'user_id' | 'created_at' | 'updated_at'>>) {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('goals')
      .update(patch)
      .eq('id', goalId)
      .select('*')
      .single();

    if (error) throw error;
    return data as GoalRow;
  },

  async deleteGoal(goalId: string) {
    const client = getSupabaseClient();
    const { error } = await client.from('goals').delete().eq('id', goalId);
    if (error) throw error;
  },

  async listGoalsByUserId(userId: string) {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('goals')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data ?? []) as GoalRow[];
  },

  async createGoalForUser(userId: string, input: Omit<GoalRow, 'id' | 'user_id' | 'created_at' | 'updated_at'>) {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('goals')
      .insert({ user_id: userId, ...input })
      .select('*')
      .single();

    if (error) throw error;
    return data as GoalRow;
  }
};
