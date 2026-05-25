import { useEffect, useState } from 'react';
import { profileRepository } from '../repositories/profileRepository';
import { goalsRepository } from '../repositories/goalsRepository';
import type { ProfileRow, GoalRow } from '../types/database';
import { formatBRL } from '../utils/format';
import { supabase } from '../lib/supabase';

const EMPTY_FORM = { name: '', annual_target_value: '', already_saved_value: '' };

export function AdvisorScreen() {
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [goals, setGoals] = useState<GoalRow[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(true);
  const [loadingGoals, setLoadingGoals] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<GoalRow | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    profileRepository.listAllProfiles()
      .then(setProfiles)
      .catch(() => setError('Não foi possível carregar os usuários.'))
      .finally(() => setLoadingProfiles(false));
  }, []);

  useEffect(() => {
    if (!selectedUserId) { setGoals([]); return; }
    setLoadingGoals(true);
    goalsRepository.listGoalsByUserId(selectedUserId)
      .then(setGoals)
      .catch(() => setError('Não foi possível carregar os objetivos.'))
      .finally(() => setLoadingGoals(false));
  }, [selectedUserId]);

  const selectedProfile = profiles.find((p) => p.user_id === selectedUserId);

  const openAdd = () => {
    setEditingGoal(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (goal: GoalRow) => {
    setEditingGoal(goal);
    setForm({
      name: goal.name,
      annual_target_value: String(goal.annual_target_value),
      already_saved_value: String(goal.already_saved_value),
    });
    setModalOpen(true);
  };

  const closeModal = () => { setModalOpen(false); setEditingGoal(null); setForm(EMPTY_FORM); };

  const handleSave = async () => {
    if (!form.name.trim() || !form.annual_target_value) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.name.trim(),
        category: 'outro' as const,
        annual_target_value: Number(form.annual_target_value) || 0,
        already_saved_value: Number(form.already_saved_value) || 0,
        is_active: true,
      };

      if (editingGoal) {
        const updated = await goalsRepository.updateGoal(editingGoal.id, payload);
        setGoals((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
      } else {
        const created = await goalsRepository.createGoalForUser(selectedUserId, payload);
        setGoals((prev) => [created, ...prev]);
      }
      closeModal();
    } catch {
      setError('Erro ao salvar objetivo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (goalId: string) => {
    setError(null);
    try {
      await goalsRepository.deleteGoal(goalId);
      setGoals((prev) => prev.filter((g) => g.id !== goalId));
    } catch {
      setError('Erro ao remover objetivo.');
    }
  };

  const handleSignOut = async () => { await supabase?.auth.signOut(); };

  return (
    <div className="app-shell">
      <div className="screen" style={{ paddingBottom: 48 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
          <div>
            <h1 className="hero-title">Advisor</h1>
            <p className="hero-subtitle">Gerencie objetivos dos usuários</p>
          </div>
          <button
            onClick={handleSignOut}
            style={{ marginTop: 6, border: '1px solid var(--line)', borderRadius: 10, padding: '8px 14px', background: 'transparent', fontSize: 14, color: 'var(--muted)', cursor: 'pointer' }}
          >
            Sair
          </button>
        </div>

        {error && (
          <div style={{ marginTop: 16, padding: '12px 14px', borderRadius: 12, background: '#fff0f0', border: '1px solid #ffd0d0', color: '#c0392b', fontSize: 14 }}>
            {error}
          </div>
        )}

        <div className="section">
          <div className="field-group">
            <label className="field-label">Usuário</label>
            {loadingProfiles ? (
              <div style={{ padding: '14px 0', color: 'var(--muted)', fontSize: 15 }}>Carregando usuários...</div>
            ) : (
              <select
                className="select"
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
              >
                <option value="">Selecione um usuário...</option>
                {profiles.map((p) => (
                  <option key={p.user_id} value={p.user_id}>
                    {p.full_name || p.email || p.user_id}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {selectedUserId && (
          <div className="section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 17 }}>
                  {selectedProfile?.full_name || selectedProfile?.email || 'Usuário'}
                </div>
                {selectedProfile?.email && selectedProfile?.full_name && (
                  <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>{selectedProfile.email}</div>
                )}
              </div>
              <button className="btn-main" style={{ width: 'auto', padding: '10px 18px', fontSize: 15 }} onClick={openAdd}>
                + Objetivo
              </button>
            </div>

            {loadingGoals ? (
              <div className="surface-card" style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>
                Carregando...
              </div>
            ) : goals.length === 0 ? (
              <div className="surface-card" style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>
                Nenhum objetivo cadastrado ainda.
              </div>
            ) : (
              <div className="stack">
                {goals.map((goal) => (
                  <div key={goal.id} className="surface-card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>{goal.name}</div>
                      <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                        Meta: {formatBRL(goal.annual_target_value)}
                        {goal.already_saved_value > 0 && (
                          <> &nbsp;·&nbsp; Já tem: {formatBRL(goal.already_saved_value)}</>
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                      <button
                        onClick={() => openEdit(goal)}
                        style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '7px 13px', background: '#f2f2f2', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Editar
                      </button>
                      <button
                        onClick={() => handleDelete(goal.id)}
                        style={{ border: '1px solid #ffd0d0', borderRadius: 10, padding: '7px 13px', background: '#fff0f0', color: '#c0392b', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ margin: '0 0 20px', fontSize: 20, fontWeight: 700 }}>
              {editingGoal ? 'Editar objetivo' : 'Novo objetivo'}
            </h2>

            <div className="stack">
              <div className="field-group">
                <label className="field-label">Nome do objetivo</label>
                <input
                  className="input"
                  placeholder="Ex: Carro novo, Congresso..."
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
              </div>

              <div className="field-group">
                <label className="field-label">Meta anual (R$)</label>
                <input
                  className="input"
                  type="number"
                  placeholder="0"
                  min={0}
                  value={form.annual_target_value}
                  onChange={(e) => setForm((f) => ({ ...f, annual_target_value: e.target.value }))}
                />
              </div>

              <div className="field-group">
                <label className="field-label">Já tem guardado (R$)</label>
                <input
                  className="input"
                  type="number"
                  placeholder="0"
                  min={0}
                  value={form.already_saved_value}
                  onChange={(e) => setForm((f) => ({ ...f, already_saved_value: e.target.value }))}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gap: 10, marginTop: 24 }}>
              <button
                className="btn-main"
                disabled={saving || !form.name.trim() || !form.annual_target_value}
                onClick={handleSave}
              >
                {saving ? 'Salvando...' : editingGoal ? 'Salvar alterações' : 'Adicionar objetivo'}
              </button>
              <button className="btn-secondary" onClick={closeModal}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
