export const AI_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class AiGuardError extends Error {
  status: number;
  userMessage: string;
  retryAfterSeconds?: number;

  constructor(status: number, userMessage: string, retryAfterSeconds?: number) {
    super(userMessage);
    this.name = 'AiGuardError';
    this.status = status;
    this.userMessage = userMessage;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function jsonResponse(
  payload: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...AI_CORS_HEADERS,
      'Content-Type': 'application/json',
      ...(extraHeaders || {}),
    },
  });
}

export function toGuardErrorResponse(err: AiGuardError): Response {
  const extraHeaders = err.retryAfterSeconds
    ? { 'Retry-After': String(err.retryAfterSeconds) }
    : undefined;
  return jsonResponse({ error: err.userMessage }, err.status, extraHeaders);
}

export function extractBearerToken(
  authHeader: string | null,
  anonKey?: string | null,
): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  if (!token) return null;
  if (anonKey && token === anonKey.trim()) return null;
  return token;
}

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export interface RateLimitCheckOptions {
  maxRequests?: number;
  windowMs?: number;
  now?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class InMemoryRateLimiter {
  private readonly defaultMaxRequests: number;
  private readonly defaultWindowMs: number;
  private readonly maxKeys: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(defaultMaxRequests = 20, defaultWindowMs = 60_000, maxKeys = 5_000) {
    this.defaultMaxRequests = defaultMaxRequests;
    this.defaultWindowMs = defaultWindowMs;
    this.maxKeys = maxKeys;
  }

  check(key: string, options?: RateLimitCheckOptions): RateLimitResult {
    const maxRequests = options?.maxRequests ?? this.defaultMaxRequests;
    const windowMs = options?.windowMs ?? this.defaultWindowMs;
    const now = options?.now ?? Date.now();

    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => now - ts < windowMs);

    if (active.length >= maxRequests) {
      const oldestInWindow = active[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
      this.buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    active.push(now);
    this.buckets.set(key, active);

    if (this.buckets.size > this.maxKeys) {
      this.prune(now, windowMs);
    }

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }

  private prune(now: number, windowMs: number): void {
    for (const [k, timestamps] of this.buckets.entries()) {
      const active = timestamps.filter((ts) => now - ts < windowMs);
      if (active.length === 0) {
        this.buckets.delete(k);
      } else {
        this.buckets.set(k, active);
      }
    }
  }

  reset(): void {
    this.buckets.clear();
  }
}

export interface AuthenticateAiRequestParams {
  authHeader: string | null;
  anonKey?: string | null;
  functionName: string;
  getUser: (token: string) => Promise<{ userId: string | null; error?: unknown }>;
  rateLimiter: InMemoryRateLimiter;
  maxRequests?: number;
  windowMs?: number;
  now?: number;
}

export async function authenticateAiRequestCore(
  params: AuthenticateAiRequestParams,
): Promise<{ userId: string; remaining: number }> {
  const token = extractBearerToken(params.authHeader, params.anonKey);
  if (!token) {
    throw new AiGuardError(401, 'Autenticação necessária para usar recursos de IA.');
  }

  const { userId, error } = await params.getUser(token);
  if (error || !userId) {
    throw new AiGuardError(401, 'Sessão inválida ou expirada. Faça login novamente.');
  }

  const limit = params.rateLimiter.check(`${params.functionName}:${userId}`, {
    maxRequests: params.maxRequests,
    windowMs: params.windowMs,
    now: params.now,
  });

  if (!limit.allowed) {
    throw new AiGuardError(
      429,
      'Muitas requisições de IA em pouco tempo. Aguarde alguns segundos e tente novamente.',
      limit.retryAfterSeconds,
    );
  }

  return { userId, remaining: limit.remaining };
}

export interface VerifyProductMembershipParams {
  userId: string;
  productId: unknown;
  checkMember: (userId: string, productId: string) => Promise<{ isMember: boolean; error?: unknown }>;
}

export async function verifyProductMembershipCore(
  params: VerifyProductMembershipParams,
): Promise<void> {
  if (params.productId === undefined || params.productId === null || params.productId === '') {
    return;
  }

  if (typeof params.productId !== 'string' || !isValidUuid(params.productId.trim())) {
    throw new AiGuardError(400, 'Identificador do produto inválido.');
  }

  const normalizedProductId = params.productId.trim();
  const { isMember, error } = await params.checkMember(params.userId, normalizedProductId);
  if (error || !isMember) {
    throw new AiGuardError(403, 'Você não tem permissão para usar a IA neste produto.');
  }
}
