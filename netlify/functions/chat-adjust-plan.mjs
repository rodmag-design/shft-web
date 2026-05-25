const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const SYSTEM_PROMPT = `
Você é um assistente de ajustes financeiros.
Interprete a mensagem do usuário e retorne SOMENTE JSON válido no formato:
{
  "summary": "resumo curto",
  "actions": [
    {"type":"update_profile","changes":{"valorPlantao":2200,"custoFixoMensal":12000}},
    {"type":"add_goal","goal":{"nome":"Congresso","valorAnual":8000,"categoria":"outro"}}
  ],
  "needs_clarification": false,
  "clarification_question": null
}

Regras:
- Tipos permitidos: update_profile, add_goal, update_goal, remove_goal
- Campos de profile permitidos: nome, valorPlantao, adicionalNoturno, adicionalFinalSemana, custoFixoMensal
- Categorias permitidas: carro, consultorio, curso, mudanca, equipamentos, outro
- Se estiver ambíguo, não invente. Retorne needs_clarification=true e pergunta objetiva.
- Se mencionar remover meta por nome, escolha a meta mais provável pelo snapshot.goals e retorne update/remove pelo goalId.
`;

function extractJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function fallbackPlan(message) {
  return {
    summary: `Entendi seu pedido: "${message}".`,
    actions: [],
    needs_clarification: true,
    clarification_question: 'Pode detalhar exatamente o que quer alterar? Ex: valor do plantão, adicionar/remover metas.'
  };
}

function numberFromText(text) {
  const matches = Array.from((text || '').replace(/\./g, '').replace(',', '.').matchAll(/(\d+(?:\.\d+)?)/g));
  if (matches.length === 0) return null;
  const values = matches
    .map((m) => Math.round(Number(m[1])))
    .filter((v) => Number.isFinite(v) && v >= 0);
  if (values.length === 0) return null;
  return Math.max(...values);
}

