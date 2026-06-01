import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useAppStore } from './store/useAppStore';
import { financialSettingsRepository, goalsRepository, profileRepository, shiftsRepository } from './repositories';
import { formatBRL } from './utils/format';
import type { Goal, Location, Shift, ShiftType } from './types/domain';
import { buildPlan } from './utils/calculations';
import { LoginScreen } from './components/LoginScreen';
import { AdvisorScreen } from './components/AdvisorScreen';
import { isAdvisorEmail } from './lib/advisors';
import { buildLocalAssistantPlan, normalizeAssistantPlan, type AssistantPlan } from './lib/planAssistant';
import { supabase } from './lib/supabase';
import type { Session } from '@supabase/supabase-js';

type Step =
  | 'valor'
  | 'adicionalPergunta'
  | 'adicionalNoturno'
  | 'adicionalFds'
  | 'custo'
  | 'plantoesMesPergunta'
  | 'plantoesMesQuantidade'
  | 'objetivosSelecao'
  | 'viagemQuantidade'
  | 'viagemCusto'
  | 'objetivoInvestimentos'
  | 'objetivoEstudos'
  | 'congressoQuantidade'
  | 'congressoCusto'
  | 'objetivoCarroTipo'
  | 'objetivoCarro'
  | 'objetivoCasaTipo'
  | 'objetivoCasa'
  | 'resumo';

type ObjectiveKey = 'investimentos' | 'viagem' | 'estudos' | 'congresso' | 'carro' | 'casa';

const toNum = (v: string) => Number(v.replace(/\D/g, '')) || 0;
const yearEndDate = () => `${new Date().getFullYear()}-12-31`;
const getFirstName = (fullName?: string | null) => {
  const value = (fullName ?? '').trim();
  if (!value) return 'Usuário';
  const first = value.split(/\s+/)[0] ?? value;
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
};

const GOAL_ICONS: Record<string, string> = {
  investimento: '📈',
  carro: '🚗',
  casa: '🏠',
  viagem: '✈️',
  estudo: '📚',
  congresso: '🩺'
};

const getGoalIcon = (name: string) => {
  const normalized = name.toLowerCase();
  const match = Object.entries(GOAL_ICONS).find(([key]) => normalized.includes(key));
  return match ? match[1] : '🎯';
};

const splitGoalTitle = (name: string) => {
  const match = name.match(/^(.+?)\s*(\(.+\))$/);
  if (!match) return { main: name, secondary: '' };
  return { main: match[1].trim(), secondary: match[2].trim() };
};

function AppMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tab = useAppStore((s) => s.tab);
  const setTab = useAppStore((s) => s.setTab);

  const go = (target: 'home' | 'metas' | 'simulacao' | 'plantoes' | 'pagamentos' | 'agenda' | 'locais' | 'perfil') => {
    setTab(target);
    onClose();
  };

  return (
    <>
      {open && <div className="menu-backdrop" onClick={onClose} />}
      <aside className={`menu-panel ${open ? 'open' : ''}`}>
        <button className="menu-close" type="button" aria-label="Fechar menu" onClick={onClose}>×</button>
        <nav className="menu-links">
          <button className={`menu-link ${tab === 'home' ? 'active' : ''}`} onClick={() => go('home')}>Home</button>
          <button className={`menu-link ${tab === 'metas' ? 'active' : ''}`} onClick={() => go('metas')}>Objetivos</button>
          <button className={`menu-link ${tab === 'plantoes' ? 'active' : ''}`} onClick={() => go('plantoes')}>Plantões</button>
          <button className={`menu-link ${tab === 'pagamentos' ? 'active' : ''}`} onClick={() => go('pagamentos')}>Pagamentos</button>
          <button className={`menu-link ${tab === 'agenda' ? 'active' : ''}`} onClick={() => go('agenda')}>Agenda</button>
          <button className={`menu-link ${tab === 'locais' ? 'active' : ''}`} onClick={() => go('locais')}>Locais</button>
          <button className={`menu-link ${tab === 'simulacao' ? 'active' : ''}`} onClick={() => go('simulacao')}>Simulador</button>
          <button className={`menu-link ${tab === 'perfil' ? 'active' : ''}`} onClick={() => go('perfil')}>Perfil</button>
        </nav>
      </aside>
    </>
  );
}

