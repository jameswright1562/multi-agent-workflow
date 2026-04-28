import type { Doc } from "./_generated/dataModel";

type ProviderLike = Pick<Doc<"providers">, "slug" | "apiKey">;

export function isCodexProvider(provider: Pick<ProviderLike, "slug">) {
  return provider.slug.trim().toLowerCase() === "codex";
}

export function hasConfiguredProviderCredentials(provider: ProviderLike) {
  // All providers require a non-empty API key (Codex uses access tokens or refresh tokens)
  return provider.apiKey.trim().length > 0;
}