function normalizeName(name) {
  return (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function categoryFromGoalName(name) {
  const n = normalizeName(name);
  if (n.includes('carro')) return 'carro';
  if (n.includes('casa') || n.includes('imovel') || n.includes('reforma') || n.includes('entrada')) return 'mudanca';
  if (n.includes('estudo') || n.includes('curso')) return 'curso';
  return 'outro';
}

function inferGoalNameFromMessage(message) {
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
}

function findGoalByHint(snapshot, hint) {
  const goals = Array.isArray(snapshot?.goals) ? snapshot.goals : [];
  const h = normalizeName(hint);
  return goals.find((g) => normalizeName(g?.nome).includes(h) || h.includes(normalizeName(g?.nome)));
}

function ruleBasedPlan(message, snapshot) {
  const text = normalizeName(message);
  const actions = [];

  const pushProfile = (changes) => {
    actions.push({ type: 'update_profile', changes });
  };

  if ((text.includes('plantao') || text.includes('plantoes')) && (text.includes('mudar') || text.includes('alter') || text.includes('valor') || text.includes('base'))) {
    const v = numberFromText(message);
    if (v && v > 0) pushProfile({ valorPlantao: v });
  }

  if (text.includes('custo fixo') || text.includes('despesa fixa')) {
    const v = numberFromText(message);
    if (v && v >= 0) pushProfile({ custoFixoMensal: v });
  }

  if (text.includes('adicional noturno')) {
    const v = numberFromText(message);
    if (v && v >= 0) pushProfile({ adicionalNoturno: v });
  }

  if (text.includes('adicional') && (text.includes('fds') || text.includes('final de semana'))) {
    const v = numberFromText(message);
    if (v && v >= 0) pushProfile({ adicionalFinalSemana: v });
  }

  const removeMatch = text.match(/remover\s+(meta\s+de\s+)?([a-zA-ZÀ-ÿ\s]+)/i) || text.match(/tirar\s+(meta\s+de\s+)?([a-zA-ZÀ-ÿ\s]+)/i);
  if (removeMatch) {
    const hint = removeMatch[2]?.trim();
    const goal = findGoalByHint(snapshot, hint);
    if (goal?.id) actions.push({ type: 'remove_goal', goalId: goal.id });
  }

  const addMatch = text.match(/adicionar\s+([a-zA-ZÀ-ÿ\s]+?)(\s+de\s+(\d+[.,]?\d*))?$/i) || text.match(/criar\s+meta\s+de\s+([a-zA-ZÀ-ÿ\s]+?)(\s+de\s+(\d+[.,]?\d*))?$/i);
  const wantsAddGoal = /adicionar|acrescentar|incluir|novo objetivo|nova meta|criar meta|criar objetivo/.test(text);
  if (addMatch || wantsAddGoal) {
    const nomeExtraido = addMatch?.[1]?.trim();
    const nomeInferido = inferGoalNameFromMessage(message);
    const nome = nomeExtraido && nomeExtraido.length > 1 ? nomeExtraido : (nomeInferido ?? 'Novo objetivo');
    const value = numberFromText(message) ?? 0;
    if (nome) {
      actions.push({
        type: 'add_goal',
        goal: {
          nome: nome[0].toUpperCase() + nome.slice(1),
          valorAnual: Math.max(value, 0),
          categoria: categoryFromGoalName(nome)
        }
      });
    }
  }

  if (actions.length > 0) {
    return {
      summary: 'Preparei os ajustes solicitados. Revise e confirme para aplicar.',
      actions,
      needs_clarification: false,
      clarification_question: null
    };
  }

  return fallbackPlan(message);
}

export default async (req) => {
  if (req.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders, body: '' };
  }
  if (req.httpMethod !== 'POST') {
    return { statusCode: 405, headers: corsHeaders, body: 'Method not allowed' };
  }

  try {
    const { message, snapshot } = JSON.parse(req.body || '{}');
    if (!message || typeof message !== 'string') {
      return { statusCode: 400, headers: corsHeaders, body: JSON.stringify({ error: 'Missing message' }) };
    }

    const accountId = process.env.CF_ACCOUNT_ID;
    const token = process.env.CF_API_TOKEN;
    const model = process.env.CF_MODEL || '@cf/meta/llama-3.1-8b-instruct';

    if (!accountId || !token) {
      return {
        statusCode: 200,
        headers: corsHeaders,
        body: JSON.stringify(fallbackPlan(message))
      };
    }

    const prompt = `${SYSTEM_PROMPT}\n\nSnapshot atual:\n${JSON.stringify(snapshot ?? {}, null, 2)}\n\nMensagem do usuário:\n${message}`;
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${encodeURIComponent(model)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: prompt }
          ]
        })
      }
    );

    const data = await response.json();
    const outputText =
      (typeof data?.result?.response === 'string'
        ? data.result.response
        : Array.isArray(data?.result?.response)
          ? data.result.response.map((item) => (typeof item?.text === 'string' ? item.text : '')).join('\n')
          : null) ??
      data?.result?.output_text ??
      (Array.isArray(data?.result?.messages) ? data.result.messages.map((m) => m?.content ?? '').join('\n') : '');

    const parsed = extractJson(outputText);
    if (!parsed) {
      return {
        statusCode: 200,
        headers: corsHeaders,
        body: JSON.stringify(ruleBasedPlan(message, snapshot))
      };
    }

    return { statusCode: 200, headers: corsHeaders, body: JSON.stringify(parsed) };
  } catch (error) {
    try {
      const { message, snapshot } = JSON.parse(req.body || '{}');
      return {
        statusCode: 200,
        headers: corsHeaders,
        body: JSON.stringify(ruleBasedPlan(message, snapshot))
      };
    } catch {
      return {
        statusCode: 500,
        headers: corsHeaders,
        body: JSON.stringify({ error: error instanceof Error ? error.message : 'Unexpected error' })
      };
    }
  }
};
