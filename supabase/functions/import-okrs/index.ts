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

const SYSTEM_PROMPT = `Você é um especialista em OKRs. Analise o conteúdo do arquivo enviado e extraia ou sugira Objetivos e Key Results estruturados.

Retorne APENAS um JSON válido, sem markdown, sem explicações, neste formato exato:
{
  "objectives": [
    {
      "title": "Título do objetivo",
      "category": "professional",
      "quarter": "Q2 2026",
      "key_results": [
        {
          "title": "Título do KR",
          "current_value": 0,
          "target_value": 100,
          "unit": "%"
        }
      ]
    }
  ]
}

Regras:
- category deve ser sempre "professional"
- quarter deve ser o trimestre mais próximo do contexto ou "Q2 2026"
- unit pode ser "%", "un", "R$", "h" conforme o contexto
- Gere no mínimo 1 e no máximo 5 objetivos
- Cada objetivo deve ter entre 1 e 4 key results`;

function extensionFromName(fileName: string): string {
  const i = fileName.lastIndexOf(".");
  if (i < 0) return "";
  return fileName.slice(i + 1).toLowerCase();
}

async function extractTextFromUpload(
  fileBase64: string,
  fileName: string,
): Promise<string> {
  let buffer: Buffer;
  try {
    buffer = Buffer.from(fileBase64, "base64");
  } catch {
    throw new Error("fileBase64 inválido");
  }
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

  throw new Error(`Formato não suportado para extração: .${ext || "?"}`);
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: AI_CORS_HEADERS });
  }

  try {
    const guard = await guardAiRequest(req, { functionName: "import-okrs", maxRequests: 10 });

    const body = await req.json() as {
      fileBase64?: string;
      fileName?: string;
      fileContent?: string;
      text?: string;
      product_id?: string;
      quarter?: string;
    };

    await assertProductMember(guard, body?.product_id);

    console.log("[import-okrs] received body keys:", Object.keys(body || {}), {
      hasText: !!body?.text,
      textLen: body?.text?.length ?? 0,
      hasFile: !!body?.fileBase64,
      fileName: body?.fileName,
      product_id: body?.product_id,
      quarter: body?.quarter,
    });

    let textForAi: string;

    if (body.fileBase64 && typeof body.fileBase64 === "string" && body.fileBase64.length > 0) {
      const name = typeof body.fileName === "string" && body.fileName.trim()
        ? body.fileName.trim()
        : "upload.bin";
      try {
        textForAi = await extractTextFromUpload(body.fileBase64, name);
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : "Erro ao ler o arquivo enviado." },
          400,
        );
      }
    } else if (body.text && typeof body.text === "string" && body.text.trim().length > 0) {
      textForAi = body.text.trim();
    } else if (body.fileContent && typeof body.fileContent === "string") {
      textForAi = body.fileContent.trim();
    } else {
      return jsonResponse(
        { error: "Envie 'text' (conteúdo) ou 'fileBase64' + 'fileName'." },
        400,
      );
    }

    const quarterHint = typeof body.quarter === "string" && body.quarter.trim()
      ? body.quarter.trim()
      : "Q2 2026";

    if (!textForAi) {
      return jsonResponse(
        { error: "Não foi possível extrair texto do arquivo. Tente outro PDF ou formato." },
        400,
      );
    }

    const userPrompt = `Trimestre alvo: ${quarterHint}.\n\nAnalise o seguinte conteúdo e extraia OKRs:\n\n${textForAi}`;

    const data = await callNvidiaChat({
      model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
      fallbackModel: "qwen/qwen4-35b-a3b",
      temperature: 0.2,
      max_tokens: 4096,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
    });

    const content = data.choices?.[0]?.message?.content || "";
    let parsed;
    try {
      parsed = extractJsonFromContent(content);
    } catch (parseErr) {
      console.error("[import-okrs] invalid AI JSON output", {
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
    console.error("import-okrs error:", e);
    return jsonResponse({ error: "Erro interno ao importar OKRs." }, 500);
  }
});
