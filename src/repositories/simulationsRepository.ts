import type { SimulationRow } from '../types/database';
import { getSupabaseClient } from './client';

export const simulationsRepository = {
  async listCurrentUserSimulations(limit = 20) {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) return [];

    const { data, error } = await client
      .from('simulations')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw error;
    return (data ?? []) as SimulationRow[];
  },

  async createSimulation(input: Omit<SimulationRow, 'id' | 'user_id' | 'created_at'>) {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) throw new Error('No authenticated user.');

    const { data, error } = await client
      .from('simulations')
      .insert({ user_id: userId, ...input })
      .select('*')
      .single();

    if (error) throw error;
    return data as SimulationRow;
  },

  async deleteSimulation(simulationId: string) {
    const client = getSupabaseClient();
    const { error } = await client.from('simulations').delete().eq('id', simulationId);
    if (error) throw error;
  }
};
