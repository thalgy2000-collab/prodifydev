// Edge function: suggest-task-impact
// Suggests a roadmap_impact percentage (0-100) for a backlog task relative to its initiative
import { callNvidiaChat, extractToolArgsOrJson, NvidiaHttpError } from '../_shared/nvidia.ts';
import {
  AI_CORS_HEADERS,
  AiGuardError,
  assertProductMember,
  guardAiRequest,
  jsonResponse,
  toGuardErrorResponse,
} from '../_shared/ai-guard.ts';

interface SiblingTask {
  title: string;
  story_points?: number | null;
  roadmap_impact?: number | null;
}

interface RequestBody {
  task: { title: string; description?: string; story_points?: number | null };
  initiative: { title: string; description?: string };
  siblings?: SiblingTask[];
  product_id?: string;
}

const SYSTEM_PROMPT = `Você é um Product Manager experiente. Estime quanto uma tarefa contribui (em %) para a conclusão de uma iniciativa do roadmap.
Considere o escopo da tarefa em relação ao escopo total da iniciativa, o esforço (story points) e como ela se compara às outras tarefas vinculadas.
A soma dos impactos das tarefas de uma mesma iniciativa idealmente fica próxima de 100%.
Seja realista: tarefas pequenas raramente passam de 15-20%, tarefas centrais podem chegar a 30-50%.`;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: AI_CORS_HEADERS });
  }

  try {
    const guard = await guardAiRequest(req, { functionName: 'suggest-task-impact' });

    const body = (await req.json()) as RequestBody;
    await assertProductMember(guard, body?.product_id);

    if (!body?.task?.title || !body?.initiative?.title) {
      return jsonResponse({ error: 'task.title e initiative.title são obrigatórios' }, 400);
    }

    const siblingsText = (body.siblings || []).length === 0
      ? '(nenhuma outra tarefa vinculada)'
      : (body.siblings || []).map(s => `- "${s.title}" (pts: ${s.story_points ?? '?'}, impacto atual: ${s.roadmap_impact ?? 0}%)`).join('\n');

    const userPrompt = `Iniciativa do Roadmap:
Título: ${body.initiative.title}
Descrição: ${body.initiative.description || '(sem descrição)'}

Tarefa a estimar:
Título: ${body.task.title}
Descrição: ${body.task.description || '(sem descrição)'}
Story Points: ${body.task.story_points ?? '?'}

Outras tarefas já vinculadas a esta iniciativa (para calibrar):
${siblingsText}

Sugira o impacto percentual desta tarefa na conclusão da iniciativa.`;

    const data = await callNvidiaChat({
      model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      fallbackModel: 'qwen/qwen4-35b-a3b',
      temperature: 0.3,
      max_tokens: 2048,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
      tools: [{
        type: 'function',
        function: {
          name: 'return_impact',
          description: 'Retorna o impacto estimado da tarefa na iniciativa',
          parameters: {
            type: 'object',
            properties: {
              impact: { type: 'integer', minimum: 0, maximum: 100, description: 'Impacto percentual (0-100)' },
              rationale: { type: 'string', description: 'Justificativa curta em português' },
              confidence: { type: 'number', minimum: 0, maximum: 1, description: 'Confiança de 0 a 1' },
            },
            required: ['impact', 'rationale', 'confidence'],
            additionalProperties: false,
          },
        },
      }],
      tool_choice: { type: 'function', function: { name: 'return_impact' } },
    });

    const parsed = extractToolArgsOrJson(data);
    const impact = Math.max(0, Math.min(100, Math.round(parsed?.impact ?? 0)));
    return jsonResponse({
      impact,
      rationale: parsed?.rationale || '',
      confidence: typeof parsed?.confidence === 'number' ? parsed.confidence : 0.5,
    });
  } catch (e) {
    if (e instanceof AiGuardError) {
      return toGuardErrorResponse(e);
    }
    if (e instanceof NvidiaHttpError) {
      return jsonResponse({ error: e.userMessage }, e.status === 429 ? 429 : 502);
    }
    console.error('suggest-task-impact error:', e);
    return jsonResponse({ error: 'Erro interno ao estimar impacto.' }, 500);
  }
});
