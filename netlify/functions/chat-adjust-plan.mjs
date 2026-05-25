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
      data?.result?.response ??
      data?.result?.output_text ??
      (Array.isArray(data?.result?.messages) ? data.result.messages.map((m) => m?.content ?? '').join('\n') : '');

    const parsed = extractJson(outputText);
    if (!parsed) {
      return {
        statusCode: 200,
        headers: corsHeaders,
        body: JSON.stringify(fallbackPlan(message))
      };
    }

    return { statusCode: 200, headers: corsHeaders, body: JSON.stringify(parsed) };
  } catch (error) {
    return {
      statusCode: 500,
      headers: corsHeaders,
      body: JSON.stringify({ error: error instanceof Error ? error.message : 'Unexpected error' })
    };
  }
};

