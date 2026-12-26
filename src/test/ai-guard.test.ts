import { describe, expect, it, vi } from 'vitest';
import {
  AI_CORS_HEADERS,
  AiGuardError,
  InMemoryRateLimiter,
  authenticateAiRequestCore,
  extractBearerToken,
  toGuardErrorResponse,
  verifyProductMembershipCore,
} from '../../supabase/functions/_shared/ai-guard-core';

const VALID_PRODUCT_ID = '11111111-2222-4333-8444-555555555555';
const FAKE_ANON_KEY = 'anon-public-key-value';

describe('extractBearerToken', () => {
  it('retorna null quando header está ausente, vazio ou sem prefixo Bearer', () => {
    expect(extractBearerToken(null)).toBeNull();
    expect(extractBearerToken('')).toBeNull();
    expect(extractBearerToken('Basic abc123')).toBeNull();
    expect(extractBearerToken('Bearer   ')).toBeNull();
  });

  it('rejeita token igual à chave anon pública', () => {
    expect(extractBearerToken(`Bearer ${FAKE_ANON_KEY}`, FAKE_ANON_KEY)).toBeNull();
  });

  it('extrai token válido (inclusive prefixo bearer em minúsculo)', () => {
    expect(extractBearerToken('Bearer user-jwt-123', FAKE_ANON_KEY)).toBe('user-jwt-123');
    expect(extractBearerToken('bearer user-jwt-456 ', FAKE_ANON_KEY)).toBe('user-jwt-456');
  });
});

