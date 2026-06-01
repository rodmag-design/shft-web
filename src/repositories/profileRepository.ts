import type { ProfileRow } from '../types/database';
import { getSupabaseClient } from './client';

export const profileRepository = {
  async getCurrentUserProfile() {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const user = auth.user;
    const userId = user?.id;
    if (!userId) return null;

    const { data, error } = await client
      .from('profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw error;
    if (data) return data as ProfileRow;

    const fallbackName =
      (typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()) ||
      (typeof user?.user_metadata?.name === 'string' && user.user_metadata.name.trim()) ||
      (user?.email?.split('@')[0] ?? 'Usuário');

    const { data: created, error: createError } = await client
      .from('profiles')
      .upsert(
        {
          user_id: userId,
          full_name: fallbackName,
          email: user?.email ?? null
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();

    if (createError) throw createError;
    return created as ProfileRow;
  },

  async listAllProfiles() {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('profiles')
      .select('*')
      .order('full_name', { ascending: true });

    if (error) throw error;
    return (data ?? []) as ProfileRow[];
  },

  async upsertProfile(input: Partial<Pick<ProfileRow, 'full_name' | 'avatar_url' | 'email'>>) {
    const client = getSupabaseClient();
    const { data: auth } = await client.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) throw new Error('No authenticated user.');

    const payload = {
      user_id: userId,
      ...input
    };

    const { data, error } = await client
      .from('profiles')
      .upsert(payload, { onConflict: 'user_id' })
      .select('*')
      .single();

    if (error) throw error;
    return data as ProfileRow;
  }
};
