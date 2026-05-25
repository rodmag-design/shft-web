import type { Goal, GoalCategory, UserProfile } from '../types/domain';

export type AssistantAction =
  | { type: 'update_profile'; changes: Partial<Pick<UserProfile, 'nome' | 'valorPlantao' | 'adicionalNoturno' | 'adicionalFinalSemana' | 'custoFixoMensal'>> }
  | { type: 'add_goal'; goal: { nome: string; valorAnual: number; categoria: GoalCategory; valorJaTem?: number } }
  | { type: 'update_goal'; goalId: string; changes: Partial<Pick<Goal, 'nome' | 'valorAnual' | 'categoria' | 'valorJaTem'>> }
  | { type: 'remove_goal'; goalId: string };

export type AssistantPlan = {
  summary: string;
  actions: AssistantAction[];
  needs_clarification: boolean;
  clarification_question: string | null;
};

const normalizeName = (name: string) =>
  (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const numberFromText = (text: string) => {
  const matches = Array.from((text || '').replace(/\./g, '').replace(',', '.').matchAll(/(\d+(?:\.\d+)?)/g));
  if (matches.length === 0) return null;
  const values = matches
    .map((m) => Math.round(Number(m[1])))
    .filter((v) => Number.isFinite(v) && v >= 0);
  if (values.length === 0) return null;
  return Math.max(...values);
};

const categoryFromGoalName = (name: string): GoalCategory => {
  const n = normalizeName(name);
  if (n.includes('carro')) return 'carro';
  if (n.includes('casa') || n.includes('imovel') || n.includes('reforma') || n.includes('entrada')) return 'mudanca';
  if (n.includes('estudo') || n.includes('curso')) return 'curso';
  return 'outro';
};

const inferGoalNameFromMessage = (message: string): string | null => {
  const n = normalizeName(message);
  if (n.includes('casar') || n.includes('casamento')) return 'Casamento';
  if (n.includes('viagem')) return 'Viagem';
  if (n.includes('congresso')) return 'Congresso';
  if (n.includes('estudo') || n.includes('curso')) return 'Estudos';
  if (n.includes('carro')) return 'Carro';
  if (n.includes('casa') || n.includes('imovel') || n.includes('reforma') || n.includes('entrada')) return 'Casa';
  if (n.includes('filho') || n.includes('filhos')) return 'Filhos';
  if (n.includes('evento')) return 'Evento importante';
  return null;
};

export function buildLocalAssistantPlan(message: string, goals: Goal[]): AssistantPlan | null {
  const text = normalizeName(message);
  const actions: AssistantAction[] = [];

  if ((text.includes('plantao') || text.includes('plantoes')) && (text.includes('mudar') || text.includes('alter') || text.includes('valor') || text.includes('base'))) {
    const value = numberFromText(message);
    if (value && value > 0) {
      actions.push({ type: 'update_profile', changes: { valorPlantao: value } });
    }
  }

  if (text.includes('custo fixo') || text.includes('despesa fixa')) {
    const value = numberFromText(message);
    if (value !== null && value >= 0) {
      actions.push({ type: 'update_profile', changes: { custoFixoMensal: value } });
    }
  }

  const removeMatch = text.match(/remover\s+(meta\s+de\s+)?([a-zA-ZÀ-ÿ\s]+)/i) || text.match(/tirar\s+(meta\s+de\s+)?([a-zA-ZÀ-ÿ\s]+)/i);
  if (removeMatch?.[2]) {
    const hint = normalizeName(removeMatch[2]);
    const goal = goals.find((g) => {
      const name = normalizeName(g.nome);
      return name.includes(hint) || hint.includes(name);
    });
    if (goal) actions.push({ type: 'remove_goal', goalId: goal.id });
  }

  const addMatch = text.match(/adicionar\s+([a-zA-ZÀ-ÿ\s]+?)(\s+de\s+(\d+[.,]?\d*))?$/i) || text.match(/criar\s+meta\s+de\s+([a-zA-ZÀ-ÿ\s]+?)(\s+de\s+(\d+[.,]?\d*))?$/i);
  const wantsAddGoal = /adicionar|acrescentar|incluir|novo objetivo|nova meta|criar meta|criar objetivo/.test(text);
  if (addMatch?.[1] || wantsAddGoal) {
    const extractedName = addMatch?.[1]?.trim();
    const inferredName = inferGoalNameFromMessage(message);
    const name = extractedName && extractedName.length > 1 ? extractedName : inferredName ?? 'Novo objetivo';
    const value = numberFromText(message) ?? 0;
    actions.push({
      type: 'add_goal',
      goal: {
        nome: name[0].toUpperCase() + name.slice(1),
        valorAnual: Math.max(value, 0),
        categoria: categoryFromGoalName(name)
      }
    });
  }

  if (actions.length === 0) return null;
  return {
    summary: 'Preparei os ajustes solicitados. Revise e confirme para aplicar.',
    actions,
    needs_clarification: false,
    clarification_question: null
  };
}

export function normalizeAssistantPlan(raw: unknown): AssistantPlan {
  const fallback: AssistantPlan = {
    summary: 'Não consegui interpretar com segurança. Pode reformular o pedido?',
    actions: [],
    needs_clarification: true,
    clarification_question: 'O que você quer ajustar exatamente?'
  };
  if (!raw || typeof raw !== 'object') return fallback;

  const data = raw as Record<string, unknown>;
  const summary = typeof data.summary === 'string' ? data.summary : fallback.summary;
  const actionsRaw = Array.isArray(data.actions) ? data.actions : [];
  const actions: AssistantAction[] = [];
  const validCategories: GoalCategory[] = ['carro', 'consultorio', 'curso', 'mudanca', 'equipamentos', 'outro'];

  for (const actionRaw of actionsRaw) {
    if (!actionRaw || typeof actionRaw !== 'object') continue;
    const action = actionRaw as Record<string, unknown>;
    if (action.type === 'update_profile' && action.changes && typeof action.changes === 'object') {
      const c = action.changes as Record<string, unknown>;
      actions.push({
        type: 'update_profile',
        changes: {
          nome: typeof c.nome === 'string' ? c.nome : undefined,
          valorPlantao: typeof c.valorPlantao === 'number' ? Math.max(c.valorPlantao, 0) : undefined,
          adicionalNoturno: typeof c.adicionalNoturno === 'number' ? Math.max(c.adicionalNoturno, 0) : undefined,
          adicionalFinalSemana: typeof c.adicionalFinalSemana === 'number' ? Math.max(c.adicionalFinalSemana, 0) : undefined,
          custoFixoMensal: typeof c.custoFixoMensal === 'number' ? Math.max(c.custoFixoMensal, 0) : undefined
        }
      });
      continue;
    }
    if (action.type === 'add_goal' && action.goal && typeof action.goal === 'object') {
      const g = action.goal as Record<string, unknown>;
      if (typeof g.nome !== 'string') continue;
      const categoria = typeof g.categoria === 'string' && validCategories.includes(g.categoria as GoalCategory) ? (g.categoria as GoalCategory) : 'outro';
      actions.push({
        type: 'add_goal',
        goal: {
          nome: g.nome.trim(),
          valorAnual: typeof g.valorAnual === 'number' ? Math.max(g.valorAnual, 0) : 0,
          valorJaTem: typeof g.valorJaTem === 'number' ? Math.max(g.valorJaTem, 0) : 0,
          categoria
        }
      });
      continue;
    }
    if (action.type === 'update_goal' && typeof action.goalId === 'string' && action.changes && typeof action.changes === 'object') {
      const g = action.changes as Record<string, unknown>;
      const patch: Partial<Pick<Goal, 'nome' | 'valorAnual' | 'categoria' | 'valorJaTem'>> = {};
      if (typeof g.nome === 'string') patch.nome = g.nome.trim();
      if (typeof g.valorAnual === 'number') patch.valorAnual = Math.max(g.valorAnual, 0);
      if (typeof g.valorJaTem === 'number') patch.valorJaTem = Math.max(g.valorJaTem, 0);
      if (typeof g.categoria === 'string' && validCategories.includes(g.categoria as GoalCategory)) {
        patch.categoria = g.categoria as GoalCategory;
      }
      actions.push({ type: 'update_goal', goalId: action.goalId, changes: patch });
      continue;
    }
    if (action.type === 'remove_goal' && typeof action.goalId === 'string') {
      actions.push({ type: 'remove_goal', goalId: action.goalId });
    }
  }

  return {
    summary,
    actions,
    needs_clarification: Boolean(data.needs_clarification),
    clarification_question: typeof data.clarification_question === 'string' ? data.clarification_question : null
  };
}
