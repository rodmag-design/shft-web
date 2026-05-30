import type { Goal, GoalCategory, Location, Shift, ShiftStatus, ShiftType, UserProfile } from '../types/domain';

export type AssistantAction =
  | { type: 'update_profile'; changes: Partial<Pick<UserProfile, 'nome' | 'valorPlantao' | 'adicionalNoturno' | 'adicionalFinalSemana' | 'custoFixoMensal'>> }
  | { type: 'add_goal'; goal: { nome: string; valorAnual: number; categoria: GoalCategory; valorJaTem?: number } }
  | { type: 'update_goal'; goalId: string; changes: Partial<Pick<Goal, 'nome' | 'valorAnual' | 'categoria' | 'valorJaTem'>> }
  | { type: 'remove_goal'; goalId: string }
  | { type: 'add_shift'; shift: { data: string; tipo: ShiftType; status: ShiftStatus; modalidade: 'plantao' | 'meio_plantao' | 'horas'; horas?: number; localId?: string | null } }
  | { type: 'mark_paid_batch'; filters: { status?: ShiftStatus; month?: number; year?: number; localId?: string | null } }
  | { type: 'update_shift_status_batch'; filters: { status?: ShiftStatus; month?: number; year?: number; localId?: string | null }; toStatus: ShiftStatus }
  | { type: 'update_shift_value_batch'; filters: { status?: ShiftStatus; month?: number; year?: number; localId?: string | null }; valor: number }
  | { type: 'remove_shift_batch'; filters: { status?: ShiftStatus; month?: number; year?: number; localId?: string | null } };

export type AssistantPlan = {
  summary: string;
  actions: AssistantAction[];
  needs_clarification: boolean;
  clarification_question: string | null;
};

type ShiftFilters = { status?: ShiftStatus; month?: number; year?: number; localId?: string | null };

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

const parseDateFromMessage = (text: string): string | null => {
  const dmy = text.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}T12:00:00.000Z`;
  const ymd = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}T12:00:00.000Z`;
  const n = normalizeName(text);
  const now = new Date();
  if (n.includes('amanha')) {
    const d = new Date(now);
    d.setDate(now.getDate() + 1);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).toISOString();
  }
  if (n.includes('ontem')) {
    const d = new Date(now);
    d.setDate(now.getDate() - 1);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).toISOString();
  }
  if (n.includes('hoje')) {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).toISOString();
  }
  return null;
};

const monthFromText = (text: string): number | undefined => {
  const n = normalizeName(text);
  const months = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const index = months.findIndex((m) => n.includes(m));
  if (index >= 0) return index + 1;
  const mm = n.match(/\b(0?[1-9]|1[0-2])\/\d{4}\b/);
  if (mm) return Number(mm[1]);
  return undefined;
};

const yearFromText = (text: string): number | undefined => {
  const y = text.match(/\b(20\d{2})\b/);
  return y ? Number(y[1]) : undefined;
};

const typeFromText = (text: string): ShiftType => {
  const n = normalizeName(text);
  if (n.includes('noturno')) return 'noturno';
  if (n.includes('final') || n.includes('fds')) return 'final_de_semana';
  if (n.includes('extra')) return 'extra';
  return 'semana';
};

const statusFromText = (text: string): ShiftStatus | undefined => {
  const n = normalizeName(text);
  if (n.includes('planejado')) return 'planned';
  if (n.includes('realizado') || n.includes('concluido')) return 'completed';
  if (n.includes('pago')) return 'paid';
  if (n.includes('cancelado')) return 'canceled';
  return undefined;
};

const resolveLocalIdFromText = (text: string, locations: Location[]): string | null | undefined => {
  const n = normalizeName(text);
  if (n.includes('sem local')) return null;
  const hit = locations.find((l) => n.includes(normalizeName(l.nome)));
  return hit?.id;
};

const buildFilters = (text: string, locations: Location[]): ShiftFilters => ({
  status: statusFromText(text),
  month: monthFromText(text),
  year: yearFromText(text),
  localId: resolveLocalIdFromText(text, locations)
});

const countByFilters = (shifts: Shift[], filters: ShiftFilters) =>
  shifts.filter((s) => {
    if (filters.status && s.status !== filters.status) return false;
    if (filters.localId !== undefined && s.localId !== filters.localId) return false;
    const d = new Date(s.data);
    if (filters.month && d.getMonth() + 1 !== filters.month) return false;
    if (filters.year && d.getFullYear() !== filters.year) return false;
    return true;
  }).length;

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

