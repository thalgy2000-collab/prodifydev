// Edge function: suggest-task-impact
// Suggests a roadmap_impact percentage (0-100) for a backlog task relative to its initiative
import { callNvidiaChat, extractToolArgsOrJson, NvidiaHttpError } from '../_shared/nvidia.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

interface SiblingTask {
  title: string;
  story_points?: number | null;
  roadmap_impact?: number | null;
}

interface RequestBody {
  task: { title: string; description?: string; story_points?: number | null };
  initiative: { title: string; description?: string };
  siblings?: SiblingTask[];
}

const SYSTEM_PROMPT = `Você é um Product Manager experiente. Estime quanto uma tarefa contribui (em %) para a conclusão de uma iniciativa do roadmap.
Considere o escopo da tarefa em relação ao escopo total da iniciativa, o esforço (story points) e como ela se compara às outras tarefas vinculadas.
A soma dos impactos das tarefas de uma mesma iniciativa idealmente fica próxima de 100%.
Seja realista: tarefas pequenas raramente passam de 15-20%, tarefas centrais podem chegar a 30-50%.`;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = (await req.json()) as RequestBody;
    if (!body?.task?.title || !body?.initiative?.title) {
      return new Response(JSON.stringify({ error: 'task.title e initiative.title são obrigatórios' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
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
    return new Response(JSON.stringify({
      impact,
      rationale: parsed?.rationale || '',
      confidence: typeof parsed?.confidence === 'number' ? parsed.confidence : 0.5,
    }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    if (e instanceof NvidiaHttpError) {
      return new Response(JSON.stringify({ error: e.userMessage }), {
        status: e.status === 429 ? 429 : 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    console.error('suggest-task-impact error:', e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'Erro desconhecido' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
