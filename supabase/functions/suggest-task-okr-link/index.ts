import { callNvidiaChat, extractToolArgsOrJson, NvidiaHttpError } from '../_shared/nvidia.ts';
import {
  AI_CORS_HEADERS,
  AiGuardError,
  assertProductMember,
  guardAiRequest,
  jsonResponse,
  toGuardErrorResponse,
} from '../_shared/ai-guard.ts';

interface KRInput { id: string; title: string; unit?: string; }
interface ObjectiveInput { id: string; title: string; quarter?: string; keyResults: KRInput[]; }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: AI_CORS_HEADERS });

  try {
    const guard = await guardAiRequest(req, { functionName: 'suggest-task-okr-link' });

    const { title, description, objectives, product_id } = await req.json();
    await assertProductMember(guard, product_id);

    if (!title || !Array.isArray(objectives) || objectives.length === 0) {
      return jsonResponse({ error: 'title e objectives são obrigatórios' }, 400);
    }

    const objectiveIds = objectives.map((o: ObjectiveInput) => o.id);
    const krIds = objectives.flatMap((o: ObjectiveInput) => o.keyResults.map(k => k.id));

    const okrCatalog = objectives.map((o: ObjectiveInput, i: number) => {
      const krs = o.keyResults.map((k, j) => `    - KR ${i + 1}.${j + 1} [${k.id}] ${k.title}${k.unit ? ` (${k.unit})` : ''}`).join('\n');
      return `Objetivo ${i + 1} [${o.id}]${o.quarter ? ` (${o.quarter})` : ''}: ${o.title}\n${krs || '    (sem KRs)'}`;
    }).join('\n\n');

    const systemPrompt = `Você é um Product Manager experiente. Sua tarefa é vincular uma tarefa de backlog ao Objetivo (OKR) e Key Result mais relevantes da lista fornecida. Sempre retorne IDs EXATOS da lista. Se nenhum item for verdadeiramente relevante, retorne objective_id e key_result_id como null. A confiança deve refletir o quão clara é a relação semântica (0.0 a 1.0).`;

    const userPrompt = `Tarefa:\nTítulo: ${title}\nDescrição: ${description || '(sem descrição)'}\n\nOKRs disponíveis:\n${okrCatalog}\n\nEscolha o objetivo e o KR mais relevantes (ou null se nada for adequado).`;

    const data = await callNvidiaChat({
      model: 'qwen/qwen4-35b-a3b',
      fallbackModel: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      temperature: 0.2,
      max_tokens: 2048,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      tools: [{
        type: 'function',
        function: {
          name: 'suggest_link',
          description: 'Retorna o objetivo e KR sugeridos para a tarefa.',
          parameters: {
            type: 'object',
            properties: {
              objective_id: { type: ['string', 'null'], description: 'ID do objetivo escolhido (deve estar na lista) ou null.' },
              key_result_id: { type: ['string', 'null'], description: 'ID do KR escolhido (deve pertencer ao objetivo) ou null.' },
              confidence: { type: 'number', description: 'Confiança da sugestão entre 0 e 1.' },
              rationale: { type: 'string', description: 'Justificativa curta (1-2 frases) em português.' },
            },
            required: ['objective_id', 'key_result_id', 'confidence', 'rationale'],
            additionalProperties: false,
          },
        },
      }],
      tool_choice: { type: 'function', function: { name: 'suggest_link' } },
    });

    let parsed: any = {};
    try { parsed = extractToolArgsOrJson(data); } catch (e) { console.error('Failed parsing tool args', e); }

    // Sanitize: ensure ids exist in the provided lists
    let objective_id: string | null = parsed?.objective_id ?? null;
    let key_result_id: string | null = parsed?.key_result_id ?? null;
    if (objective_id && !objectiveIds.includes(objective_id)) objective_id = null;
    if (key_result_id && !krIds.includes(key_result_id)) key_result_id = null;
    // Ensure KR belongs to objective
    if (objective_id && key_result_id) {
      const obj = objectives.find((o: ObjectiveInput) => o.id === objective_id);
      if (!obj?.keyResults.some(k => k.id === key_result_id)) key_result_id = null;
    }

    return jsonResponse({
      objective_id,
      key_result_id,
      confidence: typeof parsed?.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0,
      rationale: typeof parsed?.rationale === 'string' ? parsed.rationale : '',
    });
  } catch (e) {
    if (e instanceof AiGuardError) {
      return toGuardErrorResponse(e);
    }
    if (e instanceof NvidiaHttpError) {
      return jsonResponse({ error: e.userMessage }, e.status === 429 ? 429 : 502);
    }
    console.error('suggest-task-okr-link error', e);
    return jsonResponse({ error: 'Erro interno ao sugerir vínculo com OKR.' }, 500);
  }
});
