import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { Buffer } from "node:buffer";
import { getDocumentProxy, extractText } from "https://esm.sh/unpdf@0.12.1";
import mammoth from "npm:mammoth@1.12.0";
import { callNvidiaChat, extractJsonFromContent, NvidiaHttpError } from "../_shared/nvidia.ts";
import {
  AI_CORS_HEADERS,
  AiGuardError,
  assertProductMember,
  guardAiRequest,
  jsonResponse,
  toGuardErrorResponse,
} from "../_shared/ai-guard.ts";

const MAX_FILE_BYTES = 15 * 1024 * 1024;

const SYSTEM_PROMPT = `Você é um Product Manager experiente. Analise o conteúdo enviado e extraia ou gere uma lista de TAREFAS de backlog acionáveis.

Retorne APENAS um JSON válido, sem markdown, sem explicações, neste formato exato:
{
  "tasks": [
    {
      "title": "Título curto e claro da tarefa",
      "description": "Descrição detalhada do que deve ser feito",
      "priority": "high",
      "status": "open"
    }
  ]
}

Regras:
- priority deve ser "high", "medium" ou "low"
- status deve ser sempre "open"
- title deve ser objetivo e acionável (verbo no infinitivo: "Implementar...", "Criar...")
- description deve ter 1-3 frases explicando o escopo
- Gere entre 3 e 15 tarefas, quebrando o épico em partes menores e independentes`;

function extensionFromName(fileName: string): string {
  const i = fileName.lastIndexOf(".");
  if (i < 0) return "";
  return fileName.slice(i + 1).toLowerCase();
}

async function extractTextFromUpload(fileBase64: string, fileName: string): Promise<string> {
  let buffer: Buffer;
  try { buffer = Buffer.from(fileBase64, "base64"); }
  catch { throw new Error("fileBase64 inválido"); }
  if (buffer.length === 0) throw new Error("Arquivo vazio");
  if (buffer.length > MAX_FILE_BYTES) {
    throw new Error(`Arquivo muito grande (máx. ${MAX_FILE_BYTES / (1024 * 1024)} MB)`);
  }
  const ext = extensionFromName(fileName);
  if (ext === "pdf") {
    const uint8 = new Uint8Array(buffer);
    const pdf = await getDocumentProxy(uint8);
    const { text } = await extractText(pdf, { mergePages: true });
    const merged = (Array.isArray(text) ? text.join("\n") : text || "").trim();
    return merged.replace(/\n--\s*\d+\s+of\s+\d+\s+--\s*\n?/g, "\n").trim();
  }
  if (ext === "docx") {
    const result = await mammoth.extractRawText({ buffer });
    return (result.value || "").trim();
  }
  if (ext === "txt" || ext === "md" || ext === "csv") {
    return new TextDecoder("utf-8", { fatal: false }).decode(buffer).trim();
  }
  throw new Error(`Formato não suportado: .${ext || "?"}`);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: AI_CORS_HEADERS });

  try {
    const guard = await guardAiRequest(req, { functionName: "import-tasks", maxRequests: 10 });

    const body = await req.json() as {
      fileBase64?: string;
      fileName?: string;
      text?: string;
      product_id?: string;
    };

    await assertProductMember(guard, body?.product_id);

    let textForAi: string;
    if (body.fileBase64 && body.fileBase64.length > 0) {
      const name = body.fileName?.trim() || "upload.bin";
      try {
        textForAi = await extractTextFromUpload(body.fileBase64, name);
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : "Erro ao ler o arquivo enviado." },
          400,
        );
      }
    } else if (body.text && body.text.trim().length > 0) {
      textForAi = body.text.trim();
    } else {
      return jsonResponse({ error: "Envie 'text' ou 'fileBase64' + 'fileName'." }, 400);
    }

    if (!textForAi) {
      return jsonResponse({ error: "Não foi possível extrair texto." }, 400);
    }

    const data = await callNvidiaChat({
      model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
      fallbackModel: "qwen/qwen4-35b-a3b",
      enableThinking: false,
      temperature: 0.2,
      max_tokens: 3500,
      timeoutMs: 35000,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Analise o conteúdo abaixo e extraia tarefas:\n\n${textForAi}` },
      ],
    });

    const content = data.choices?.[0]?.message?.content || "";
    let parsed;
    try {
      parsed = extractJsonFromContent(content);
    } catch (parseErr) {
      console.error("[import-tasks] invalid AI JSON output", {
        length: content.length,
        preview: content.slice(0, 200),
        error: parseErr,
      });
      return jsonResponse({ error: "IA retornou formato inválido. Tente novamente." }, 422);
    }

    return jsonResponse(parsed);
  } catch (e) {
    if (e instanceof AiGuardError) {
      return toGuardErrorResponse(e);
    }
    if (e instanceof NvidiaHttpError) {
      return jsonResponse({ error: e.userMessage }, e.status === 429 ? 429 : 502);
    }
    console.error("import-tasks error:", e);
    return jsonResponse({ error: "Erro interno ao importar tarefas." }, 500);
  }
});
