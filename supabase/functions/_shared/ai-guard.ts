import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import {
  AI_CORS_HEADERS,
  AiGuardError,
  InMemoryRateLimiter,
  authenticateAiRequestCore,
  jsonResponse,
  toGuardErrorResponse,
  verifyProductMembershipCore,
} from './ai-guard-core.ts';

export { AI_CORS_HEADERS, AiGuardError, jsonResponse, toGuardErrorResponse };

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = Deno.env.get(name);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const defaultRateLimiter = new InMemoryRateLimiter(
  parsePositiveIntEnv('AI_RATE_LIMIT_MAX_REQUESTS', 20),
  parsePositiveIntEnv('AI_RATE_LIMIT_WINDOW_MS', 60_000),
);

export interface AiGuardContext {
  userId: string;
  userClient: SupabaseClient;
}

export interface GuardAiRequestOptions {
  functionName: string;
  maxRequests?: number;
  windowMs?: number;
}

export async function guardAiRequest(
  req: Request,
  options: GuardAiRequestOptions,
): Promise<AiGuardContext> {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) {
    console.error(`[${options.functionName}] SUPABASE_URL ou SUPABASE_ANON_KEY não configurada`);
    throw new AiGuardError(500, 'Serviço de autenticação indisponível.');
  }

  const authHeader = req.headers.get('Authorization');
  let userClient: SupabaseClient | null = null;

  const { userId } = await authenticateAiRequestCore({
    authHeader,
    anonKey,
    functionName: options.functionName,
    rateLimiter: defaultRateLimiter,
    maxRequests: options.maxRequests,
    windowMs: options.windowMs,
    getUser: async (token) => {
      userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      const { data, error } = await userClient.auth.getUser(token);
      return { userId: data?.user?.id ?? null, error };
    },
  });

  return { userId, userClient: userClient! };
}

export async function assertProductMember(
  ctx: AiGuardContext,
  productId: unknown,
): Promise<void> {
  await verifyProductMembershipCore({
    userId: ctx.userId,
    productId,
    checkMember: async (userId, pid) => {
      const { data, error } = await ctx.userClient.rpc('is_product_member', {
        _user_id: userId,
        _product_id: pid,
      });
      return { isMember: data === true, error };
    },
  });
}