describe('authenticateAiRequestCore', () => {
  it('bloqueia com 401 quando falta header Authorization', async () => {
    const rateLimiter = new InMemoryRateLimiter(5, 60_000);
    const getUser = vi.fn();

    await expect(
      authenticateAiRequestCore({
        authHeader: null,
        anonKey: FAKE_ANON_KEY,
        functionName: 'generate-acceptance-criteria',
        getUser,
        rateLimiter,
      }),
    ).rejects.toMatchObject({ status: 401 });

    expect(getUser).not.toHaveBeenCalled();
  });

  it('bloqueia com 401 quando recebe a chave anon no lugar de JWT de usuário', async () => {
    const rateLimiter = new InMemoryRateLimiter(5, 60_000);
    const getUser = vi.fn();

    await expect(
      authenticateAiRequestCore({
        authHeader: `Bearer ${FAKE_ANON_KEY}`,
        anonKey: FAKE_ANON_KEY,
        functionName: 'import-okrs',
        getUser,
        rateLimiter,
      }),
    ).rejects.toMatchObject({ status: 401 });

    expect(getUser).not.toHaveBeenCalled();
  });

  it('bloqueia com 401 quando getUser retorna erro ou userId nulo', async () => {
    const rateLimiter = new InMemoryRateLimiter(5, 60_000);

    await expect(
      authenticateAiRequestCore({
        authHeader: 'Bearer expired-token',
        anonKey: FAKE_ANON_KEY,
        functionName: 'import-tasks',
        getUser: async () => ({ userId: null, error: new Error('jwt expired') }),
        rateLimiter,
      }),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('permite acesso com JWT válido e retorna userId', async () => {
    const rateLimiter = new InMemoryRateLimiter(2, 60_000);
    const result = await authenticateAiRequestCore({
      authHeader: 'Bearer valid-jwt',
      anonKey: FAKE_ANON_KEY,
      functionName: 'suggest-rice-scores',
      getUser: async () => ({ userId: 'user-1' }),
      rateLimiter,
      now: 1_000,
    });

    expect(result).toEqual({ userId: 'user-1', remaining: 1 });
  });

  it('bloqueia com 429 e Retry-After ao estourar limite e libera após a janela', async () => {
    const rateLimiter = new InMemoryRateLimiter(2, 10_000);
    const base = {
      authHeader: 'Bearer valid-jwt',
      anonKey: FAKE_ANON_KEY,
      functionName: 'suggest-task-impact',
      getUser: async () => ({ userId: 'user-1' }),
      rateLimiter,
    };

    await authenticateAiRequestCore({ ...base, now: 1_000 });
    await authenticateAiRequestCore({ ...base, now: 2_000 });

    let caught: unknown;
    try {
      await authenticateAiRequestCore({ ...base, now: 3_000 });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AiGuardError);
    expect((caught as AiGuardError).status).toBe(429);
    expect((caught as AiGuardError).retryAfterSeconds).toBeGreaterThanOrEqual(1);

    const afterWindow = await authenticateAiRequestCore({ ...base, now: 11_001 });
    expect(afterWindow.userId).toBe('user-1');
  });

  it('mantém contadores isolados entre usuários e entre funções diferentes', async () => {
    const rateLimiter = new InMemoryRateLimiter(1, 60_000);

    await authenticateAiRequestCore({
      authHeader: 'Bearer jwt-u1',
      anonKey: FAKE_ANON_KEY,
      functionName: 'func-a',
      getUser: async () => ({ userId: 'user-1' }),
      rateLimiter,
      now: 1_000,
    });

    // Mesmo usuário em outra função deve passar
    await expect(
      authenticateAiRequestCore({
        authHeader: 'Bearer jwt-u1',
        anonKey: FAKE_ANON_KEY,
        functionName: 'func-b',
        getUser: async () => ({ userId: 'user-1' }),
        rateLimiter,
        now: 1_000,
      }),
    ).resolves.toMatchObject({ userId: 'user-1' });

    // Outro usuário na mesma função deve passar
    await expect(
      authenticateAiRequestCore({
        authHeader: 'Bearer jwt-u2',
        anonKey: FAKE_ANON_KEY,
        functionName: 'func-a',
        getUser: async () => ({ userId: 'user-2' }),
        rateLimiter,
        now: 1_000,
      }),
    ).resolves.toMatchObject({ userId: 'user-2' });
  });
});

describe('verifyProductMembershipCore', () => {
  it('ignora verificação quando productId está ausente ou vazio (compatibilidade legada)', async () => {
    const checkMember = vi.fn();

    await verifyProductMembershipCore({ userId: 'user-1', productId: undefined, checkMember });
    await verifyProductMembershipCore({ userId: 'user-1', productId: null, checkMember });
    await verifyProductMembershipCore({ userId: 'user-1', productId: '', checkMember });

    expect(checkMember).not.toHaveBeenCalled();
  });

  it('bloqueia com 400 quando productId não é UUID válido', async () => {
    const checkMember = vi.fn();

    await expect(
      verifyProductMembershipCore({ userId: 'user-1', productId: 'nao-e-uuid', checkMember }),
    ).rejects.toMatchObject({ status: 400 });

    expect(checkMember).not.toHaveBeenCalled();
  });

  it('bloqueia com 403 quando usuário não é membro ou RPC retorna erro', async () => {
    await expect(
      verifyProductMembershipCore({
        userId: 'user-1',
        productId: VALID_PRODUCT_ID,
        checkMember: async () => ({ isMember: false }),
      }),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      verifyProductMembershipCore({
        userId: 'user-1',
        productId: VALID_PRODUCT_ID,
        checkMember: async () => ({ isMember: true, error: new Error('db error') }),
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('permite acesso quando usuário é membro do produto', async () => {
    await expect(
      verifyProductMembershipCore({
        userId: 'user-1',
        productId: ` ${VALID_PRODUCT_ID} `,
        checkMember: async (_uid, pid) => ({ isMember: pid === VALID_PRODUCT_ID }),
      }),
    ).resolves.toBeUndefined();
  });
});

describe('toGuardErrorResponse', () => {
  it('gera resposta JSON limpa com CORS e Retry-After quando 429', async () => {
    const resp = toGuardErrorResponse(new AiGuardError(429, 'Limite atingido.', 12));

    expect(resp.status).toBe(429);
    expect(resp.headers.get('Access-Control-Allow-Origin')).toBe(AI_CORS_HEADERS['Access-Control-Allow-Origin']);
    expect(resp.headers.get('Retry-After')).toBe('12');
    expect(await resp.json()).toEqual({ error: 'Limite atingido.' });
  });
});
