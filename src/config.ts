export interface Config {
  /** Where the OAuth store and the first-seen file live. */
  dataDir: string;
  /** A JSON file with the list of sources. None: Twinsburg's. */
  sourcesFile?: string;
  /** How long a source's copy is used before it is read again. */
  refreshMs: number;
  /** Sent with every request. Some sites refuse a library's default, so it names this application. */
  userAgent: string;
}

const opt = (v: string | undefined) => v?.trim() || undefined;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const minutes = Number(opt(env.NEWS_REFRESH_MINUTES) ?? 30);
  if (!Number.isFinite(minutes) || minutes < 5) {
    throw new Error("NEWS_REFRESH_MINUTES must be a number, 5 or more.");
  }
  return {
    dataDir: opt(env.DATA_DIR) ?? "./data",
    sourcesFile: opt(env.NEWS_SOURCES_FILE),
    refreshMs: minutes * 60_000,
    userAgent:
      opt(env.NEWS_USER_AGENT) ??
      "news-mcp (https://github.com/murphy360/news-mcp)",
  };
}

export interface HttpConfig {
  port: number;
  publicUrl: string;
  ownerPassword: string;
  storePath: string;
  allowedRedirects: string[];
  staticClients: { clientId: string; redirectUris: string[] }[];
  apiKeys: { name: string; sha256: string }[];
}

/** "grok-bot:<sha256 hex>,other:<sha256 hex>" */
export function parseApiKeys(
  raw: string | undefined,
): { name: string; sha256: string }[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const [name, sha256] = entry.split(":").map((s) => s.trim());
      if (!name || !/^[0-9a-f]{64}$/i.test(sha256 ?? "")) {
        throw new Error(
          `MCP_API_KEYS entry "${name}" must look like name:<sha256 hex of the key>`,
        );
      }
      return { name, sha256: sha256.toLowerCase() };
    });
}

/** "grok=https://a/cb|https://b/cb,other=https://c/cb" */
export function parseStaticClients(
  raw: string | undefined,
): { clientId: string; redirectUris: string[] }[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const eq = entry.indexOf("=");
      if (eq < 1)
        throw new Error(
          `OAUTH_STATIC_CLIENTS entry "${entry}" must look like id=https://redirect`,
        );
      const redirectUris = entry
        .slice(eq + 1)
        .split("|")
        .map((u) => u.trim())
        .filter(Boolean);
      for (const u of redirectUris) new URL(u);
      return { clientId: entry.slice(0, eq).trim(), redirectUris };
    });
}

const CLAUDE_CALLBACKS = [
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
];

export function loadHttpConfig(
  env: NodeJS.ProcessEnv = process.env,
): HttpConfig {
  const publicUrl = env.PUBLIC_URL?.trim();
  if (!publicUrl)
    throw new Error(
      "PUBLIC_URL is required in http mode, e.g. https://example.com/mcp/news",
    );
  const ownerPassword = env.OWNER_PASSWORD ?? "";
  if (ownerPassword.length < 12)
    throw new Error(
      "OWNER_PASSWORD must be set and at least 12 characters in http mode.",
    );
  const extra = (env.OAUTH_ALLOWED_REDIRECTS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    port: Number(env.PORT ?? 8080),
    publicUrl,
    ownerPassword,
    storePath: env.OAUTH_STORE ?? `${env.DATA_DIR ?? "./data"}/oauth.json`,
    allowedRedirects: [...CLAUDE_CALLBACKS, ...extra],
    staticClients: parseStaticClients(env.OAUTH_STATIC_CLIENTS),
    apiKeys: parseApiKeys(env.MCP_API_KEYS),
  };
}
