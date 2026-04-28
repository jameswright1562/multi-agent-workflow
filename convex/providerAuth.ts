"use node";

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { v } from "convex/values";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { isCodexProvider } from "./providerCredentials";

const CODEX_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const CODEX_REFRESH_URL = "https://auth.openai.com/oauth/token";
const CODEX_TOKEN_KEYS = {
  access: ["access_token", "accessToken"],
  refresh: ["refresh_token", "refreshToken"],
} as const;
const CODEX_CREDENTIAL_PATHS = [
  join(homedir(), ".codex", "auth.json"),
  join(homedir(), ".codex", "config.json"),
  process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, "Codex", "config.json")
    : null,
].filter((path): path is string => path !== null);

type TokenResolution = {
  token: string;
  source:
    | "api_key"
    | "provider_refresh_token"
    | "local_codex_refresh_token"
    | "local_codex_access_token";
  refreshed: boolean;
  canRefresh: boolean;
  lastRefreshAt: number | null;
};

type RefreshCodexTokenResult = {
  access_token?: string;
  refresh_token?: string;
};

type LocalCodexCredentials = {
  sourcePath: string;
  accessToken: string | null;
  refreshToken: string | null;
};

class CodexRefreshError extends Error {
  status: number;
  code: string | null;

  constructor({
    status,
    code,
    body,
  }: {
    status: number;
    code: string | null;
    body: string;
  }) {
    super(`Codex token refresh failed (${status}): ${body}`);
    this.name = "CodexRefreshError";
    this.status = status;
    this.code = code;
  }
}

function normalizeObjectKey(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

function findValueInJson(
  root: unknown,
  keyCandidates: readonly string[],
): unknown | null {
  const normalizedCandidates = new Set(
    keyCandidates.map((candidate) => normalizeObjectKey(candidate)),
  );
  const queue: unknown[] = [root];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) {
      continue;
    }

    if (Array.isArray(current)) {
      queue.push(...current);
      continue;
    }

    const record = asRecord(current);
    if (!record) {
      continue;
    }

    for (const [key, value] of Object.entries(record)) {
      if (normalizedCandidates.has(normalizeObjectKey(key))) {
        return value;
      }

      if (value && typeof value === "object") {
        queue.push(value);
      }
    }
  }

  return null;
}

function asTrimmedString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function readLocalCodexCredentials(): Promise<LocalCodexCredentials | null> {
  for (const path of CODEX_CREDENTIAL_PATHS) {
    let raw = "";
    try {
      raw = await readFile(path, "utf8");
    } catch {
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }

    const accessToken = asTrimmedString(
      findValueInJson(parsed, CODEX_TOKEN_KEYS.access),
    );
    const refreshToken = asTrimmedString(
      findValueInJson(parsed, CODEX_TOKEN_KEYS.refresh),
    );

    if (!accessToken && !refreshToken) {
      continue;
    }

    return {
      sourcePath: path,
      accessToken,
      refreshToken,
    };
  }

  return null;
}

function isRefreshTokenReusedError(error: unknown) {
  return (
    error instanceof CodexRefreshError && error.code === "refresh_token_reused"
  );
}

async function refreshCodexToken(
  refreshToken: string,
): Promise<RefreshCodexTokenResult> {
  const response = await fetch(CODEX_REFRESH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: CODEX_CLIENT_ID,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    let parsedCode: string | null = null;

    try {
      const parsed = JSON.parse(body) as {
        error?: { code?: string | null };
      };
      parsedCode = parsed.error?.code ?? null;
    } catch {
      parsedCode = null;
    }

    throw new CodexRefreshError({
      status: response.status,
      code: parsedCode,
      body,
    });
  }

  return (await response.json()) as RefreshCodexTokenResult;
}

async function persistProviderRefreshToken({
  ctx,
  providerId,
  refreshToken,
}: {
  ctx: ActionCtx;
  providerId: Id<"providers">;
  refreshToken: string;
}) {
  const trimmedRefreshToken = refreshToken.trim();
  if (!trimmedRefreshToken.startsWith("rt_")) {
    return;
  }

  try {
    const latestProvider = (await ctx.runQuery(internal.provider.getProvider, {
      providerId,
    })) as Doc<"providers">;

    if (latestProvider.apiKey.trim() === trimmedRefreshToken) {
      return;
    }

    await ctx.runMutation(api.provider.upsertProvider, {
      providerId,
      provider: {
        name: latestProvider.name,
        slug: latestProvider.slug,
        baseUrl: latestProvider.baseUrl,
        apiKey: trimmedRefreshToken,
      },
    });
  } catch {
    // If persistence fails we can still proceed with the newly issued access token.
  }
}

