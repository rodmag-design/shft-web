import { useEffect, useState } from 'react';
import { profileRepository } from '../repositories/profileRepository';
import { goalsRepository } from '../repositories/goalsRepository';
import { financialSettingsRepository } from '../repositories/financialSettingsRepository';
import type { ProfileRow, GoalRow, FinancialSettingsRow } from '../types/database';
import { formatBRL } from '../utils/format';
import { supabase } from '../lib/supabase';

const EMPTY_GOAL_FORM = { name: '', annual_target_value: '', already_saved_value: '' };

type SettingsForm = {
  base_shift_value: string;
  night_shift_extra: string;
  weekend_shift_extra: string;
  monthly_fixed_cost: string;
};

const toSettingsForm = (s: FinancialSettingsRow | null): SettingsForm => ({
  base_shift_value: String(s?.base_shift_value ?? ''),
  night_shift_extra: String(s?.night_shift_extra ?? ''),
  weekend_shift_extra: String(s?.weekend_shift_extra ?? ''),
  monthly_fixed_cost: String(s?.monthly_fixed_cost ?? ''),
});

export function AdvisorScreen() {
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [goals, setGoals] = useState<GoalRow[]>([]);
  const [settings, setSettings] = useState<FinancialSettingsRow | null>(null);
  const [loadingProfiles, setLoadingProfiles] = useState(true);
  const [loadingUser, setLoadingUser] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<GoalRow | null>(null);
  const [goalForm, setGoalForm] = useState(EMPTY_GOAL_FORM);

  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsForm, setSettingsForm] = useState<SettingsForm>(toSettingsForm(null));

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    profileRepository.listAllProfiles()
      .then(setProfiles)
      .catch(() => setError('Não foi possível carregar os usuários.'))
      .finally(() => setLoadingProfiles(false));
  }, []);

  useEffect(() => {
    if (!selectedUserId) { setGoals([]); setSettings(null); return; }
    setLoadingUser(true);
    setError(null);
    Promise.all([
      goalsRepository.listGoalsByUserId(selectedUserId),
      financialSettingsRepository.getSettingsByUserId(selectedUserId),
    ])
      .then(([goalsData, settingsData]) => {
        setGoals(goalsData);
        setSettings(settingsData);
      })
      .catch(() => setError('Não foi possível carregar os dados do usuário.'))
      .finally(() => setLoadingUser(false));
  }, [selectedUserId]);

  const selectedProfile = profiles.find((p) => p.user_id === selectedUserId);

  // --- Goal modal ---
  const openAddGoal = () => { setEditingGoal(null); setGoalForm(EMPTY_GOAL_FORM); setGoalModalOpen(true); };
  const openEditGoal = (goal: GoalRow) => {
    setEditingGoal(goal);
    setGoalForm({ name: goal.name, annual_target_value: String(goal.annual_target_value), already_saved_value: String(goal.already_saved_value) });
    setGoalModalOpen(true);
  };
  const closeGoalModal = () => { setGoalModalOpen(false); setEditingGoal(null); setGoalForm(EMPTY_GOAL_FORM); };

  const handleSaveGoal = async () => {
    if (!goalForm.name.trim() || !goalForm.annual_target_value) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: goalForm.name.trim(),
        category: 'outro' as const,
        annual_target_value: Number(goalForm.annual_target_value) || 0,
        already_saved_value: Number(goalForm.already_saved_value) || 0,
        is_active: true,
      };
      if (editingGoal) {
        const updated = await goalsRepository.updateGoal(editingGoal.id, payload);
        setGoals((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
      } else {
        const created = await goalsRepository.createGoalForUser(selectedUserId, payload);
        setGoals((prev) => [created, ...prev]);
      }
      closeGoalModal();
    } catch {
      setError('Erro ao salvar objetivo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGoal = async (goalId: string) => {
    setError(null);
    try {
      await goalsRepository.deleteGoal(goalId);
      setGoals((prev) => prev.filter((g) => g.id !== goalId));
    } catch {
      setError('Erro ao remover objetivo.');
    }
  };

  // --- Settings modal ---
  const openSettingsModal = () => { setSettingsForm(toSettingsForm(settings)); setSettingsModalOpen(true); };
  const closeSettingsModal = () => setSettingsModalOpen(false);

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    setError(null);
    try {
      const updated = await financialSettingsRepository.upsertSettingsForUser(selectedUserId, {
        base_shift_value: Number(settingsForm.base_shift_value) || 0,
        night_shift_extra: Number(settingsForm.night_shift_extra) || 0,
        weekend_shift_extra: Number(settingsForm.weekend_shift_extra) || 0,
        monthly_fixed_cost: Number(settingsForm.monthly_fixed_cost) || 0,
      });
      setSettings(updated);
      closeSettingsModal();
    } catch {
      setError('Erro ao salvar configurações.');
    } finally {
      setSavingSettings(false);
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
          <button onClick={handleSignOut} style={{ marginTop: 6, border: '1px solid var(--line)', borderRadius: 10, padding: '8px 14px', background: 'transparent', fontSize: 14, color: 'var(--muted)', cursor: 'pointer' }}>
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
              <select className="select" value={selectedUserId} onChange={(e) => setSelectedUserId(e.target.value)}>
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
          <>
            {loadingUser ? (
              <div className="section surface-card" style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>
                Carregando...
              </div>
            ) : (
              <>
                {/* Configurações financeiras */}
                <div className="section">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <span style={{ fontWeight: 700, fontSize: 15 }}>Configurações</span>
                    <button
                      onClick={openSettingsModal}
                      style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '7px 14px', background: '#f2f2f2', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
                    >
                      Editar
                    </button>
                  </div>
                  <div className="surface-card">
                    <div className="kpi-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                      <div className="kpi">
                        <div className="kpi-label">Plantão base</div>
                        <div className="kpi-value">{formatBRL(settings?.base_shift_value ?? 0)}</div>
                      </div>
                      <div className="kpi">
                        <div className="kpi-label">Custo fixo/mês</div>
                        <div className="kpi-value">{formatBRL(settings?.monthly_fixed_cost ?? 0)}</div>
                      </div>
                      <div className="kpi">
                        <div className="kpi-label">Adicional noturno</div>
                        <div className="kpi-value">{formatBRL(settings?.night_shift_extra ?? 0)}</div>
                      </div>
                      <div className="kpi">
                        <div className="kpi-label">Adicional FDS</div>
                        <div className="kpi-value">{formatBRL(settings?.weekend_shift_extra ?? 0)}</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Objetivos */}
                <div className="section">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <span style={{ fontWeight: 700, fontSize: 15 }}>
                      Objetivos{' '}
                      <span style={{ color: 'var(--muted)', fontWeight: 300 }}>
                        {selectedProfile?.full_name || selectedProfile?.email || ''}
                      </span>
                    </span>
                    <button className="btn-main" style={{ width: 'auto', padding: '8px 16px', fontSize: 14 }} onClick={openAddGoal}>
                      + Objetivo
                    </button>
                  </div>

                  {goals.length === 0 ? (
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
                              {goal.already_saved_value > 0 && <> &nbsp;·&nbsp; Já tem: {formatBRL(goal.already_saved_value)}</>}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                            <button onClick={() => openEditGoal(goal)} style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '7px 13px', background: '#f2f2f2', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                              Editar
                            </button>
                            <button onClick={() => handleDeleteGoal(goal.id)} style={{ border: '1px solid #ffd0d0', borderRadius: 10, padding: '7px 13px', background: '#fff0f0', color: '#c0392b', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* Modal configurações */}
      {settingsModalOpen && (
        <div className="modal-overlay" onClick={closeSettingsModal}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ margin: '0 0 20px', fontSize: 20, fontWeight: 700 }}>Configurações financeiras</h2>
            <div className="stack">
              <div className="field-group">
                <label className="field-label">Valor do plantão base (R$)</label>
                <input className="input" type="number" min={0} placeholder="0" value={settingsForm.base_shift_value} onChange={(e) => setSettingsForm((f) => ({ ...f, base_shift_value: e.target.value }))} />
              </div>
              <div className="field-group">
                <label className="field-label">Adicional noturno (R$)</label>
                <input className="input" type="number" min={0} placeholder="0" value={settingsForm.night_shift_extra} onChange={(e) => setSettingsForm((f) => ({ ...f, night_shift_extra: e.target.value }))} />
              </div>
              <div className="field-group">
                <label className="field-label">Adicional final de semana (R$)</label>
                <input className="input" type="number" min={0} placeholder="0" value={settingsForm.weekend_shift_extra} onChange={(e) => setSettingsForm((f) => ({ ...f, weekend_shift_extra: e.target.value }))} />
              </div>
              <div className="field-group">
                <label className="field-label">Custo fixo mensal (R$)</label>
                <input className="input" type="number" min={0} placeholder="0" value={settingsForm.monthly_fixed_cost} onChange={(e) => setSettingsForm((f) => ({ ...f, monthly_fixed_cost: e.target.value }))} />
              </div>
            </div>
            <div style={{ display: 'grid', gap: 10, marginTop: 24 }}>
              <button className="btn-main" disabled={savingSettings} onClick={handleSaveSettings}>
                {savingSettings ? 'Salvando...' : 'Salvar'}
              </button>
              <button className="btn-secondary" onClick={closeSettingsModal}>Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal objetivo */}
      {goalModalOpen && (
        <div className="modal-overlay" onClick={closeGoalModal}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ margin: '0 0 20px', fontSize: 20, fontWeight: 700 }}>
              {editingGoal ? 'Editar objetivo' : 'Novo objetivo'}
            </h2>
            <div className="stack">
              <div className="field-group">
                <label className="field-label">Nome do objetivo</label>
                <input className="input" placeholder="Ex: Carro novo, Congresso..." value={goalForm.name} onChange={(e) => setGoalForm((f) => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="field-group">
                <label className="field-label">Meta anual (R$)</label>
                <input className="input" type="number" min={0} placeholder="0" value={goalForm.annual_target_value} onChange={(e) => setGoalForm((f) => ({ ...f, annual_target_value: e.target.value }))} />
              </div>
              <div className="field-group">
                <label className="field-label">Já tem guardado (R$)</label>
                <input className="input" type="number" min={0} placeholder="0" value={goalForm.already_saved_value} onChange={(e) => setGoalForm((f) => ({ ...f, already_saved_value: e.target.value }))} />
              </div>
            </div>
            <div style={{ display: 'grid', gap: 10, marginTop: 24 }}>
              <button className="btn-main" disabled={saving || !goalForm.name.trim() || !goalForm.annual_target_value} onClick={handleSaveGoal}>
                {saving ? 'Salvando...' : editingGoal ? 'Salvar alterações' : 'Adicionar objetivo'}
              </button>
              <button className="btn-secondary" onClick={closeGoalModal}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
