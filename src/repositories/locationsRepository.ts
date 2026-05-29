import type { LocationRow } from '../types/database';
import { getSupabaseClient } from './client';

export const locationsRepository = {
  async listCurrentUserLocations(includeInactive = false) {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) return [];

    let query = client
      .from('locations')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (!includeInactive) query = query.eq('is_active', true);

    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []) as LocationRow[];
  },

  async createLocation(input: Omit<LocationRow, 'id' | 'user_id' | 'created_at' | 'updated_at'>) {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) throw new Error('No authenticated user.');

    const { data, error } = await client
      .from('locations')
      .insert({ user_id: userId, ...input })
      .select('*')
      .single();

    if (error) throw error;
    return data as LocationRow;
  },

  async updateLocation(
    locationId: string,
    patch: Partial<Omit<LocationRow, 'id' | 'user_id' | 'created_at' | 'updated_at'>>
  ) {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('locations')
      .update(patch)
      .eq('id', locationId)
      .select('*')
      .single();

    if (error) throw error;
    return data as LocationRow;
  },

  async deleteLocation(locationId: string) {
    const client = getSupabaseClient();
    const { error } = await client.from('locations').delete().eq('id', locationId);
    if (error) throw error;
  }
};