function Onboarding() {
  const profile = useAppStore((s) => s.profile);
  const updateProfile = useAppStore((s) => s.updateProfile);
  const hydrateFromSupabase = useAppStore((s) => s.hydrateFromSupabase);
  const completeOnboarding = useAppStore((s) => s.completeOnboarding);

  const [hasAdicional, setHasAdicional] = useState<boolean | null>(null);
  const [hasPlantoesMes, setHasPlantoesMes] = useState<boolean | null>(null);
  const [selectedObjectives, setSelectedObjectives] = useState<ObjectiveKey[]>([]);
  const [qtdNormalMes, setQtdNormalMes] = useState(0);
  const [qtdFdsMes, setQtdFdsMes] = useState(0);
  const [qtdNoturnoMes, setQtdNoturnoMes] = useState(0);
  const [viagemQuantidade, setViagemQuantidade] = useState(1);
  const [viagemCusto, setViagemCusto] = useState(0);
  const [investimentosMensal, setInvestimentosMensal] = useState(0);
  const [estudosMensal, setEstudosMensal] = useState(0);
  const [congressoQuantidade, setCongressoQuantidade] = useState(1);
  const [congressoCusto, setCongressoCusto] = useState(0);
  const [carroTipo, setCarroTipo] = useState<'trocar' | 'comprar' | null>(null);
  const [carroValorAnual, setCarroValorAnual] = useState(0);
  const [casaTipo, setCasaTipo] = useState<'entrada' | 'reforma' | null>(null);
  const [casaValorAnual, setCasaValorAnual] = useState(0);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const finalizingRef = useRef(false);

  const objectiveOptions: { key: ObjectiveKey; icon: string; title: string; subtitle?: string }[] = [
    { key: 'investimentos', icon: '📈', title: 'Investimentos' },
    { key: 'viagem', icon: '✈️', title: 'Viagem' },
    { key: 'estudos', icon: '🎓', title: 'Estudos' },
    { key: 'congresso', icon: '🧑‍⚕️', title: 'Congresso' },
    { key: 'carro', icon: '🚗', title: 'Carro', subtitle: '(Compra ou troca)' },
    { key: 'casa', icon: '🏠', title: 'Casa', subtitle: '(Entrada ou reforma)' }
  ];
  const topicMeta: Record<ObjectiveKey, { icon: string; title: string }> = {
    investimentos: { icon: '📈', title: 'Investimentos' },
    viagem: { icon: '✈️', title: 'Viagem' },
    estudos: { icon: '🎓', title: 'Estudos' },
    congresso: { icon: '🧑‍⚕️', title: 'Congresso' },
    carro: { icon: '🚗', title: 'Carro' },
    casa: { icon: '🏠', title: 'Casa' }
  };

  const steps = useMemo<Step[]>(() => {
    const base: Step[] = ['valor', 'adicionalPergunta'];
    if (hasAdicional) {
      base.push('adicionalNoturno', 'adicionalFds');
    }
    base.push('custo', 'plantoesMesPergunta');
    if (hasPlantoesMes) base.push('plantoesMesQuantidade');
    base.push('objetivosSelecao');

    for (const objective of selectedObjectives) {
      if (objective === 'viagem') {
        base.push('viagemQuantidade', 'viagemCusto');
      } else if (objective === 'investimentos') {
        base.push('objetivoInvestimentos');
      } else if (objective === 'estudos') {
        base.push('objetivoEstudos');
      } else if (objective === 'congresso') {
        base.push('congressoQuantidade', 'congressoCusto');
      } else if (objective === 'carro') {
        base.push('objetivoCarroTipo', 'objetivoCarro');
      } else if (objective === 'casa') {
        base.push('objetivoCasaTipo', 'objetivoCasa');
      }
    }

    base.push('resumo');
    return base;
  }, [hasAdicional, hasPlantoesMes, selectedObjectives]);

  const [idx, setIdx] = useState(0);
  const step = steps[idx];

  const projectedInitialShifts = useMemo<Shift[]>(() => {
    if (!hasPlantoesMes) return [];
    const all: Shift[] = [];
    const pushType = (tipo: ShiftType, count: number) => {
      const total = Math.max(Math.trunc(count), 0);
      for (let i = 0; i < total; i++) {
        const data = new Date();
        data.setDate(Math.max(1, data.getDate() - i));
        const acrescimo = tipo === 'noturno'
          ? profile.adicionalNoturno
          : tipo === 'final_de_semana'
            ? profile.adicionalFinalSemana
            : 0;
        all.push({
          id: `preview-${tipo}-${i}`,
          data: data.toISOString(),
          tipo,
          valor: Math.round(profile.valorPlantao + acrescimo),
          concluido: true,
          status: 'completed',
          modalidade: 'plantao',
          horas: null,
          localId: null,
          dataPrevistaPagamento: null,
          dataPagamento: null
        });
      }
    };
    pushType('semana', qtdNormalMes);
    pushType('final_de_semana', qtdFdsMes);
    pushType('noturno', qtdNoturnoMes);
    return all;
  }, [hasPlantoesMes, qtdNormalMes, qtdFdsMes, qtdNoturnoMes, profile.valorPlantao, profile.adicionalNoturno, profile.adicionalFinalSemana]);

  const onboardingGoalsPreview = useMemo<Goal[]>(() => {
    const preview: Goal[] = [];
    if (selectedObjectives.includes('investimentos') && investimentosMensal > 0) {
      preview.push({ id: 'preview-investimentos', nome: 'Investimentos', valorAnual: investimentosMensal * 12, categoria: 'outro' });
    }
    if (selectedObjectives.includes('estudos') && estudosMensal > 0) {
      preview.push({ id: 'preview-estudos', nome: 'Estudos', valorAnual: estudosMensal * 12, categoria: 'curso' });
    }
    if (selectedObjectives.includes('congresso') && congressoQuantidade > 0 && congressoCusto > 0) {
      preview.push({
        id: 'preview-congresso',
        nome: 'Congresso',
        valorAnual: congressoQuantidade * congressoCusto,
        categoria: 'outro'
      });
    }
    if (selectedObjectives.includes('carro') && carroValorAnual > 0) {
      preview.push({ id: 'preview-carro', nome: 'Carro', valorAnual: carroValorAnual, categoria: 'carro' });
    }
    if (selectedObjectives.includes('casa') && casaValorAnual > 0) {
      preview.push({ id: 'preview-casa', nome: 'Casa', valorAnual: casaValorAnual, categoria: 'mudanca' });
    }
    return preview;
  }, [selectedObjectives, investimentosMensal, estudosMensal, congressoQuantidade, congressoCusto, carroValorAnual, casaValorAnual]);

  const previewPlan = useMemo(() => buildPlan(profile, onboardingGoalsPreview, projectedInitialShifts), [profile, onboardingGoalsPreview, projectedInitialShifts]);
  const previewGoalsBreakdown = useMemo(() => {
    const shiftValue = Math.max(previewPlan.valorLiquidoPlantao, 1);
    return onboardingGoalsPreview.map((goal) => {
      const goalValue = Math.max(goal.valorAnual - (goal.valorJaTem ?? 0), 0);
      const shiftsNeeded = Math.ceil(goalValue / shiftValue);
      return { ...goal, goalValue, shiftsNeeded };
    });
  }, [onboardingGoalsPreview, previewPlan.valorLiquidoPlantao]);

  const next = async () => {
    if (step === 'resumo') {
      if (finalizingRef.current || isFinalizing) return;
      finalizingRef.current = true;
      setIsFinalizing(true);
      try {
        await financialSettingsRepository.upsertCurrentUserSettings({
          base_shift_value: profile.valorPlantao,
          night_shift_extra: profile.adicionalNoturno,
          weekend_shift_extra: profile.adicionalFinalSemana,
          monthly_fixed_cost: profile.custoFixoMensal,
          retirement_monthly: profile.aposentadoriaMensal,
          travel_annual_target: profile.viagemAnual
        });
        await profileRepository.upsertProfile({ full_name: profile.nome });

        const createInitialShift = async (tipo: ShiftType, count: number) => {
          for (let i = 0; i < count; i++) {
            const data = new Date();
            data.setDate(Math.max(1, data.getDate() - i));
            const acrescimo = tipo === 'noturno'
              ? profile.adicionalNoturno
              : tipo === 'final_de_semana'
                ? profile.adicionalFinalSemana
                : 0;
            const valor = Math.round(profile.valorPlantao + acrescimo);
            await shiftsRepository.createShift({
              shift_date: data.toISOString().slice(0, 10),
              shift_type: tipo,
              gross_value: valor,
              net_value: valor,
              is_completed: true,
              source: 'manual',
              notes: null
            });
          }
        };

        if (hasPlantoesMes) {
          await createInitialShift('semana', qtdNormalMes);
          await createInitialShift('final_de_semana', qtdFdsMes);
          await createInitialShift('noturno', qtdNoturnoMes);
        }

        if (selectedObjectives.includes('investimentos') && investimentosMensal > 0) {
          await goalsRepository.createGoal({
            name: 'Investimentos',
            annual_target_value: investimentosMensal * 12,
            already_saved_value: 0,
            target_date: yearEndDate(),
            category: 'outro',
            is_active: true
          });
        }
        if (selectedObjectives.includes('estudos') && estudosMensal > 0) {
          await goalsRepository.createGoal({
            name: 'Estudos',
            annual_target_value: estudosMensal * 12,
            already_saved_value: 0,
            target_date: yearEndDate(),
            category: 'curso',
            is_active: true
          });
        }
        if (selectedObjectives.includes('viagem') && viagemQuantidade > 0 && viagemCusto > 0) {
          await goalsRepository.createGoal({
            name: 'Viagem',
            annual_target_value: viagemQuantidade * viagemCusto,
            already_saved_value: 0,
            target_date: yearEndDate(),
            category: 'outro',
            is_active: true
          });
        }
        if (selectedObjectives.includes('congresso') && congressoQuantidade > 0 && congressoCusto > 0) {
          await goalsRepository.createGoal({
            name: 'Congresso',
            annual_target_value: congressoQuantidade * congressoCusto,
            already_saved_value: 0,
            target_date: yearEndDate(),
            category: 'outro',
            is_active: true
          });
        }
        if (selectedObjectives.includes('carro') && carroValorAnual > 0) {
          const nomeCarro = carroTipo === 'trocar' ? 'Carro (Troca)' : carroTipo === 'comprar' ? 'Carro (Novo)' : 'Carro';
          await goalsRepository.createGoal({
            name: nomeCarro,
            annual_target_value: carroValorAnual,
            already_saved_value: 0,
            target_date: yearEndDate(),
            category: 'carro',
            is_active: true
          });
        }
        if (selectedObjectives.includes('casa') && casaValorAnual > 0) {
          const nomeCasa = casaTipo === 'entrada' ? 'Casa (Entrada)' : casaTipo === 'reforma' ? 'Casa (Reforma)' : 'Casa';
          await goalsRepository.createGoal({
            name: nomeCasa,
            annual_target_value: casaValorAnual,
            already_saved_value: 0,
            target_date: yearEndDate(),
            category: 'mudanca',
            is_active: true
          });
        }

        await hydrateFromSupabase();
        await completeOnboarding();
      } finally {
        finalizingRef.current = false;
        setIsFinalizing(false);
      }
      return;
    }
    setIdx((i) => Math.min(i + 1, steps.length - 1));
  };

  const prev = () => {
    setIdx((i) => Math.max(i - 1, 0));
  };

  const onInputEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    void next();
  };

  return (
    <div className="screen">
      <div>
        <h1 className="hero-title">Olá, {profile.nome}</h1>
        <p className="hero-subtitle">Vamos montar seu plano financeiro.</p>
      </div>

      <div className="section surface-card stack">
        {step === 'valor' && (
          <>
            <div className="display question-prompt">Qual o <strong>valor</strong> do seu plantão?</div>
            <input className="input" placeholder="R$" onKeyDown={onInputEnter} onChange={(e) => updateProfile({ valorPlantao: toNum(e.target.value) })} />
          </>
        )}

        {step === 'adicionalPergunta' && (
          <>
            <div className="display question-prompt">Recebe <strong>adicional</strong> noturno e/ou final de semana?</div>
            <div className="travel-actions">
              <button className={`btn-choice ${hasAdicional === false ? 'active' : ''}`} onClick={() => { setHasAdicional(false); void next(); }}>Não</button>
              <button className={`btn-choice ${hasAdicional === true ? 'active' : ''}`} onClick={() => { setHasAdicional(true); void next(); }}>Sim</button>
            </div>
          </>
        )}

        {step === 'adicionalNoturno' && (
          <>
            <div className="display question-prompt">Qual adicional por plantão <strong>noturno</strong>?</div>
            <input className="input" placeholder="R$" onKeyDown={onInputEnter} onChange={(e) => updateProfile({ adicionalNoturno: toNum(e.target.value) })} />
          </>
        )}

        {step === 'adicionalFds' && (
          <>
            <div className="display question-prompt">Qual adicional por plantão de <strong>final de semana</strong>?</div>
            <input className="input" placeholder="R$" onKeyDown={onInputEnter} onChange={(e) => updateProfile({ adicionalFinalSemana: toNum(e.target.value) })} />
          </>
        )}

        {step === 'custo' && (
          <>
            <div className="display question-prompt">Quanto é seu <strong>custo fixo</strong> mensal?</div>
            <input className="input" placeholder="R$" onKeyDown={onInputEnter} onChange={(e) => updateProfile({ custoFixoMensal: toNum(e.target.value) })} />
          </>
        )}

        {step === 'plantoesMesPergunta' && (
          <>
            <div className="display question-prompt">Você já fez plantões <strong>este mês</strong>?</div>
            <div className="travel-actions">
              <button className={`btn-choice ${hasPlantoesMes === false ? 'active' : ''}`} onClick={() => { setHasPlantoesMes(false); void next(); }}>Não</button>
              <button className={`btn-choice ${hasPlantoesMes === true ? 'active' : ''}`} onClick={() => { setHasPlantoesMes(true); void next(); }}>Sim</button>
            </div>
          </>
        )}

        {step === 'plantoesMesQuantidade' && (
          <>
            <div className="display question-prompt">Quantos <strong>plantões</strong> já fez neste mês por tipo?</div>
            <div className="field-group">
              <label className="field-label">Normal</label>
              <input className="input" placeholder="Quantidade" onKeyDown={onInputEnter} onChange={(e) => setQtdNormalMes(toNum(e.target.value))} />
            </div>
            <div className="field-group">
              <label className="field-label">Final de semana</label>
              <input className="input" placeholder="Quantidade" onKeyDown={onInputEnter} onChange={(e) => setQtdFdsMes(toNum(e.target.value))} />
            </div>
            <div className="field-group">
              <label className="field-label">Noturno</label>
              <input className="input" placeholder="Quantidade" onKeyDown={onInputEnter} onChange={(e) => setQtdNoturnoMes(toNum(e.target.value))} />
            </div>
          </>
        )}

        {step === 'objetivosSelecao' && (
          <>
            <div className="display question-prompt">Quais são os seus <strong>objetivos</strong> para este ano?</div>
            <div className="objective-select-grid">
              {objectiveOptions.map((option) => {
                const active = selectedObjectives.includes(option.key);
                return (
                  <button
                    key={option.key}
                    type="button"
                    className={`objective-select-card ${active ? 'active' : ''}`}
                    onClick={() =>
                      setSelectedObjectives((current) =>
                        current.includes(option.key)
                          ? current.filter((x) => x !== option.key)
                          : [...current, option.key]
                      )
                    }
                  >
                    <span className="objective-select-emoji">{option.icon}</span>
                    <span className="objective-select-title">{option.title}</span>
                    {option.subtitle && <span className="objective-select-subtitle">{option.subtitle}</span>}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {step === 'viagemQuantidade' && (
          <>
            <div className="topic-chip">{topicMeta.viagem.icon} {topicMeta.viagem.title}</div>
            <div className="display question-prompt">Quantas <strong>viagens</strong> você quer planejar até o final do ano?</div>
            <input
              className="input"
              placeholder="Ex: 2"
              onKeyDown={onInputEnter}
              onChange={(e) => setViagemQuantidade(Math.max(toNum(e.target.value), 1))}
            />
          </>
        )}

        {step === 'viagemCusto' && (
          <>
            <div className="topic-chip">{topicMeta.viagem.icon} {topicMeta.viagem.title}</div>
            <div className="display question-prompt">Quanto você <strong>gasta</strong> em média por viagem?</div>
            <input
              className="input"
              placeholder="R$"
              onKeyDown={onInputEnter}
              onChange={(e) => {
                const custo = toNum(e.target.value);
                setViagemCusto(custo);
                updateProfile({ viagemAnual: custo * Math.max(viagemQuantidade, 1) });
              }}
            />
          </>
        )}

        {step === 'objetivoInvestimentos' && (
          <>
            <div className="topic-chip">{topicMeta.investimentos.icon} {topicMeta.investimentos.title}</div>
            <div className="display question-prompt">Quanto você quer <strong>investir</strong> por mês?</div>
            <input className="input" placeholder="R$" onKeyDown={onInputEnter} onChange={(e) => setInvestimentosMensal(toNum(e.target.value))} />
          </>
        )}

        {step === 'objetivoEstudos' && (
          <>
            <div className="topic-chip">{topicMeta.estudos.icon} {topicMeta.estudos.title}</div>
            <div className="display question-prompt">Quanto você quer investir por mês em <strong>estudos</strong>?</div>
            <input className="input" placeholder="R$" onKeyDown={onInputEnter} onChange={(e) => setEstudosMensal(toNum(e.target.value))} />
          </>
        )}

        {step === 'congressoQuantidade' && (
          <>
            <div className="topic-chip">{topicMeta.congresso.icon} {topicMeta.congresso.title}</div>
            <div className="display question-prompt">Quantos <strong>congressos</strong> você quer planejar até o final do ano?</div>
            <input
              className="input"
              placeholder="Ex: 2"
              onKeyDown={onInputEnter}
              onChange={(e) => setCongressoQuantidade(Math.max(toNum(e.target.value), 1))}
            />
          </>
        )}

        {step === 'congressoCusto' && (
          <>
            <div className="topic-chip">{topicMeta.congresso.icon} {topicMeta.congresso.title}</div>
            <div className="display question-prompt">Quanto você <strong>gasta</strong> em média por congresso?</div>
            <input className="input" placeholder="R$" onKeyDown={onInputEnter} onChange={(e) => setCongressoCusto(toNum(e.target.value))} />
          </>
        )}

        {step === 'objetivoCarroTipo' && (
          <>
            <div className="topic-chip">{topicMeta.carro.icon} {topicMeta.carro.title}</div>
            <div className="display question-prompt">Você vai <strong>trocar</strong> de carro ou <strong>comprar</strong> um novo?</div>
            <div className="travel-actions">
              <button className={`btn-choice ${carroTipo === 'trocar' ? 'active' : ''}`} onClick={() => { setCarroTipo('trocar'); void next(); }}>Trocar</button>
              <button className={`btn-choice ${carroTipo === 'comprar' ? 'active' : ''}`} onClick={() => { setCarroTipo('comprar'); void next(); }}>Comprar</button>
            </div>
          </>
        )}

        {step === 'objetivoCarro' && (
          <>
            <div className="topic-chip">{topicMeta.carro.icon} {topicMeta.carro.title}</div>
            <div className="display question-prompt">Quanto você <strong>precisa</strong> para esse carro?</div>
            <input className="input" placeholder="R$" onKeyDown={onInputEnter} onChange={(e) => setCarroValorAnual(toNum(e.target.value))} />
          </>
        )}

        {step === 'objetivoCasaTipo' && (
          <>
            <div className="topic-chip">{topicMeta.casa.icon} {topicMeta.casa.title}</div>
            <div className="display question-prompt">Você vai fazer uma <strong>reforma</strong> ou precisa pagar a <strong>entrada</strong> de um novo imóvel?</div>
            <div className="travel-actions">
              <button className={`btn-choice ${casaTipo === 'entrada' ? 'active' : ''}`} onClick={() => { setCasaTipo('entrada'); void next(); }}>Entrada</button>
              <button className={`btn-choice ${casaTipo === 'reforma' ? 'active' : ''}`} onClick={() => { setCasaTipo('reforma'); void next(); }}>Reforma</button>
            </div>
          </>
        )}

        {step === 'objetivoCasa' && (
          <>
            <div className="topic-chip">{topicMeta.casa.icon} {topicMeta.casa.title}</div>
            <div className="display question-prompt">Quanto você <strong>precisa</strong> para essa {casaTipo === 'reforma' ? 'reforma' : 'entrada'}?</div>
            <input className="input" placeholder="R$" onKeyDown={onInputEnter} onChange={(e) => setCasaValorAnual(toNum(e.target.value))} />
          </>
        )}

              {step === 'resumo' && (
          <>
            <div className="display">Resumo do seu plano:</div>
            <div className="kpi-grid">
              <div className="kpi"><div className="kpi-label">Custo total no ano</div><div className="kpi-value">{formatBRL(previewPlan.orcamentoAnualNecessario)}</div></div>
              <div className="kpi"><div className="kpi-label">Plantões até fim do ano</div><div className="kpi-value">{previewPlan.plantoesAno}</div></div>
              <div className="kpi"><div className="kpi-label">Média por mês ({previewPlan.mesesRestantesAno} meses)</div><div className="kpi-value">{previewPlan.plantoesMes}</div></div>
            </div>
            <div className="onboarding-goals-summary">
              <div className="onboarding-goals-title">Objetivo por objetivo</div>
              {previewGoalsBreakdown.length === 0 ? (
                <div className="onboarding-goals-empty">Você não selecionou metas anuais nesta simulação.</div>
              ) : (
                <div className="onboarding-goals-grid">
                  {previewGoalsBreakdown.map((goal) => (
                    <div className="onboarding-goal-card" key={goal.id}>
                      <div className="onboarding-goal-head">
                        <span className="onboarding-goal-emoji">{getGoalIcon(goal.nome)}</span>
                        <span className="onboarding-goal-name">{goal.nome}</span>
                      </div>
                      <div className="onboarding-goal-value">{formatBRL(goal.goalValue)}</div>
                      <div className="onboarding-goal-meta">{goal.shiftsNeeded} plantões para esse objetivo</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <div className="step-footer">
        <div className="step-footer-left">
          {idx > 0 && <button className="btn-step-back" onClick={prev}>Voltar</button>}
          <span className="progress-pill">{idx + 1}/{steps.length}</span>
        </div>
        <button
          className="btn-main step-action"
          onClick={() => void next()}
          disabled={(step === 'objetivosSelecao' && selectedObjectives.length === 0) || isFinalizing}
        >
          {step === 'resumo' ? (isFinalizing ? 'Salvando...' : 'Concluir') : 'Continuar'}
        </button>
      </div>
    </div>
  );
}

function Home() {
  const profile = useAppStore((s) => s.profile);
  const goals = useAppStore((s) => s.goals);
  const locations = useAppStore((s) => s.locations);
  const shifts = useAppStore((s) => s.shifts);
  const plan = useAppStore((s) => s.plan);
  const addShift = useAppStore((s) => s.addShift);
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [type, setType] = useState<ShiftType>('semana');
  const [modalidade, setModalidade] = useState<'plantao' | 'meio_plantao' | 'horas'>('plantao');
  const [horas, setHoras] = useState('');
  const [selectedLocationId, setSelectedLocationId] = useState('');
  const [view, setView] = useState<'mes' | 'ano'>('mes');
  const [year, month, day] = date.split('-').map(Number);
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 7 }, (_, i) => currentYear - 2 + i);
  const daysInMonth = new Date(year, month, 0).getDate();
  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  const updateDatePart = (nextYear: number, nextMonth: number, nextDay: number) => {
    const maxDay = new Date(nextYear, nextMonth, 0).getDate();
    const safeDay = Math.min(nextDay, maxDay);
    const iso = `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
    setDate(iso);
  };

  const now = new Date();
  const baseShiftValue = Math.max(plan.valorLiquidoPlantao, 1);
  const equivalent = (valor: number) => valor / baseShiftValue;
  const completedMonth = shifts
    .filter((x) => {
      const d = new Date(x.data);
      return x.concluido && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    })
    .reduce((sum, x) => sum + equivalent(x.valor), 0);
  const completedYear = shifts
    .filter((x) => x.concluido && new Date(x.data).getFullYear() === now.getFullYear())
    .reduce((sum, x) => sum + equivalent(x.valor), 0);

  const formatPlantaoUnits = (value: number) => {
    const rounded = Math.round(value * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1).replace('.', ',');
  };

  const target = view === 'mes' ? plan.plantoesMes : plan.plantoesAno;
  const completed = view === 'mes' ? completedMonth : completedYear;
  const progress = target <= 0 ? 0 : Math.min((completed / target) * 100, 100);
  const remaining = Math.max(target - completed, 0);
  const remainingInt = Math.ceil(remaining);
  const periodLabel = view === 'mes' ? 'mês' : 'ano';
  const overdueRecebiveis = shifts.filter((s) => {
    if (s.status === 'paid' || !s.dataPrevistaPagamento) return false;
    return new Date(`${s.dataPrevistaPagamento}T23:59:59`).getTime() < Date.now();
  }).length;
  const plannedUntilYearEnd = shifts.filter((s) => {
    const d = new Date(s.data);
    return s.status === 'planned' && d.getFullYear() === now.getFullYear() && d >= now;
  }).length;
  const atualAteAgora = completedYear;
  const mesesRestantes = Math.max(1, 12 - now.getMonth());
  const metaEsperadaAteAgora = (plan.plantoesAno / 12) * (12 - mesesRestantes + 1);
  const riscoMetaMensal = atualAteAgora < metaEsperadaAteAgora * 0.8;
  const goalMaisAtrasado = (() => {
    if (goals.length === 0) return null;
    const valorBase = Math.max(plan.valorLiquidoPlantao, 1);
    let worst: { nome: string; faltam: number; shifts: number } | null = null;
    for (const goal of goals) {
      const target = Math.max(goal.valorAnual - (goal.valorJaTem ?? 0), 0);
      const faltamShifts = Math.ceil(target / valorBase);
      if (!worst || faltamShifts > worst.shifts) {
        worst = { nome: goal.nome, faltam: target, shifts: faltamShifts };
      }
    }
    return worst;
  })();

  return (
    <>
      <div className="screen home-screen unified-screen">
        <div className="home-top">
          <div>
            <h1 className="home-greeting">Olá, <strong>{getFirstName(profile.nome)}</strong></h1>
            <p className="home-subtitle">Como está sua meta.</p>
          </div>
          <button className="home-menu" type="button" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}>
            <span />
            <span />
            <span />
          </button>
        </div>

        <div className="home-controls surface-card">
          <div className="home-controls-head">
            <div className="home-view-select-wrap">
              <select className="home-view-select" value={view} onChange={(e) => setView(e.target.value as 'mes' | 'ano')}>
                <option value="mes">Este mês</option>
                <option value="ano">Este ano</option>
              </select>
              <span className="home-view-caret">⌄</span>
            </div>
            <div className="home-chip"><strong>{formatPlantaoUnits(completed)}</strong> plantões</div>
          </div>
          <div className="home-inline-progress">
            <div className="home-inline-track">
              <div className="home-inline-fill" style={{ width: `${Math.min(progress, 100)}%` }} />
            </div>
            <div className="home-inline-label">{Math.round(progress)}% da meta</div>
          </div>
        </div>

        <div className="home-v2-hero surface-card">
          <div className="home-v2-hero-value">{Math.round(progress)}%</div>
          <div className="home-v2-hero-sub">
            {progress >= 100 ? 'Meta concluída no período selecionado.' : `Faltam ${remainingInt} plantões para concluir a meta.`}
          </div>
        </div>

        <div className="home-v2-mini-grid">
          <div className="home-v2-mini-card">
            <div className="kpi-label">Meta ({periodLabel})</div>
            <div className="kpi-value">{target}</div>
          </div>
          <div className="home-v2-mini-card">
            <div className="kpi-label">Realizados</div>
            <div className="kpi-value">{formatPlantaoUnits(completed)}</div>
          </div>
        </div>

        <div className="surface-card section stack">
          <div className="kpi-label">Insights automáticos</div>
          {riscoMetaMensal ? (
            <div className="kpi">
              <div className="kpi-label">Alerta</div>
              <div className="kpi-value">Meta mensal em risco</div>
            </div>
          ) : (
            <div className="kpi">
              <div className="kpi-label">Status da meta</div>
              <div className="kpi-value">Ritmo saudável</div>
            </div>
          )}
          {overdueRecebiveis > 0 && (
            <div className="kpi">
              <div className="kpi-label">A receber atrasado</div>
              <div className="kpi-value">{overdueRecebiveis} plantões</div>
            </div>
          )}
          {goalMaisAtrasado && (
            <div className="kpi">
              <div className="kpi-label">Objetivo mais atrasado</div>
              <div className="kpi-value">{goalMaisAtrasado.nome}</div>
              <div className="hero-subtitle" style={{ marginTop: 4, fontSize: 14 }}>
                faltam {goalMaisAtrasado.shifts} plantões-equivalentes
              </div>
            </div>
          )}
          <div className="kpi">
            <div className="kpi-label">Plantões planejados</div>
            <div className="kpi-value">{plannedUntilYearEnd} até dezembro</div>
          </div>
        </div>

        <div className="home-message surface-card">
          {progress >= 100 ? (
            <>
              <div className="home-title-strong">Parabéns!</div>
              <div>Você bateu a meta de plantões do {periodLabel}.</div>
            </>
          ) : (
            <>
              <div>Ainda faltam</div>
              <div className="home-title-strong">{remainingInt} plantões</div>
              <div>para você bater</div>
              <div>a meta do {periodLabel}.</div>
            </>
          )}
        </div>

        <div className="home-footer">
          <div className="home-percent">
            <span className="home-percent-number">{Math.round(progress)}</span>
            <span className="home-percent-symbol">%</span>
          </div>
        </div>

        <button className="fab" onClick={() => setOpen(true)}><span className="fab-plus">+</span></button>
        <div className="home-progress-bottom-track">
          <div className="home-progress-bottom" style={{ width: `${Math.min(progress, 100)}%` }} />
        </div>

        {open && (
          <div className="modal-overlay shift-overlay" onClick={() => setOpen(false)}>
            <div className="modal shift-modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-handle" />
              <h3 className="modal-title">Registrar plantão</h3>
              <div className="stack">
                <div className="field-label">DATA</div>
                <div className="date-select-row">
                  <select className="select modal-select" value={day} onChange={(e) => updateDatePart(year, month, Number(e.target.value))}>
                    {days.map((d) => (
                      <option key={d} value={d}>{String(d).padStart(2, '0')}</option>
                    ))}
                  </select>
                  <select className="select modal-select" value={month} onChange={(e) => updateDatePart(year, Number(e.target.value), day)}>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>{String(m).padStart(2, '0')}</option>
                    ))}
                  </select>
                  <select className="select modal-select" value={year} onChange={(e) => updateDatePart(Number(e.target.value), month, day)}>
                    {years.map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
                <div className="field-label">TIPO</div>
                <select className="select modal-select modal-select-wide" value={type} onChange={(e) => setType(e.target.value as ShiftType)}>
                  <option value="semana">normal</option>
                  <option value="final_de_semana">final de semana</option>
                  <option value="noturno">noturno</option>
                </select>
                <div className="field-label">REGISTRO</div>
                <select className="select modal-select modal-select-wide" value={modalidade} onChange={(e) => setModalidade(e.target.value as 'plantao' | 'meio_plantao' | 'horas')}>
                  <option value="plantao">plantão</option>
                  <option value="meio_plantao">1/2 plantão</option>
                  <option value="horas">x horas</option>
                </select>
                <div className="field-label">LOCAL (OPCIONAL)</div>
                <select className="select modal-select modal-select-wide" value={selectedLocationId} onChange={(e) => setSelectedLocationId(e.target.value)}>
                  <option value="">Sem local</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>{location.nome}</option>
                  ))}
                </select>
                {modalidade === 'horas' && (
                  <>
                    <div className="field-label">QUANTAS HORAS</div>
                    <input
                      className="input modal-select modal-select-wide"
                      type="number"
                      min="1"
                      step="1"
                      placeholder="Ex.: 6"
                      value={horas}
                      onChange={(e) => setHoras(e.target.value)}
                    />
                  </>
                )}
                <button
                  className="btn-main"
                  onClick={() => {
                    addShift({
                      data: new Date(date).toISOString(),
                      tipo: type,
                      modalidade,
                      horas: modalidade === 'horas' ? Number(horas.replace(',', '.')) || 0 : undefined,
                      localId: selectedLocationId || null
                    });
                    setModalidade('plantao');
                    setHoras('');
                    setSelectedLocationId('');
                    setOpen(false);
                  }}
                  disabled={modalidade === 'horas' && (Number(horas.replace(',', '.')) || 0) <= 0}
                >
                  Salvar
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      <AppMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
    </>
  );
}

function buildGoalProgress(goals: Goal[], annualIncome: number, fixedAnnualCost: number) {
  const money = (v: number) => Math.round(Math.max(v, 0));
  const income = money(annualIncome);
  const fixedCost = money(fixedAnnualCost);
  const buckets = goals.length + (fixedCost > 0 ? 1 : 0);
  const perBucket = buckets > 0 ? income / buckets : 0;

  return goals.map((goal) => {
    const inicial = money(goal.valorJaTem ?? 0);
    const target = money(goal.valorAnual);
    const guardado = Math.min(target, money(inicial + perBucket));
    const faltam = money(target - guardado);
    return { goal, guardado, faltam };
  });
}

function Metas() {
  const profile = useAppStore((s) => s.profile);
  const shifts = useAppStore((s) => s.shifts);
  const goals = useAppStore((s) => s.goals);
  const plan = useAppStore((s) => s.plan);
  const updateGoal = useAppStore((s) => s.updateGoal);
  const removeGoal = useAppStore((s) => s.removeGoal);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [deletingGoal, setDeletingGoal] = useState<Goal | null>(null);
  const [editName, setEditName] = useState('');
  const [editValue, setEditValue] = useState('');
  const [editSaved, setEditSaved] = useState('');
  const [editTargetDate, setEditTargetDate] = useState('');
  const [saving, setSaving] = useState(false);
  const nowYear = new Date().getFullYear();
  const annualIncome = shifts
    .filter((s) => s.concluido && new Date(s.data).getFullYear() === nowYear)
    .reduce((sum, s) => sum + s.valor, 0);
  const fixedAnnualCost = Math.max(profile.custoFixoMensal * 12, 0);

  const goalsWithProgress = useMemo(() => {
    const shiftValue = Math.max(plan.valorLiquidoPlantao, 1);
    const progressRows = buildGoalProgress(goals, annualIncome, fixedAnnualCost);
    return progressRows.map(({ goal, guardado, faltam }) => {
      const target = Math.max(goal.valorAnual, 0);
      const progress = target > 0 ? Math.min((guardado / target) * 100, 100) : 0;
      const missingShifts = Math.ceil(Math.max(faltam, 0) / shiftValue);
      return { goal, target, progress, missingShifts };
    });
  }, [goals, annualIncome, fixedAnnualCost, plan.valorLiquidoPlantao]);

  const openEdit = (goal: Goal) => {
    setEditingGoal(goal);
    setEditName(goal.nome);
    setEditValue(String(Math.round(goal.valorAnual)));
    setEditSaved(String(Math.round(goal.valorJaTem ?? 0)));
    setEditTargetDate(goal.dataFinal ?? yearEndDate());
  };

  const saveGoal = async () => {
    if (!editingGoal || saving) return;
    const target = toNum(editValue);
    const saved = toNum(editSaved);
    if (!editName.trim() || target <= 0) return;
    setSaving(true);
    try {
      await updateGoal(editingGoal.id, {
        nome: editName.trim(),
        valorAnual: target,
        valorJaTem: saved,
        dataFinal: editTargetDate || null
      });
      setEditingGoal(null);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deletingGoal || saving) return;
    setSaving(true);
    try {
      await removeGoal(deletingGoal.id);
      setDeletingGoal(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="screen objetivos-screen unified-screen">
        <div className="home-top">
          <div>
            <h1 className="objetivos-title">Objetivos</h1>
            <p className="objetivos-subtitle">Visualize sua evolução meta por meta.</p>
          </div>
          <button className="home-menu" type="button" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}>
            <span />
            <span />
            <span />
          </button>
        </div>

        <div className="objetivos-list section">
          {goalsWithProgress.length === 0 && <div className="goal-empty">Seus objetivos vão aparecer aqui após o onboarding.</div>}
          {goalsWithProgress.map(({ goal, target, progress, missingShifts }) => {
            const title = splitGoalTitle(goal.nome);
            return (
            <article key={goal.id} className="goal-progress-item surface-card">
              <div className="goal-progress-head">
                <h3>
                  <span className="goal-title-main">{title.main}</span>
                  {title.secondary && <span className="goal-title-secondary">{title.secondary}</span>}
                </h3>
                <small>{formatBRL(target)}</small>
              </div>
              <div className="goal-progress-bar-wrap">
                <div className="goal-progress-bar">
                  <div className="goal-progress-fill" style={{ width: `${progress}%` }} />
                </div>
                <div className="goal-progress-percent">{Math.round(progress)}%</div>
              </div>
              <div className="goal-values-inline">
                <span>Falta: <strong>{missingShifts} plantões</strong></span>
              </div>
              <div className="goal-actions-row">
                <button className="row-link" onClick={() => openEdit(goal)}>Editar</button>
                <button className="row-link danger" onClick={() => setDeletingGoal(goal)}>Excluir</button>
              </div>
            </article>
          )})}
        </div>
      </div>
      <AppMenu open={menuOpen} onClose={() => setMenuOpen(false)} />

      {editingGoal && (
        <div className="modal-overlay" onClick={() => setEditingGoal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Editar objetivo</h3>
            <div className="stack">
              <div className="field-group">
                <label className="field-label">Nome</label>
                <input className="input" value={editName} onChange={(e) => setEditName(e.target.value)} />
              </div>
              <div className="field-group">
                <label className="field-label">Valor final</label>
                <input className="input" value={editValue} onChange={(e) => setEditValue(e.target.value)} />
              </div>
              <div className="field-group">
                <label className="field-label">Valor já guardado</label>
                <input className="input" value={editSaved} onChange={(e) => setEditSaved(e.target.value)} />
              </div>
              <div className="field-group">
                <label className="field-label">Data final</label>
                <input className="input" type="date" value={editTargetDate} onChange={(e) => setEditTargetDate(e.target.value)} />
              </div>
              <button className="btn-main" onClick={() => void saveGoal()} disabled={saving || !editName.trim() || toNum(editValue) <= 0}>
                {saving ? 'Salvando...' : 'Salvar alterações'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deletingGoal && (
        <div className="modal-overlay" onClick={() => setDeletingGoal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Excluir objetivo</h3>
            <p className="hero-subtitle">Essa ação não pode ser desfeita. Confirma a exclusão de <strong>{deletingGoal.nome}</strong>?</p>
            <div className="stack">
              <button className="btn-secondary" onClick={() => setDeletingGoal(null)}>Cancelar</button>
              <button className="btn-main danger-main" onClick={() => void confirmDelete()} disabled={saving}>
                {saving ? 'Excluindo...' : 'Confirmar exclusão'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Simulacao() {
  const runScenario = useAppStore((s) => s.runScenario);
  const clearSimulation = useAppStore((s) => s.clearSimulation);
  const simulation = useAppStore((s) => s.simulation);
  const shifts = useAppStore((s) => s.shifts);
  const plan = useAppStore((s) => s.plan);
  const [value, setValue] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const simulatedValue = Number(value.replace(',', '.')) || 0;
  const now = new Date();
  const plannedShifts = shifts.filter((s) => s.status === 'planned' && new Date(s.data) >= now);
  const plannedCount = plannedShifts.length;
  const receitaPlanejadaAtual = plannedShifts.reduce((sum, s) => sum + s.valor, 0);
  const fator = Math.max(plan.valorLiquidoPlantao, 1);
  const receitaPlanejadaSimulada = Math.round((simulatedValue / fator) * receitaPlanejadaAtual);
  const ganhoPlanejado = Math.max(receitaPlanejadaSimulada - receitaPlanejadaAtual, 0);

  useEffect(() => {
    clearSimulation();
    setValue('');
    return () => {
      clearSimulation();
      setValue('');
    };
  }, [clearSimulation]);

  return (
    <>
      <div className="screen content-screen">
        <div className="home-top">
          <div className="simulacao-title">E se seu plantão <strong>valesse</strong> mais?</div>
          <button className="home-menu" type="button" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}>
            <span />
            <span />
            <span />
          </button>
        </div>
        <div className="surface-card section stack">
          <input
            className="input"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            placeholder="Novo valor do plantão"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button className="btn-main" onClick={() => runScenario(simulatedValue)}>Simular</button>
        </div>
        {simulation && (
          <div className="sim-result section">
            <div className="sim-result-main">
              <div className="sim-result-label">Se passar a ganhar {formatBRL(simulation.valorPlantaoSimulado)}</div>
              <div className="sim-result-value">
                <span>{simulation.plantoesAnoSimulado} plantões</span>
                <small>até dezembro</small>
              </div>
            </div>

            <div className="sim-result-grid">
              <div className="sim-result-kpi">
                <div className="sim-result-kpi-label">Economia anual</div>
                <div className="sim-result-kpi-value">{simulation.economiaPlantoesAno} plantões</div>
              </div>
              <div className="sim-result-kpi">
                <div className="sim-result-kpi-label">Redução mensal</div>
                <div className="sim-result-kpi-value">{simulation.economiaPlantoesMes} plantões</div>
              </div>
              <div className="sim-result-kpi">
                <div className="sim-result-kpi-label">Impacto no planejado</div>
                <div className="sim-result-kpi-value">+{formatBRL(ganhoPlanejado)}</div>
                <div className="hero-subtitle" style={{ marginTop: 4, fontSize: 14 }}>
                  em {plannedCount} plantões planejados
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      <AppMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
    </>
  );
}

function Plantoes() {
  const shifts = useAppStore((s) => s.shifts);
  const locations = useAppStore((s) => s.locations);
  const plan = useAppStore((s) => s.plan);
  const updateShift = useAppStore((s) => s.updateShift);
  const removeShift = useAppStore((s) => s.removeShift);
  const hydrateFromSupabase = useAppStore((s) => s.hydrateFromSupabase);
  const profile = useAppStore((s) => s.profile);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chartMode, setChartMode] = useState<'ano' | 'mes'>('ano');
  const now = new Date();
  const [selectedYearAnnual, setSelectedYearAnnual] = useState(now.getFullYear());
  const [selectedYearMonthly, setSelectedYearMonthly] = useState(now.getFullYear());
  const [selectedMonthMonthly, setSelectedMonthMonthly] = useState(now.getMonth());
  const [typeFilter, setTypeFilter] = useState<'todos' | ShiftType>('todos');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'planned' | 'completed' | 'paid' | 'canceled'>('todos');
  const [localFilter, setLocalFilter] = useState<'todos' | 'sem_local' | string>('todos');
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [groupBy, setGroupBy] = useState<'nenhum' | 'local' | 'status'>('nenhum');
  const [editing, setEditing] = useState<Shift | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editType, setEditType] = useState<ShiftType>('semana');
  const [editValue, setEditValue] = useState('');
  const [csvRows, setCsvRows] = useState<Record<string, string>[]>([]);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [mappingDate, setMappingDate] = useState('data');
  const [mappingType, setMappingType] = useState('tipo');
  const [mappingValue, setMappingValue] = useState('valor');
  const [mappingStatus, setMappingStatus] = useState('status');
  const [csvFeedback, setCsvFeedback] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  const completedShifts = shifts.filter((s) => s.concluido);
  const monthShort = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const years = Array.from(
    new Set([now.getFullYear(), ...completedShifts.map((s) => new Date(s.data).getFullYear())])
  ).sort((a, b) => b - a);
  const annualYearShifts = completedShifts.filter((s) => new Date(s.data).getFullYear() === selectedYearAnnual);
  const monthlyYearShifts = completedShifts.filter((s) => new Date(s.data).getFullYear() === selectedYearMonthly);

  const annualBars = Array.from({ length: 12 }, (_, month) => {
    const count = annualYearShifts.filter((s) => new Date(s.data).getMonth() === month).length;
    return {
      label: `${month + 1}`.padStart(2, '0'),
      count
    };
  });

  const monthlyShifts = monthlyYearShifts.filter((s) => new Date(s.data).getMonth() === selectedMonthMonthly);
  const monthlyBars = Array.from({ length: 5 }, (_, index) => {
    const start = index * 7 + 1;
    const end = index === 4 ? 31 : start + 6;
    const count = monthlyShifts.filter((s) => {
      const day = new Date(s.data).getDate();
      return day >= start && day <= end;
    }).length;
    return {
      label: `S${index + 1}`,
      count
    };
  });

  const chartBars = chartMode === 'ano' ? annualBars : monthlyBars;
  const maxCount = Math.max(...chartBars.map((b) => b.count), 1);

  const comparativoMensal = Array.from({ length: 12 }, (_, month) => {
    const realizado = annualYearShifts.filter((s) => new Date(s.data).getMonth() === month).length;
    return {
      label: monthShort[month],
      realizado,
      meta: plan.plantoesMes
    };
  });

  const weeksInSelectedMonth = Math.ceil(new Date(selectedYearMonthly, selectedMonthMonthly + 1, 0).getDate() / 7);
  const metaSemanal = Math.ceil(plan.plantoesMes / Math.max(weeksInSelectedMonth, 1));
  const comparativoSemanal = monthlyBars.map((item, index) => ({
    label: `sem ${index + 1}`,
    realizado: item.count,
    meta: metaSemanal
  }));
  const comparativo = chartMode === 'ano' ? comparativoMensal : comparativoSemanal;

  const filteredTable = [...shifts]
    .filter((s) => {
      const dateIso = new Date(s.data).toISOString().slice(0, 10);
      if (periodStart && dateIso < periodStart) return false;
      if (periodEnd && dateIso > periodEnd) return false;
      return true;
    })
    .filter((s) => (typeFilter === 'todos' ? true : s.tipo === typeFilter))
    .filter((s) => (statusFilter === 'todos' ? true : s.status === statusFilter))
    .filter((s) => {
      if (localFilter === 'todos') return true;
      if (localFilter === 'sem_local') return !s.localId;
      return s.localId === localFilter;
    })
    .sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());

  const totalNoFiltro = filteredTable.length;
  const totalValorFiltro = filteredTable.reduce((sum, s) => sum + s.valor, 0);
  const totalRecebidoFiltro = filteredTable.filter((s) => s.status === 'paid').reduce((sum, s) => sum + s.valor, 0);
  const totalAReceberFiltro = filteredTable
    .filter((s) => s.status === 'completed')
    .reduce((sum, s) => sum + s.valor, 0);
  const overdueCount = filteredTable.filter((s) => {
    if (s.status === 'paid' || !s.dataPrevistaPagamento) return false;
    const due = new Date(`${s.dataPrevistaPagamento}T23:59:59`);
    return due.getTime() < Date.now();
  }).length;

  const getLocationName = (localId?: string | null) => {
    if (!localId) return 'Sem local';
    return locations.find((location) => location.id === localId)?.nome ?? 'Sem local';
  };

  const avgPaymentDays = (() => {
    const paidWithDates = filteredTable.filter((s) => s.status === 'paid' && s.dataPagamento);
    if (!paidWithDates.length) return 0;
    const totalDays = paidWithDates.reduce((sum, shift) => {
      const start = new Date(shift.data);
      const paid = new Date(`${shift.dataPagamento}T12:00:00`);
      const days = Math.max(0, Math.round((paid.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
      return sum + days;
    }, 0);
    return Math.round(totalDays / paidWithDates.length);
  })();

  const ticketMedioPorLocal = useMemo(() => {
    const byLocal = new Map<string, { total: number; count: number }>();
    filteredTable.forEach((shift) => {
      const key = getLocationName(shift.localId);
      const prev = byLocal.get(key) ?? { total: 0, count: 0 };
      prev.total += shift.valor;
      prev.count += 1;
      byLocal.set(key, prev);
    });
    return [...byLocal.entries()]
      .map(([local, data]) => ({
        local,
        ticket: data.count > 0 ? data.total / data.count : 0,
        count: data.count
      }))
      .sort((a, b) => b.ticket - a.ticket);
  }, [filteredTable, locations]);

  const groupedRows = useMemo(() => {
    if (groupBy === 'nenhum') return [{ label: 'Todos os plantões', rows: filteredTable }];
    const grouped = new Map<string, Shift[]>();
    filteredTable.forEach((shift) => {
      const key = groupBy === 'local'
        ? getLocationName(shift.localId)
        : (shift.status === 'paid'
          ? 'Pago'
          : shift.status === 'planned'
            ? 'Planejado'
            : shift.status === 'canceled'
              ? 'Cancelado'
              : 'Realizado');
      grouped.set(key, [...(grouped.get(key) ?? []), shift]);
    });
    return [...grouped.entries()].map(([label, rows]) => ({ label, rows }));
  }, [filteredTable, groupBy, locations]);

  const openEdit = (shift: Shift) => {
    setEditing(shift);
    setEditDate(new Date(shift.data).toISOString().slice(0, 10));
    setEditType(shift.tipo);
    setEditValue(String(shift.valor));
  };

  const saveEdit = () => {
    if (!editing) return;
    updateShift(editing.id, {
      data: new Date(editDate).toISOString(),
      tipo: editType,
      valor: toNum(editValue)
    });
    setEditing(null);
  };

  const markAsPaid = (shift: Shift) => {
    updateShift(shift.id, {
      status: 'paid',
      concluido: true,
      dataPagamento: new Date().toISOString().slice(0, 10)
    });
  };

  const applySuggestedValue = () => {
    const base = profile.valorPlantao;
    const extra = editType === 'noturno' ? profile.adicionalNoturno : editType === 'final_de_semana' ? profile.adicionalFinalSemana : 0;
    setEditValue(String(base + extra));
  };

  const normalizeType = (raw: string): ShiftType => {
    const v = raw.trim().toLowerCase();
    if (v.includes('noturno')) return 'noturno';
    if (v.includes('final') || v.includes('fds') || v.includes('fim')) return 'final_de_semana';
    if (v.includes('extra')) return 'extra';
    return 'semana';
  };

  const normalizeStatus = (raw: string): 'planned' | 'completed' | 'paid' | 'canceled' => {
    const v = raw.trim().toLowerCase();
    if (v.includes('plan')) return 'planned';
    if (v.includes('pag') || v.includes('paid')) return 'paid';
    if (v.includes('cancel')) return 'canceled';
    return 'completed';
  };

  const parseDate = (raw: string) => {
    const v = raw.trim();
    if (!v) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return `${v}T12:00:00.000Z`;
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(v)) {
      const [d, m, y] = v.split('/');
      return `${y}-${m}-${d}T12:00:00.000Z`;
    }
    const parsed = new Date(v);
    if (Number.isNaN(parsed.getTime())) return null;
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 12).toISOString();
  };

  const parseNumber = (raw: string) => {
    const v = raw.replace(/\s/g, '').replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '');
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  };

  const onCsvFile = async (file: File) => {
    const content = await file.text();
    const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      setCsvFeedback('CSV vazio ou inválido.');
      setCsvRows([]);
      setCsvHeaders([]);
      return;
    }
    const delimiter = lines[0].includes(';') ? ';' : ',';
    const headers = lines[0].split(delimiter).map((h) => h.trim());
    const rows = lines.slice(1).map((line) => {
      const values = line.split(delimiter);
      const row: Record<string, string> = {};
      headers.forEach((h, i) => {
        row[h] = (values[i] ?? '').trim();
      });
      return row;
    });
    setCsvHeaders(headers);
    setCsvRows(rows);
    setCsvFeedback(`${rows.length} linhas carregadas para pré-visualização.`);

    const lower = headers.map((h) => h.toLowerCase());
    const pick = (candidates: string[], fallback: string) => headers[lower.findIndex((h) => candidates.some((c) => h.includes(c)))] ?? fallback;
    setMappingDate(pick(['data', 'date'], headers[0] ?? ''));
    setMappingType(pick(['tipo', 'type'], headers[1] ?? ''));
    setMappingValue(pick(['valor', 'value', 'preco', 'price'], headers[2] ?? ''));
    setMappingStatus(pick(['status', 'situa', 'estado'], headers[3] ?? headers[0] ?? ''));
  };

  const importCsv = async () => {
    if (!csvRows.length) return;
    setIsImporting(true);
    try {
      let success = 0;
      let errors = 0;
      for (const row of csvRows) {
        const iso = parseDate(row[mappingDate] ?? '');
        const value = parseNumber(row[mappingValue] ?? '');
        if (!iso || Number.isNaN(value)) {
          errors += 1;
          continue;
        }
        const tipo = normalizeType(row[mappingType] ?? '');
        const status = normalizeStatus(row[mappingStatus] ?? '');
        await shiftsRepository.createShift({
          shift_date: iso.slice(0, 10),
          shift_type: tipo,
          shift_status: status,
          modality: 'plantao',
          hours: null,
          location_id: null,
          payment_due_date: null,
          paid_at: status === 'paid' ? new Date().toISOString().slice(0, 10) : null,
          gross_value: Math.round(value),
          net_value: Math.round(value),
          is_completed: status === 'completed' || status === 'paid',
          source: 'import',
          notes: null
        });
        success += 1;
      }
      await hydrateFromSupabase();
      setCsvFeedback(`Importação concluída: ${success} sucesso(s), ${errors} erro(s).`);
    } catch (error) {
      console.error(error);
      setCsvFeedback('Erro na importação. Verifique o formato do CSV.');
    } finally {
      setIsImporting(false);
    }
  };

  const downloadTemplate = () => {
    const csv = 'data;tipo;valor;status\n2026-05-29;normal;2000;completed\n29/05/2026;noturno;2400;paid\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template_plantoes.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="screen content-screen">
        <div className="home-top">
          <div>
            <h1 className="display">Plantões</h1>
            <p className="hero-subtitle">Dashboard de registros</p>
          </div>
          <button className="home-menu" type="button" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}>
            <span />
            <span />
            <span />
          </button>
        </div>

        <div className="surface-card section stack">
          <div className="kpi-label">Importação CSV</div>
          <div className="plantoes-filter-row">
            <input
              className="input"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onCsvFile(file);
              }}
            />
            <button className="btn-secondary" onClick={downloadTemplate}>Baixar template</button>
          </div>
          {csvHeaders.length > 0 && (
            <>
              <div className="plantoes-filter-row">
                <select className="select" value={mappingDate} onChange={(e) => setMappingDate(e.target.value)}>
                  {csvHeaders.map((h) => <option key={h} value={h}>Data: {h}</option>)}
                </select>
                <select className="select" value={mappingType} onChange={(e) => setMappingType(e.target.value)}>
                  {csvHeaders.map((h) => <option key={h} value={h}>Tipo: {h}</option>)}
                </select>
              </div>
              <div className="plantoes-filter-row">
                <select className="select" value={mappingValue} onChange={(e) => setMappingValue(e.target.value)}>
                  {csvHeaders.map((h) => <option key={h} value={h}>Valor: {h}</option>)}
                </select>
                <select className="select" value={mappingStatus} onChange={(e) => setMappingStatus(e.target.value)}>
                  {csvHeaders.map((h) => <option key={h} value={h}>Status: {h}</option>)}
                </select>
              </div>
              <div className="shifts-table">
                <div className="shifts-row shifts-head">
                  <div>{mappingDate}</div>
                  <div>{mappingType}</div>
                  <div>{mappingValue}</div>
                  <div>{mappingStatus}</div>
                </div>
                {csvRows.slice(0, 10).map((row, idx) => (
                  <div key={`csv-preview-${idx}`} className="shifts-row">
                    <div>{row[mappingDate] ?? '-'}</div>
                    <div>{row[mappingType] ?? '-'}</div>
                    <div>{row[mappingValue] ?? '-'}</div>
                    <div>{row[mappingStatus] ?? '-'}</div>
                  </div>
                ))}
              </div>
              <button className="btn-main" onClick={() => void importCsv()} disabled={isImporting}>
                {isImporting ? 'Importando...' : 'Importar CSV'}
              </button>
            </>
          )}
          {csvFeedback && <div className="shifts-empty">{csvFeedback}</div>}
        </div>

        <div className="surface-card section stack">
          <div className="plantoes-head-row">
            <div className="plantoes-toggle">
              <button className={`btn-chip ${chartMode === 'ano' ? 'active' : ''}`} onClick={() => setChartMode('ano')}>Anual</button>
              <button className={`btn-chip ${chartMode === 'mes' ? 'active' : ''}`} onClick={() => setChartMode('mes')}>Mensal</button>
            </div>
            {chartMode === 'ano' ? (
              <select className="select plantoes-month-select" value={selectedYearAnnual} onChange={(e) => setSelectedYearAnnual(Number(e.target.value))}>
                {years.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            ) : (
              <div className="plantoes-period-row">
                <select className="select plantoes-month-select" value={selectedYearMonthly} onChange={(e) => setSelectedYearMonthly(Number(e.target.value))}>
                  {years.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
                <select className="select plantoes-month-select" value={selectedMonthMonthly} onChange={(e) => setSelectedMonthMonthly(Number(e.target.value))}>
                  {Array.from({ length: 12 }, (_, m) => (
                    <option key={m} value={m}>{new Date(2000, m, 1).toLocaleDateString('pt-BR', { month: 'long' })}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="chart-card">
            <div className="chart-bars" style={{ gridTemplateColumns: `repeat(${chartBars.length}, minmax(0, 1fr))` }}>
              {chartBars.map((bar) => (
                <div key={bar.label} className="chart-bar-col">
                  <div className="chart-bar-track">
                    <div className="chart-bar-fill" style={{ height: `${(bar.count / maxCount) * 100}%` }} />
                  </div>
                  <div className="chart-bar-value">{bar.count}</div>
                  <div className="chart-bar-label">{bar.label}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="plantoes-summary">
            <div className="kpi"><div className="kpi-label">Plantões</div><div className="kpi-value">{totalNoFiltro}</div></div>
            <div className="kpi"><div className="kpi-label">Receita</div><div className="kpi-value">{formatBRL(totalValorFiltro)}</div></div>
            <div className="kpi"><div className="kpi-label">Recebido</div><div className="kpi-value">{formatBRL(totalRecebidoFiltro)}</div></div>
            <div className="kpi"><div className="kpi-label">A receber</div><div className="kpi-value">{formatBRL(totalAReceberFiltro)}</div></div>
            <div className="kpi"><div className="kpi-label">Atrasados</div><div className="kpi-value">{overdueCount}</div></div>
          </div>
        </div>

        <div className="surface-card section stack">
          <div className="kpi-label">
            {chartMode === 'ano'
              ? `Comparativo realizado x meta por mês (${selectedYearAnnual})`
              : `Comparativo realizado x meta por semana (${monthShort[selectedMonthMonthly]}/${selectedYearMonthly})`}
          </div>
          <div className="compare-list">
            {comparativo.map((item) => (
              <div key={item.label} className="compare-row">
                <div className="compare-month">{item.label}</div>
                <div className="compare-track">
                  <div
                    className="compare-realizado"
                    style={{ width: `${item.meta > 0 ? Math.min((item.realizado / item.meta) * 100, 100) : 0}%` }}
                  />
                </div>
                <div className="compare-text">{item.realizado} / {item.meta}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="surface-card section stack">
          <div className="plantoes-filter-row">
            <input className="input" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
            <input className="input" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
          </div>
          <div className="plantoes-filter-row">
            <select className="select" value={localFilter} onChange={(e) => setLocalFilter(e.target.value)}>
              <option value="todos">Todos os locais</option>
              <option value="sem_local">Sem local</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>{location.nome}</option>
              ))}
            </select>
            <select className="select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as 'todos' | ShiftType)}>
              <option value="todos">Todos os tipos</option>
              <option value="semana">Normal</option>
              <option value="final_de_semana">Final de semana</option>
              <option value="noturno">Noturno</option>
              <option value="extra">Extra</option>
            </select>
            <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'todos' | 'planned' | 'completed' | 'paid' | 'canceled')}>
              <option value="todos">Todos os status</option>
              <option value="planned">Planejado</option>
              <option value="completed">Realizado</option>
              <option value="paid">Pago</option>
              <option value="canceled">Cancelado</option>
            </select>
          </div>
          <div className="plantoes-filter-row">
            <select className="select" value={groupBy} onChange={(e) => setGroupBy(e.target.value as 'nenhum' | 'local' | 'status')}>
              <option value="nenhum">Sem agrupamento</option>
              <option value="local">Agrupar por local</option>
              <option value="status">Agrupar por status</option>
            </select>
            <div className="kpi">
              <div className="kpi-label">Prazo médio real de pagamento</div>
              <div className="kpi-value">{avgPaymentDays} dias</div>
            </div>
          </div>

          {ticketMedioPorLocal.length > 0 && (
            <div className="surface-card">
              <div className="kpi-label">Ticket médio por local</div>
              <div className="compare-list">
                {ticketMedioPorLocal.map((item) => (
                  <div key={item.local} className="compare-row">
                    <div className="compare-month">{item.local}</div>
                    <div className="compare-text">{formatBRL(item.ticket)} ({item.count})</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="shifts-table">
            <div className="shifts-row shifts-head">
              <div>Data</div>
              <div>Local</div>
              <div>Tipo</div>
              <div>Status</div>
              <div>Valor</div>
              <div>Ações</div>
            </div>
            {filteredTable.length === 0 && <div className="shifts-empty">Nenhum plantão no filtro selecionado.</div>}
            {groupedRows.map((group) => (
              <div key={group.label}>
                {groupBy !== 'nenhum' && <div className="kpi-label" style={{ marginTop: 10 }}>{group.label}</div>}
                {group.rows.map((shift) => (
                  <div key={shift.id} className="shifts-row">
                    <div>{new Date(shift.data).toLocaleDateString('pt-BR')}</div>
                    <div>{getLocationName(shift.localId)}</div>
                    <div>{shift.tipo === 'semana' ? 'Normal' : shift.tipo === 'final_de_semana' ? 'Final de semana' : shift.tipo === 'noturno' ? 'Noturno' : 'Extra'}</div>
                    <div>
                      {shift.status === 'paid'
                        ? 'Pago'
                        : shift.status === 'planned'
                          ? 'Planejado'
                          : shift.status === 'canceled'
                            ? 'Cancelado'
                            : 'Realizado'}
                    </div>
                    <div>{formatBRL(shift.valor)}</div>
                    <div className="row-actions">
                      {shift.status !== 'paid' && (
                        <button className="row-link" onClick={() => markAsPaid(shift)}>Marcar pago</button>
                      )}
                      <button className="row-link" onClick={() => openEdit(shift)}>Editar</button>
                      <button className="row-link danger" onClick={() => removeShift(shift.id)}>Excluir</button>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
      <AppMenu open={menuOpen} onClose={() => setMenuOpen(false)} />

      {editing && (
        <div className="modal-overlay" onClick={() => setEditing(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Editar plantão</h3>
            <div className="stack">
              <input className="input" type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} />
              <select className="select" value={editType} onChange={(e) => setEditType(e.target.value as ShiftType)}>
                <option value="semana">Normal</option>
                <option value="final_de_semana">Final de semana</option>
                <option value="noturno">Noturno</option>
                <option value="extra">Extra</option>
              </select>
              <input className="input" placeholder="Valor" value={editValue} onChange={(e) => setEditValue(e.target.value)} />
              <button className="btn-secondary" onClick={applySuggestedValue}>Usar valor sugerido do tipo</button>
              <button className="btn-main" onClick={saveEdit}>Salvar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Pagamentos() {
  const shifts = useAppStore((s) => s.shifts);
  const updateShift = useAppStore((s) => s.updateShift);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cursorDate, setCursorDate] = useState(new Date());
  const [mode, setMode] = useState<'realizados' | 'pagamentos'>('realizados');

  const year = cursorDate.getFullYear();
  const month = cursorDate.getMonth();
  const monthLabel = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(cursorDate);

  const toDateOnly = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0);
  const inMonth = (d: Date) => {
    const target = toDateOnly(d).getTime();
    return target >= monthStart.getTime() && target <= monthEnd.getTime();
  };

  const shiftsInView = shifts
    .filter((shift) => {
      if (mode === 'realizados') return inMonth(new Date(shift.data));
      if (shift.status === 'paid' && shift.dataPagamento) return inMonth(new Date(`${shift.dataPagamento}T12:00:00`));
      if (shift.dataPrevistaPagamento) return inMonth(new Date(`${shift.dataPrevistaPagamento}T12:00:00`));
      return false;
    })
    .sort((a, b) => new Date(a.data).getTime() - new Date(b.data).getTime());

  const totalRecebido = shiftsInView
    .filter((shift) => shift.status === 'paid')
    .reduce((sum, shift) => sum + shift.valor, 0);
  const totalAReceber = shiftsInView
    .filter((shift) => shift.status !== 'paid' && shift.status !== 'canceled')
    .reduce((sum, shift) => sum + shift.valor, 0);
  const overdueCount = shiftsInView.filter((shift) => {
    if (shift.status === 'paid' || shift.status === 'canceled' || !shift.dataPrevistaPagamento) return false;
    return new Date(`${shift.dataPrevistaPagamento}T23:59:59`).getTime() < Date.now();
  }).length;

  const shiftStatusLabel = (status: Shift['status']) =>
    status === 'paid' ? 'Pago' : status === 'planned' ? 'Planejado' : status === 'canceled' ? 'Cancelado' : 'Realizado';

  const markAsPaid = async (shift: Shift) => {
    if (shift.status === 'paid') return;
    await updateShift(shift.id, {
      status: 'paid',
      concluido: true,
      dataPagamento: new Date().toISOString().slice(0, 10)
    });
  };

  return (
    <>
      <div className="screen content-screen">
        <div className="home-top">
          <div>
            <h1 className="display">Pagamentos</h1>
            <p className="hero-subtitle">Controle de recebido e a receber por mês.</p>
          </div>
          <button className="home-menu" type="button" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}>
            <span />
            <span />
            <span />
          </button>
        </div>

        <div className="surface-card section stack">
          <div className="plantoes-head-row">
            <div className="plantoes-toggle">
              <button className={`btn-chip ${mode === 'realizados' ? 'active' : ''}`} onClick={() => setMode('realizados')}>Realizados</button>
              <button className={`btn-chip ${mode === 'pagamentos' ? 'active' : ''}`} onClick={() => setMode('pagamentos')}>Pagamentos</button>
            </div>
            <div className="plantoes-period-row">
              <button className="btn-chip" onClick={() => setCursorDate(new Date(year, month - 1, 1))}>‹</button>
              <div className="kpi-label" style={{ textTransform: 'capitalize' }}>{monthLabel}</div>
              <button className="btn-chip" onClick={() => setCursorDate(new Date(year, month + 1, 1))}>›</button>
            </div>
          </div>

          <div className="plantoes-summary">
            <div className="kpi"><div className="kpi-label">Recebido</div><div className="kpi-value">{formatBRL(totalRecebido)}</div></div>
            <div className="kpi"><div className="kpi-label">A receber</div><div className="kpi-value">{formatBRL(totalAReceber)}</div></div>
            <div className="kpi"><div className="kpi-label">Atrasados</div><div className="kpi-value">{overdueCount}</div></div>
            <div className="kpi"><div className="kpi-label">Total de plantões</div><div className="kpi-value">{shiftsInView.length}</div></div>
          </div>
        </div>

        <div className="surface-card section stack">
          <div className="shifts-table">
            <div className="shifts-row shifts-head">
              <div>Data</div>
              <div>Tipo</div>
              <div>Status</div>
              <div>Valor</div>
              <div>Previsto</div>
              <div>Ações</div>
            </div>
            {shiftsInView.length === 0 && <div className="shifts-empty">Nenhum registro neste mês.</div>}
            {shiftsInView.map((shift) => (
              <div key={shift.id} className="shifts-row">
                <div>{new Date(shift.data).toLocaleDateString('pt-BR')}</div>
                <div>{shift.tipo === 'semana' ? 'Normal' : shift.tipo === 'final_de_semana' ? 'Final de semana' : shift.tipo === 'noturno' ? 'Noturno' : 'Extra'}</div>
                <div>{shiftStatusLabel(shift.status)}</div>
                <div>{formatBRL(shift.valor)}</div>
                <div>{shift.dataPrevistaPagamento ? new Date(`${shift.dataPrevistaPagamento}T12:00:00`).toLocaleDateString('pt-BR') : '-'}</div>
                <div className="row-actions">
                  {shift.status !== 'paid' && shift.status !== 'canceled' && (
                    <button className="row-link" onClick={() => void markAsPaid(shift)}>Marcar pago</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <AppMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
    </>
  );
}

function Agenda() {
  const shifts = useAppStore((s) => s.shifts);
  const addShift = useAppStore((s) => s.addShift);
  const updateShift = useAppStore((s) => s.updateShift);
  const removeShift = useAppStore((s) => s.removeShift);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cursorDate, setCursorDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [openCreate, setOpenCreate] = useState(false);
  const [newType, setNewType] = useState<ShiftType>('semana');
  const [newStatus, setNewStatus] = useState<'planned' | 'completed' | 'paid' | 'canceled'>('planned');
  const [newModalidade, setNewModalidade] = useState<'plantao' | 'meio_plantao' | 'horas'>('plantao');
  const [newHoras, setNewHoras] = useState('');

  const year = cursorDate.getFullYear();
  const month = cursorDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthLabel = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(cursorDate);

  const slots = Array.from({ length: 42 }, (_, i) => {
    const dayNum = i - startOffset + 1;
    if (dayNum < 1 || dayNum > daysInMonth) return null;
    return new Date(year, month, dayNum);
  });

  const sameDate = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  const selectedShifts = shifts
    .filter((shift) => sameDate(new Date(shift.data), selectedDate))
    .sort((a, b) => new Date(a.data).getTime() - new Date(b.data).getTime());

  const shiftStatusLabel = (status: Shift['status']) =>
    status === 'paid' ? 'Pago' : status === 'planned' ? 'Planejado' : status === 'canceled' ? 'Cancelado' : 'Realizado';

  const onCreate = async () => {
    await addShift({
      data: new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate(), 12).toISOString(),
      tipo: newType,
      status: newStatus,
      modalidade: newModalidade,
      horas: newModalidade === 'horas' ? Number(newHoras.replace(',', '.')) || 0 : undefined
    });
    setOpenCreate(false);
    setNewType('semana');
    setNewStatus('planned');
    setNewModalidade('plantao');
    setNewHoras('');
  };

  return (
    <>
      <div className="screen content-screen">
        <div className="home-top">
          <div>
            <h1 className="display">Agenda</h1>
            <p className="hero-subtitle">Planeje e ajuste seus plantões por data.</p>
          </div>
          <button className="home-menu" type="button" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}>
            <span />
            <span />
            <span />
          </button>
        </div>

        <div className="surface-card section stack">
          <div className="agenda-month-head">
            <button className="btn-chip" onClick={() => setCursorDate(new Date(year, month - 1, 1))}>‹</button>
            <div className="agenda-month-title">{monthLabel}</div>
            <button className="btn-chip" onClick={() => setCursorDate(new Date(year, month + 1, 1))}>›</button>
          </div>
          <div className="agenda-weekdays">
            {['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map((w) => <span key={w}>{w}</span>)}
          </div>
          <div className="agenda-grid">
            {slots.map((date, idx) => {
              if (!date) return <div key={`empty-${idx}`} className="agenda-cell empty" />;
              const isSelected = sameDate(date, selectedDate);
              const dayShifts = shifts.filter((shift) => sameDate(new Date(shift.data), date));
              const hasPaid = dayShifts.some((s) => s.status === 'paid');
              const hasPlanned = dayShifts.some((s) => s.status === 'planned');
              const hasCompleted = dayShifts.some((s) => s.status === 'completed');
              return (
                <button key={date.toISOString()} className={`agenda-cell ${isSelected ? 'selected' : ''}`} onClick={() => setSelectedDate(date)}>
                  <span>{date.getDate()}</span>
                  <span className={`agenda-dot ${hasPaid ? 'paid' : hasPlanned ? 'planned' : hasCompleted ? 'completed' : ''}`} />
                </button>
              );
            })}
          </div>
          <button className="btn-main" onClick={() => setOpenCreate(true)}>Criar plantão nesta data</button>
        </div>

        <div className="surface-card section stack">
          <div className="kpi-label">Plantões de {selectedDate.toLocaleDateString('pt-BR')}</div>
          {selectedShifts.length === 0 && <div className="shifts-empty">Nenhum plantão neste dia.</div>}
          {selectedShifts.map((shift) => (
            <div key={shift.id} className="shifts-row agenda-row">
              <div className="agenda-row-main">
                <strong>{shift.tipo === 'semana' ? 'Normal' : shift.tipo === 'final_de_semana' ? 'Final de semana' : shift.tipo === 'noturno' ? 'Noturno' : 'Extra'}</strong>
                <span>{formatBRL(shift.valor)}</span>
              </div>
              <div className="agenda-row-edit">
                <select
                  className="select"
                  value={shift.status}
                  onChange={(e) => void updateShift(shift.id, { status: e.target.value as Shift['status'], concluido: e.target.value === 'completed' || e.target.value === 'paid' })}
                >
                  <option value="planned">Planejado</option>
                  <option value="completed">Realizado</option>
                  <option value="paid">Pago</option>
                  <option value="canceled">Cancelado</option>
                </select>
                <select className="select" value={shift.tipo} onChange={(e) => void updateShift(shift.id, { tipo: e.target.value as ShiftType })}>
                  <option value="semana">Normal</option>
                  <option value="final_de_semana">Final de semana</option>
                  <option value="noturno">Noturno</option>
                  <option value="extra">Extra</option>
                </select>
              </div>
              <div className="agenda-row-actions">
                <span className={`status-chip ${shift.status}`}>{shiftStatusLabel(shift.status)}</span>
                <button className="row-link danger" onClick={() => void removeShift(shift.id)}>Excluir</button>
              </div>
            </div>
          ))}
        </div>
      </div>
      <AppMenu open={menuOpen} onClose={() => setMenuOpen(false)} />

      {openCreate && (
        <div className="modal-overlay" onClick={() => setOpenCreate(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Novo plantão</h3>
            <div className="stack">
              <div className="field-group">
                <label className="field-label">Data</label>
                <input className="input" value={selectedDate.toLocaleDateString('pt-BR')} disabled />
              </div>
              <div className="field-group">
                <label className="field-label">Tipo</label>
                <select className="select" value={newType} onChange={(e) => setNewType(e.target.value as ShiftType)}>
                  <option value="semana">Normal</option>
                  <option value="final_de_semana">Final de semana</option>
                  <option value="noturno">Noturno</option>
                  <option value="extra">Extra</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">Status</label>
                <select className="select" value={newStatus} onChange={(e) => setNewStatus(e.target.value as 'planned' | 'completed' | 'paid' | 'canceled')}>
                  <option value="planned">Planejado</option>
                  <option value="completed">Realizado</option>
                  <option value="paid">Pago</option>
                  <option value="canceled">Cancelado</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">Registro</label>
                <select className="select" value={newModalidade} onChange={(e) => setNewModalidade(e.target.value as 'plantao' | 'meio_plantao' | 'horas')}>
                  <option value="plantao">plantão</option>
                  <option value="meio_plantao">1/2 plantão</option>
                  <option value="horas">x horas</option>
                </select>
              </div>
              {newModalidade === 'horas' && (
                <div className="field-group">
                  <label className="field-label">Quantas horas</label>
                  <input className="input" type="number" min="1" step="1" placeholder="Ex.: 6" value={newHoras} onChange={(e) => setNewHoras(e.target.value)} />
                </div>
              )}
              <button className="btn-main" onClick={() => void onCreate()} disabled={newModalidade === 'horas' && (Number(newHoras.replace(',', '.')) || 0) <= 0}>Salvar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Locais() {
  const locations = useAppStore((s) => s.locations);
  const addLocation = useAppStore((s) => s.addLocation);
  const updateLocation = useAppStore((s) => s.updateLocation);
  const removeLocation = useAppStore((s) => s.removeLocation);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState<Location | null>(null);
  const [name, setName] = useState('');
  const [valorBase, setValorBase] = useState('');
  const [extraNoturno, setExtraNoturno] = useState('');
  const [extraFds, setExtraFds] = useState('');
  const [prazoDias, setPrazoDias] = useState('30');

  const resetForm = () => {
    setEditing(null);
    setName('');
    setValorBase('');
    setExtraNoturno('');
    setExtraFds('');
    setPrazoDias('30');
  };

  const openEdit = (location: Location) => {
    setEditing(location);
    setName(location.nome);
    setValorBase(String(Math.round(location.valorPlantaoPadrao)));
    setExtraNoturno(String(Math.round(location.adicionalNoturno)));
    setExtraFds(String(Math.round(location.adicionalFinalSemana)));
    setPrazoDias(String(Math.max(0, Math.round(location.prazoPagamentoDias))));
  };

  const onSave = async () => {
    const payload = {
      nome: name.trim(),
      cor: '#111111',
      valorPlantaoPadrao: toNum(valorBase),
      adicionalNoturno: toNum(extraNoturno),
      adicionalFinalSemana: toNum(extraFds),
      prazoPagamentoDias: Math.max(0, toNum(prazoDias)),
      ativo: true
    };

    if (!payload.nome) return;

    if (editing) {
      await updateLocation(editing.id, payload);
    } else {
      await addLocation(payload);
    }
    resetForm();
  };

  return (
    <>
      <div className="screen content-screen">
        <div className="home-top">
          <div>
            <h1 className="display">Locais</h1>
            <p className="hero-subtitle">Cadastre locais e agilize seu registro.</p>
          </div>
          <button className="home-menu" type="button" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}>
            <span />
            <span />
            <span />
          </button>
        </div>

        <div className="surface-card section stack">
          <div className="field-group">
            <label className="field-label">Nome</label>
            <input className="input" placeholder="Ex.: Hospital Central" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field-group">
            <label className="field-label">Valor padrão do plantão</label>
            <input className="input" placeholder="R$" value={valorBase} onChange={(e) => setValorBase(e.target.value)} />
          </div>
          <div className="field-group">
            <label className="field-label">Adicional noturno</label>
            <input className="input" placeholder="R$" value={extraNoturno} onChange={(e) => setExtraNoturno(e.target.value)} />
          </div>
          <div className="field-group">
            <label className="field-label">Adicional final de semana</label>
            <input className="input" placeholder="R$" value={extraFds} onChange={(e) => setExtraFds(e.target.value)} />
          </div>
          <div className="field-group">
            <label className="field-label">Prazo de pagamento (dias)</label>
            <input className="input" placeholder="30" value={prazoDias} onChange={(e) => setPrazoDias(e.target.value)} />
          </div>
          <button className="btn-main" onClick={() => void onSave()}>
            {editing ? 'Salvar alterações' : 'Criar local'}
          </button>
          {editing && (
            <button className="btn-secondary" onClick={resetForm}>Cancelar edição</button>
          )}
        </div>

        <div className="surface-card section stack">
          <div className="kpi-label">Seus locais</div>
          {locations.length === 0 && <div className="shifts-empty">Nenhum local cadastrado.</div>}
          {locations.map((location) => (
            <div key={location.id} className="goal-card">
              <div className="goal-title-row">
                <div className="goal-name">{location.nome}</div>
                <div className="goal-money">{formatBRL(location.valorPlantaoPadrao)}</div>
              </div>
              <div className="goal-meta-row">
                <span>Noturno: {formatBRL(location.adicionalNoturno)}</span>
                <span>FDS: {formatBRL(location.adicionalFinalSemana)}</span>
                <span>Prazo: {location.prazoPagamentoDias} dias</span>
              </div>
              <div className="goal-actions">
                <button className="goal-action-edit" onClick={() => openEdit(location)}>Editar</button>
                <button className="goal-action-delete" onClick={() => void removeLocation(location.id)}>Excluir</button>
              </div>
            </div>
          ))}
        </div>
      </div>
      <AppMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
    </>
  );
}

function Perfil() {
  const profile = useAppStore((s) => s.profile);
  const plan = useAppStore((s) => s.plan);
  const goals = useAppStore((s) => s.goals);
  const shifts = useAppStore((s) => s.shifts);
  const isHydratedFromCloud = useAppStore((s) => s.isHydratedFromCloud);
  const updateProfile = useAppStore((s) => s.updateProfile);
  const addGoal = useAppStore((s) => s.addGoal);
  const updateGoal = useAppStore((s) => s.updateGoal);
  const removeGoal = useAppStore((s) => s.removeGoal);
  const addShift = useAppStore((s) => s.addShift);
  const updateShift = useAppStore((s) => s.updateShift);
  const removeShift = useAppStore((s) => s.removeShift);
  const locations = useAppStore((s) => s.locations);
  const hydrateFromSupabase = useAppStore((s) => s.hydrateFromSupabase);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [nome, setNome] = useState(profile.nome);
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [assistantPlan, setAssistantPlan] = useState<AssistantPlan | null>(null);
  const [assistantLog, setAssistantLog] = useState<{ role: 'user' | 'assistant'; text: string }[]>([]);
  const userInitials = useMemo(() => {
    const parts = (profile.nome || 'Usuário').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'US';
    const first = parts[0]?.[0] ?? '';
    const second = parts.length > 1 ? parts[1]?.[0] ?? '' : (parts[0]?.[1] ?? '');
    return `${first}${second}`.toUpperCase() || 'US';
  }, [profile.nome]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (!supabase) return;
        const [{ data: authData }, profileRow] = await Promise.all([
          supabase.auth.getUser(),
          profileRepository.getCurrentUserProfile()
        ]);
        if (!active) return;
        setAuthUserId(authData.user?.id ?? null);
        setEmail(authData.user?.email ?? '');
        setIsAdmin(profileRow?.role === 'admin');
      } catch {
        if (!active) return;
        setIsAdmin(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const salvarPerfil = async () => {
    setEditError(null);
    setEditSuccess(null);
    try {
      await updateProfile({
        nome: nome.trim() || profile.nome
      });

      if (supabase) {
        const payload: { email?: string; password?: string } = {};
        const normalizedEmail = email.trim();
        if (normalizedEmail) payload.email = normalizedEmail;
        if (newPassword.trim()) payload.password = newPassword.trim();
        if (payload.email || payload.password) {
          const { error } = await supabase.auth.updateUser(payload);
          if (error) throw error;
        }
      }

      setEditSuccess('Dados atualizados com sucesso.');
      setNewPassword('');
      setEditOpen(false);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Não foi possível salvar agora.');
    }
  };

  const signOut = async () => {
    if (!supabase || signingOut) return;
    setSigningOut(true);
    await supabase.auth.signOut();
    setSigningOut(false);
  };

  const askAssistant = async () => {
    if (!assistantInput.trim() || assistantLoading) return;
    const userMessage = assistantInput.trim();
    setAssistantInput('');
    setAssistantLoading(true);
    setAssistantError(null);
    setAssistantLog((prev) => [...prev, { role: 'user', text: userMessage }]);
    try {
      const response = await fetch('/.netlify/functions/chat-adjust-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userMessage, snapshot: { profile, goals } })
      });
      const raw = await response.json();
      let plan = normalizeAssistantPlan(raw);
      if (plan.actions.length === 0) {
        const local = buildLocalAssistantPlan(userMessage, goals, shifts, locations);
        if (local) plan = local;
      }
      setAssistantPlan(plan);
      const text = plan.needs_clarification && plan.clarification_question
        ? `${plan.summary}\n${plan.clarification_question}`
        : plan.summary;
      setAssistantLog((prev) => [...prev, { role: 'assistant', text }]);
    } catch {
      setAssistantError('Não consegui falar com o assistente agora. Tente novamente.');
    } finally {
      setAssistantLoading(false);
    }
  };

  const applyAssistantPlan = async () => {
    if (!assistantPlan || assistantPlan.actions.length === 0 || assistantLoading) return;
    setAssistantLoading(true);
    setAssistantError(null);
    try {
      for (const action of assistantPlan.actions) {
        if (action.type === 'update_profile') {
          await updateProfile(action.changes);
        } else if (action.type === 'add_goal') {
          await addGoal(action.goal);
        } else if (action.type === 'update_goal') {
          await updateGoal(action.goalId, action.changes);
        } else if (action.type === 'remove_goal') {
          await removeGoal(action.goalId);
        } else if (action.type === 'add_shift') {
          await addShift({
            data: action.shift.data,
            tipo: action.shift.tipo,
            status: action.shift.status,
            modalidade: action.shift.modalidade,
            horas: action.shift.horas,
            localId: action.shift.localId
          });
        } else if (action.type === 'mark_paid_batch') {
          const targets = shifts.filter((s) => {
            if (action.filters.status && s.status !== action.filters.status) return false;
            if (action.filters.localId !== undefined && s.localId !== action.filters.localId) return false;
            const d = new Date(s.data);
            if (action.filters.month && d.getMonth() + 1 !== action.filters.month) return false;
            if (action.filters.year && d.getFullYear() !== action.filters.year) return false;
            return true;
          });
          for (const shift of targets) {
            await updateShift(shift.id, {
              status: 'paid',
              concluido: true,
              dataPagamento: new Date().toISOString().slice(0, 10)
            });
          }
        } else if (action.type === 'update_shift_status_batch') {
          const targets = shifts.filter((s) => {
            if (action.filters.status && s.status !== action.filters.status) return false;
            if (action.filters.localId !== undefined && s.localId !== action.filters.localId) return false;
            const d = new Date(s.data);
            if (action.filters.month && d.getMonth() + 1 !== action.filters.month) return false;
            if (action.filters.year && d.getFullYear() !== action.filters.year) return false;
            return true;
          });
          for (const shift of targets) {
            await updateShift(shift.id, {
              status: action.toStatus,
              concluido: action.toStatus === 'completed' || action.toStatus === 'paid',
              dataPagamento: action.toStatus === 'paid' ? new Date().toISOString().slice(0, 10) : shift.dataPagamento ?? null
            });
          }
        } else if (action.type === 'update_shift_value_batch') {
          const targets = shifts.filter((s) => {
            if (action.filters.status && s.status !== action.filters.status) return false;
            if (action.filters.localId !== undefined && s.localId !== action.filters.localId) return false;
            const d = new Date(s.data);
            if (action.filters.month && d.getMonth() + 1 !== action.filters.month) return false;
            if (action.filters.year && d.getFullYear() !== action.filters.year) return false;
            return true;
          });
          for (const shift of targets) {
            await updateShift(shift.id, { valor: Math.round(action.valor) });
          }
        } else if (action.type === 'remove_shift_batch') {
          const targets = shifts.filter((s) => {
            if (action.filters.status && s.status !== action.filters.status) return false;
            if (action.filters.localId !== undefined && s.localId !== action.filters.localId) return false;
            const d = new Date(s.data);
            if (action.filters.month && d.getMonth() + 1 !== action.filters.month) return false;
            if (action.filters.year && d.getFullYear() !== action.filters.year) return false;
            return true;
          });
          for (const shift of targets) {
            await removeShift(shift.id);
          }
        }
      }
      await hydrateFromSupabase();
      setAssistantLog((prev) => [...prev, { role: 'assistant', text: 'Mudanças aplicadas com sucesso.' }]);
      setAssistantPlan(null);
    } catch {
      setAssistantError('Não consegui aplicar as mudanças. Tente novamente.');
    } finally {
      setAssistantLoading(false);
    }
  };

  return (
    <>
      <div className="screen content-screen">
        <div className="home-top">
          <div>
            <h1 className="display">Perfil</h1>
            <p className="hero-subtitle">Seus principais indicadores</p>
          </div>
          <button className="home-menu" type="button" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}>
            <span />
            <span />
            <span />
          </button>
        </div>

        <div className="kpi-grid section">
          <div className="kpi"><div className="kpi-label">Nome</div><div className="kpi-value">{profile.nome}</div></div>
          <div className="kpi"><div className="kpi-label">Plantao base</div><div className="kpi-value">{formatBRL(profile.valorPlantao)}</div></div>
          <div className="kpi"><div className="kpi-label">Custo total no ano</div><div className="kpi-value">{formatBRL(plan.orcamentoAnualNecessario)}</div></div>
          <div className="kpi"><div className="kpi-label">Falta até dezembro</div><div className="kpi-value">{formatBRL(plan.orcamentoRestanteAteFimAno)}</div></div>
          <div className="kpi"><div className="kpi-label">Plantões até fim do ano</div><div className="kpi-value">{plan.plantoesAno}</div></div>
        </div>

        <div className="section profile-actions">
          <button className="btn-linklike" onClick={() => setEditOpen(true)}>Editar perfil</button>
          <button className="btn-main profile-primary-action" onClick={() => setAssistantOpen(true)}>Ajustar plano</button>
        </div>

        <div className="signout-bottom">
          <button className="btn-textonly" onClick={signOut} disabled={signingOut}>{signingOut ? 'Saindo...' : 'Sair'}</button>
        </div>

        {isAdmin && (
          <div className="section surface-card diag-panel">
            <div className="diag-head">
              <div className="kpi-label">Diagnóstico (admin)</div>
              <button className="diag-toggle" onClick={() => setDiagOpen((v) => !v)}>{diagOpen ? 'Ocultar' : 'Mostrar'}</button>
            </div>
            {diagOpen && (
              <div className="diag-grid">
                <div className="diag-item"><span>user_id</span><strong>{authUserId ?? '-'}</strong></div>
                <div className="diag-item"><span>cloud_hydrated</span><strong>{isHydratedFromCloud ? 'true' : 'false'}</strong></div>
                <div className="diag-item"><span>goals_count</span><strong>{goals.length}</strong></div>
                <div className="diag-item"><span>shifts_count</span><strong>{shifts.length}</strong></div>
                <div className="diag-item"><span>orcamento_anual</span><strong>{formatBRL(plan.orcamentoAnualNecessario)}</strong></div>
                <div className="diag-item"><span>restante_ate_dez</span><strong>{formatBRL(plan.orcamentoRestanteAteFimAno)}</strong></div>
              </div>
            )}
          </div>
        )}
      </div>
      <AppMenu open={menuOpen} onClose={() => setMenuOpen(false)} />

      {editOpen && (
        <div className="modal-overlay" onClick={() => setEditOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Editar perfil</h3>
            <div className="stack">
              <div className="field-group">
                <label className="field-label">Nome</label>
                <input className="input" placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} />
              </div>
              <div className="field-group">
                <label className="field-label">E-mail</label>
                <input className="input" placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="field-group">
                <label className="field-label">Nova senha</label>
                <input className="input" type="password" placeholder="Deixe em branco para manter" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
              </div>
              {editError && <div className="auth-error">{editError}</div>}
              {editSuccess && <div className="auth-success">{editSuccess}</div>}
              <button className="btn-main" onClick={salvarPerfil}>Salvar</button>
            </div>
          </div>
        </div>
      )}

      {assistantOpen && (
        <div className="assistant-screen">
          <div className="assistant-header">
            <h3 className="assistant-title">Ajustar plano</h3>
            <button className="assistant-close" onClick={() => setAssistantOpen(false)} aria-label="Fechar">×</button>
          </div>
          <div className="assistant-subtitle">Converse comigo para ajustar seu plano sem perder histórico.</div>
          <div className="assistant-examples-text">Exemplos: mudar plantão para 2200 · remover meta de casa · adicionar congresso de 8000</div>

          <div className="assistant-chat">
            {assistantLog.map((item, index) => (
              <div key={`${item.role}-${index}`} className={`assistant-msg ${item.role === 'user' ? 'user' : 'assistant'}`}>
                <div className="assistant-avatar">{item.role === 'user' ? userInitials : 'AI'}</div>
                <div className="assistant-bubble">
                  <span>{item.text}</span>
                </div>
              </div>
            ))}

            {assistantPlan && assistantPlan.actions.length > 0 && !assistantPlan.needs_clarification && (
              <div className="assistant-msg assistant">
                <div className="assistant-avatar">AI</div>
                <div className="assistant-bubble assistant-approval">
                  <div className="assistant-approval-text">{assistantPlan.summary}</div>
                  <div className="assistant-approval-meta">{assistantPlan.actions.length} ação(ões) pronta(s) para aplicar</div>
                  <button className="btn-main" onClick={() => void applyAssistantPlan()} disabled={assistantLoading}>
                    {assistantLoading ? 'Aplicando...' : 'Confirmar e aplicar'}
                  </button>
                </div>
              </div>
            )}
            {assistantError && <div className="auth-error">{assistantError}</div>}
          </div>

          <div className="assistant-input-row">
            <input
              className="input"
              placeholder="O que você quer ajustar?"
              value={assistantInput}
              onChange={(e) => setAssistantInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void askAssistant();
                }
              }}
            />
            <button className="btn-main" onClick={() => void askAssistant()} disabled={assistantLoading}>
              {assistantLoading ? 'Pensando...' : 'Enviar'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function App() {
  const uiVariant = String(import.meta.env.VITE_UI_VARIANT ?? 'v2').toLowerCase();
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAdvisor, setIsAdvisor] = useState(false);
  // derived synchronously from session — no DB call needed
  const onboardingCompleted = useAppStore((s) => s.onboardingCompleted);
  const isHydratedFromCloud = useAppStore((s) => s.isHydratedFromCloud);
  const tab = useAppStore((s) => s.tab);
  const setTab = useAppStore((s) => s.setTab);
  const recompute = useAppStore((s) => s.recompute);
  const hydrateFromSupabase = useAppStore((s) => s.hydrateFromSupabase);
  const markHydrationPending = useAppStore((s) => s.markHydrationPending);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session ?? null);
      setAuthLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, newSession) => {
      setSession(newSession);
      setAuthError(null);
      if (event === 'SIGNED_IN' && newSession) {
        markHydrationPending();
        setTab('home');
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, [markHydrationPending, setTab]);

  useEffect(() => {
    recompute();
  }, [recompute]);

  useEffect(() => {
    if (!session) return;
    hydrateFromSupabase();
  }, [session, hydrateFromSupabase]);

  useEffect(() => {
    const authEmail =
      session?.user.email ??
      (typeof session?.user.user_metadata?.email === 'string' ? session.user.user_metadata.email : null) ??
      null;
    setIsAdvisor(isAdvisorEmail(authEmail));
  }, [session]);

  const loginWithGoogle = async () => {
    if (loginLoading) return;
    if (!supabase) {
      setAuthError('Configuração de login não carregada no deploy. Verifique as variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no Netlify e faça novo deploy.');
      return;
    }
    setAuthError(null);
    setLoginLoading(true);
    const redirectTo = `${window.location.origin}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo }
    });
    if (error) setAuthError(error.message);
    setLoginLoading(false);
  };

  if (authLoading) {
    return (
      <div className="screen auth-screen">
        <div className="auth-card surface-card">
          <h1 className="hero-title">Carregando...</h1>
        </div>
      </div>
    );
  }

  if (!session) {
    return <LoginScreen loading={loginLoading} onGoogleLogin={loginWithGoogle} error={authError} />;
  }

  if (!isHydratedFromCloud) {
    return (
      <div className="screen auth-screen">
        <div className="auth-card surface-card">
          <h1 className="hero-title">Carregando dados...</h1>
        </div>
      </div>
    );
  }

  if (isAdvisor) return <AdvisorScreen />;

  return (
    <div className={`app-shell ${uiVariant === 'v2' ? 'ui-v2' : ''}`}>
      {!onboardingCompleted
        ? <Onboarding />
        : tab === 'home'
          ? <Home />
          : tab === 'metas'
            ? <Metas />
            : tab === 'simulacao'
              ? <Simulacao />
              : tab === 'plantoes'
                ? <Plantoes />
                : tab === 'pagamentos'
                  ? <Pagamentos />
                  : tab === 'agenda'
                    ? <Agenda />
                    : tab === 'locais'
                      ? <Locais />
                      : <Perfil />}
    </div>
  );
}
