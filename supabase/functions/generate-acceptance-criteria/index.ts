import { callNvidiaChat, extractToolArgsOrJson, NvidiaHttpError } from '../_shared/nvidia.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    const { title, description } = await req.json();
    if (!title || typeof title !== 'string') {
      return new Response(JSON.stringify({ error: 'title é obrigatório' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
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

    return new Response(JSON.stringify({ criteria }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    if (e instanceof NvidiaHttpError) {
      return new Response(JSON.stringify({ error: e.userMessage }), {
        status: e.status === 429 ? 429 : 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    console.error('generate-acceptance-criteria error', e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'Erro desconhecido' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