export function buildLocalAssistantPlan(message: string, goals: Goal[], shifts: Shift[], locations: Location[]): AssistantPlan | null {
  const text = normalizeName(message);
  const actions: AssistantAction[] = [];

  if ((text.includes('plantao') || text.includes('plantoes')) && (text.includes('mudar') || text.includes('alter') || text.includes('valor') || text.includes('base'))) {
    const value = numberFromText(message);
    if (value && value > 0) {
      actions.push({ type: 'update_profile', changes: { valorPlantao: value } });
    }
  }

  const wantsAddShift = /adicionar|incluir|criar|registrar/.test(text) && /plantao|plantoes/.test(text);
  if (wantsAddShift) {
    const modalidade = text.includes('1/2') || text.includes('meio plantao') ? 'meio_plantao' : (text.includes('hora') ? 'horas' : 'plantao');
    const horas = modalidade === 'horas' ? (numberFromText(message) ?? 0) : undefined;
    const shiftDate = parseDateFromMessage(message) ?? new Date().toISOString();
    actions.push({
      type: 'add_shift',
      shift: {
        data: shiftDate,
        tipo: typeFromText(message),
        status: statusFromText(message) ?? 'planned',
        modalidade,
        horas: modalidade === 'horas' ? Math.max(horas ?? 0, 1) : undefined,
        localId: resolveLocalIdFromText(message, locations)
      }
    });
  }

  const wantsMarkPaid = /marcar|mudar/.test(text) && /pago|pagos/.test(text) && /plantao|plantoes/.test(text);
  if (wantsMarkPaid) {
    const filters = buildFilters(message, locations);
    if (!filters.status) filters.status = 'completed';
    actions.push({ type: 'mark_paid_batch', filters });
  }

  const wantsUpdateStatus = /mudar status|alterar status|status/.test(text) && /plantao|plantoes/.test(text);
  if (wantsUpdateStatus && !wantsMarkPaid) {
    const toStatus = statusFromText(message);
    if (toStatus) {
      const filters = buildFilters(message, locations);
      actions.push({ type: 'update_shift_status_batch', filters, toStatus });
    }
  }

  const wantsUpdateValue = /mudar valor|alterar valor|ajustar valor/.test(text) && /plantao|plantoes/.test(text);
  if (wantsUpdateValue) {
    const value = numberFromText(message);
    if (value && value > 0) {
      const filters = buildFilters(message, locations);
      actions.push({ type: 'update_shift_value_batch', filters, valor: value });
    }
  }

  const wantsRemoveShift = /remover|excluir|apagar/.test(text) && /plantao|plantoes/.test(text);
  if (wantsRemoveShift) {
    const filters = buildFilters(message, locations);
    actions.push({ type: 'remove_shift_batch', filters });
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
  const previewParts = actions.map((action) => {
    if (action.type === 'add_shift') return '1 novo plantão será criado';
    if (action.type === 'mark_paid_batch') return `${countByFilters(shifts, action.filters)} plantão(ões) serão marcados como pago`;
    if (action.type === 'update_shift_status_batch') return `${countByFilters(shifts, action.filters)} plantão(ões) terão status alterado`;
    if (action.type === 'update_shift_value_batch') return `${countByFilters(shifts, action.filters)} plantão(ões) terão valor alterado`;
    if (action.type === 'remove_shift_batch') return `${countByFilters(shifts, action.filters)} plantão(ões) serão removidos`;
    if (action.type === 'add_goal') return `Meta "${action.goal.nome}" será adicionada`;
    if (action.type === 'remove_goal') return 'Uma meta será removida';
    if (action.type === 'update_goal') return 'Uma meta será atualizada';
    if (action.type === 'update_profile') return 'Seu perfil será atualizado';
    return 'Ajuste preparado';
  });
  return {
    summary: `Prévia: ${previewParts.join(' · ')}`,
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
      continue;
    }
    if (action.type === 'add_shift' && action.shift && typeof action.shift === 'object') {
      const s = action.shift as Record<string, unknown>;
      const status: ShiftStatus = typeof s.status === 'string' && ['planned', 'completed', 'paid', 'canceled'].includes(s.status)
        ? (s.status as ShiftStatus)
        : 'planned';
      const tipo: ShiftType = typeof s.tipo === 'string' && ['semana', 'final_de_semana', 'noturno', 'extra'].includes(s.tipo)
        ? (s.tipo as ShiftType)
        : 'semana';
      const modalidade = typeof s.modalidade === 'string' && ['plantao', 'meio_plantao', 'horas'].includes(s.modalidade)
        ? (s.modalidade as 'plantao' | 'meio_plantao' | 'horas')
        : 'plantao';
      if (typeof s.data !== 'string') continue;
      actions.push({
        type: 'add_shift',
        shift: {
          data: s.data,
          tipo,
          status,
          modalidade,
          horas: typeof s.horas === 'number' ? Math.max(s.horas, 0) : undefined,
          localId: typeof s.localId === 'string' ? s.localId : null
        }
      });
      continue;
    }
    if (action.type === 'mark_paid_batch' && action.filters && typeof action.filters === 'object') {
      actions.push({ type: 'mark_paid_batch', filters: action.filters as ShiftFilters });
      continue;
    }
    if (action.type === 'update_shift_status_batch' && action.filters && typeof action.filters === 'object' && typeof action.toStatus === 'string') {
      actions.push({ type: 'update_shift_status_batch', filters: action.filters as ShiftFilters, toStatus: action.toStatus as ShiftStatus });
      continue;
    }
    if (action.type === 'update_shift_value_batch' && action.filters && typeof action.filters === 'object' && typeof action.valor === 'number') {
      actions.push({ type: 'update_shift_value_batch', filters: action.filters as ShiftFilters, valor: Math.max(0, action.valor) });
      continue;
    }
    if (action.type === 'remove_shift_batch' && action.filters && typeof action.filters === 'object') {
      actions.push({ type: 'remove_shift_batch', filters: action.filters as ShiftFilters });
    }
  }

  return {
    summary,
    actions,
    needs_clarification: Boolean(data.needs_clarification),
    clarification_question: typeof data.clarification_question === 'string' ? data.clarification_question : null
  };
}
