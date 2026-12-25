export interface NvidiaChatOptions {
  model: string;
  fallbackModel?: string;
  messages: Array<{ role: string; content: string }>;
  tools?: unknown[];
  tool_choice?: unknown;
  temperature?: number;
  max_tokens?: number;
  timeoutMs?: number;
  enableThinking?: boolean;
}

export class NvidiaHttpError extends Error {
  status: number;
  body: string;
  userMessage: string;

  constructor(status: number, body: string, userMessage: string) {
    super(userMessage);
    this.name = 'NvidiaHttpError';
    this.status = status;
    this.body = body;
    this.userMessage = userMessage;
  }
}

function getUserMessageForStatus(status: number): string {
  if (status === 429) {
    return 'Limite de requisições da IA atingido. Tente novamente em instantes.';
  }
  if (status === 401 || status === 403) {
    return 'Chave de API da NVIDIA inválida ou sem permissão.';
  }
  return `Falha na IA (${status})`;
}

function shouldFallbackForStatus(status: number): boolean {
  return status === 404 || status === 429 || status >= 500;
}

export async function callNvidiaChat(options: NvidiaChatOptions): Promise<any> {
  const apiKey = Deno.env.get('NVIDIA_API_KEY');
  if (!apiKey) {
    throw new Error('NVIDIA_API_KEY não configurada');
  }

  const baseUrl = (Deno.env.get('NVIDIA_BASE_URL') || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');
  const endpoint = `${baseUrl}/chat/completions`;
  const timeoutMs = options.timeoutMs ?? 28000;
  const models = [options.model, ...(options.fallbackModel && options.fallbackModel !== options.model ? [options.fallbackModel] : [])];

  let lastError: unknown;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const hasFallback = i < models.length - 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const payload: Record<string, unknown> = {
        model,
        messages: options.messages,
        max_tokens: options.max_tokens ?? 2048,
      };
      if (options.temperature !== undefined) payload.temperature = options.temperature;
      if (options.tools !== undefined) payload.tools = options.tools;
      if (options.tool_choice !== undefined) payload.tool_choice = options.tool_choice;
      if (options.enableThinking === false) {
        payload.chat_template_kwargs = { enable_thinking: false };
      }

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!resp.ok) {
        const errText = await resp.text();
        console.error(`NVIDIA API error [${model}]`, resp.status, errText);
        if (hasFallback && shouldFallbackForStatus(resp.status)) {
          console.warn(`Tentando modelo fallback após erro ${resp.status} em ${model}`);
          lastError = new NvidiaHttpError(resp.status, errText, getUserMessageForStatus(resp.status));
          continue;
        }
        throw new NvidiaHttpError(resp.status, errText, getUserMessageForStatus(resp.status));
      }

      return await resp.json();
    } catch (err) {
      if (err instanceof NvidiaHttpError) {
        throw err;
      }
      console.error(`NVIDIA request failed [${model}]`, err);
      lastError = err;
      if (hasFallback) {
        console.warn(`Tentando modelo fallback após falha/timeout em ${model}`);
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (lastError instanceof NvidiaHttpError) {
    throw lastError;
  }
  const message = lastError instanceof Error ? lastError.message : 'Erro desconhecido ao chamar IA';
  throw new NvidiaHttpError(502, message, 'Erro ao processar com IA');
}

export function extractJsonFromContent(raw: string): any {
  const cleaned = String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error('Resposta da IA não é JSON válido');
  }
}

export function extractToolArgsOrJson(data: any): any {
  const toolCall = data?.choices?.[0]?.message?.tool_calls?.[0];
  const args = toolCall?.function?.arguments;
  if (args) {
    try {
      return typeof args === 'string' ? JSON.parse(args) : args;
    } catch (e) {
      console.error('Failed parsing tool_call arguments, falling back to content', e);
    }
  }
  const content = data?.choices?.[0]?.message?.content || '';
  return extractJsonFromContent(content);
}
