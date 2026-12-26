import { callNvidiaChat, extractToolArgsOrJson, NvidiaHttpError } from '../_shared/nvidia.ts';
import {
  AI_CORS_HEADERS,
  AiGuardError,
  assertProductMember,
  guardAiRequest,
  jsonResponse,
  toGuardErrorResponse,
} from '../_shared/ai-guard.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: AI_CORS_HEADERS });

  try {
    const guard = await guardAiRequest(req, { functionName: 'generate-acceptance-criteria' });

    const { title, description, product_id } = await req.json();
    await assertProductMember(guard, product_id);

    if (!title || typeof title !== 'string') {
      return jsonResponse({ error: 'title é obrigatório' }, 400);
    }

    const systemPrompt = `Você é um Product Manager experiente. Dada uma tarefa, gere entre 3 e 7 critérios de aceite claros, testáveis, em português, no estilo checklist (frases curtas, verbos no infinitivo ou "Deve..."). Não numere. Não inclua explicações.`;
    const userPrompt = `Título da tarefa: ${title}\n\nDescrição: ${description || '(sem descrição)'}\n\nGere os critérios de aceite.`;

    const data = await callNvidiaChat({
      model: 'qwen/qwen4-35b-a3b',
      fallbackModel: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      temperature: 0.3,
      max_tokens: 2048,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      tools: [{
        type: 'function',
        function: {
          name: 'return_criteria',
          description: 'Retorna a lista de critérios de aceite gerados.',
          parameters: {
            type: 'object',
            properties: {
              criteria: {
                type: 'array',
                items: { type: 'string' },
                description: 'Lista de critérios de aceite (3 a 7 itens).',
              },
            },
            required: ['criteria'],
            additionalProperties: false,
          },
        },
      }],
      tool_choice: { type: 'function', function: { name: 'return_criteria' } },
    });

    let criteria: string[] = [];
    try {
      const parsed = extractToolArgsOrJson(data);
      criteria = Array.isArray(parsed?.criteria) ? parsed.criteria : [];
    } catch (e) {
      console.error('Failed parsing criteria output', e);
    }
    criteria = criteria.map((s) => String(s).trim()).filter(Boolean).slice(0, 10);

    return jsonResponse({ criteria });
  } catch (e) {
    if (e instanceof AiGuardError) {
      return toGuardErrorResponse(e);
    }
    if (e instanceof NvidiaHttpError) {
      return jsonResponse({ error: e.userMessage }, e.status === 429 ? 429 : 502);
    }
    console.error('generate-acceptance-criteria error', e);
    return jsonResponse({ error: 'Erro interno ao gerar critérios de aceite.' }, 500);
  }
});