async function refreshWithToken({
  ctx,
  providerId,
  refreshToken,
  source,
}: {
  ctx: ActionCtx;
  providerId: Id<"providers">;
  refreshToken: string;
  source: "provider_refresh_token" | "local_codex_refresh_token";
}): Promise<TokenResolution> {
  const refreshedTokens = await refreshCodexToken(refreshToken);
  const accessToken = refreshedTokens.access_token?.trim() ?? "";

  if (!accessToken) {
    throw new Error(
      `Codex token refresh failed: no access_token returned. ` +
      `Try running "codex auth login" to refresh your credentials.`,
    );
  }

  const nextRefreshToken = refreshedTokens.refresh_token?.trim() || refreshToken;
  await persistProviderRefreshToken({
    ctx,
    providerId,
    refreshToken: nextRefreshToken,
  });

  return {
    token: accessToken,
    source,
    refreshed: true,
    canRefresh: nextRefreshToken.startsWith("rt_"),
    lastRefreshAt: Date.now(),
  };
}

async function resolveProviderToken(
  ctx: ActionCtx,
  provider: Doc<"providers">,
  forceRefresh: boolean,
): Promise<TokenResolution> {
  const trimmedApiKey = provider.apiKey.trim();

  if (!isCodexProvider(provider)) {
    if (!trimmedApiKey) {
      throw new Error(`${provider.name} is missing an API key.`);
    }

    return {
      token: trimmedApiKey,
      source: "api_key",
      refreshed: false,
      canRefresh: false,
      lastRefreshAt: null,
    };
  }

  if (trimmedApiKey.startsWith("rt_")) {
    try {
      return await refreshWithToken({
        ctx,
        providerId: provider._id,
        refreshToken: trimmedApiKey,
        source: "provider_refresh_token",
      });
    } catch (error) {
      if (!isRefreshTokenReusedError(error)) {
        throw error;
      }

      const fallbackRefreshTokens: string[] = [];

      const latestProvider = (await ctx.runQuery(internal.provider.getProvider, {
        providerId: provider._id,
      })) as Doc<"providers">;
      const latestProviderToken = latestProvider.apiKey.trim();

      if (
        latestProviderToken.startsWith("rt_") &&
        latestProviderToken !== trimmedApiKey
      ) {
        fallbackRefreshTokens.push(latestProviderToken);
      }

      const localCredentials = await readLocalCodexCredentials();
      if (
        localCredentials?.refreshToken &&
        localCredentials.refreshToken !== trimmedApiKey
      ) {
        fallbackRefreshTokens.push(localCredentials.refreshToken);
      }

      for (const fallbackToken of fallbackRefreshTokens) {
        try {
          return await refreshWithToken({
            ctx,
            providerId: provider._id,
            refreshToken: fallbackToken,
            source: "provider_refresh_token",
          });
        } catch (fallbackError) {
          if (!isRefreshTokenReusedError(fallbackError)) {
            throw fallbackError;
          }
        }
      }

      throw new Error(
        `Codex refresh token has already been rotated and no valid replacement token was found. ` +
        `Run "codex auth login" and retry, or paste the latest refresh token (rt_...) in provider settings.`,
      );
    }
  }

  if (trimmedApiKey) {
    return {
      token: trimmedApiKey,
      source: "api_key",
      refreshed: false,
      canRefresh: false,
      lastRefreshAt: null,
    };
  }

  const localCredentials = await readLocalCodexCredentials();
  if (localCredentials?.refreshToken) {
    return await refreshWithToken({
      ctx,
      providerId: provider._id,
      refreshToken: localCredentials.refreshToken,
      source: "local_codex_refresh_token",
    });
  }

  if (localCredentials?.accessToken && !forceRefresh) {
    return {
      token: localCredentials.accessToken,
      source: "local_codex_access_token",
      refreshed: false,
      canRefresh: false,
      lastRefreshAt: null,
    };
  }

  throw new Error(
    `${provider.name} (Codex) has no usable credentials. ` +
    `Expected a refresh/access token in provider settings, ~/.codex/auth.json, ~/.codex/config.json, ` +
    `or %LOCALAPPDATA%\\Codex\\config.json. Run "codex auth login" if needed.`,
  );
}

export const resolveProviderAccessToken = internalAction({
  args: {
    providerId: v.id("providers"),
    forceRefresh: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<TokenResolution> => {
    const provider = await ctx.runQuery(internal.provider.getProvider, {
      providerId: args.providerId,
    });

    return await resolveProviderToken(ctx, provider, args.forceRefresh ?? false);
  },
});
