import { SessionResponse, TokenPair, type ErrorResponse } from "@finscope/contracts";
import type { z } from "zod";

/** Where the refresh token lives between launches (SecureStore on a device, memory in tests). */
export interface TokenStore {
  load(): Promise<string | null>;
  save(refreshToken: string | null): Promise<void>;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(code);
    this.name = "ApiError";
  }

  /** Milliseconds the server asked us to wait (lockout), when it said so. */
  get retryAfterMs(): number | null {
    const d = this.details as { retryAfterMs?: number } | undefined;
    return typeof d?.retryAfterMs === "number" ? d.retryAfterMs : null;
  }
}

interface Options<S extends z.ZodType | undefined> {
  body?: unknown;
  schema?: S;
  /** Skip the bearer token (sign-in, refresh). */
  anonymous?: boolean;
}

export class ApiClient {
  private accessToken: string | null = null;
  private refreshing: Promise<boolean> | null = null;

  constructor(
    private readonly config: {
      baseUrl: string;
      store: TokenStore;
      fetch?: typeof fetch;
      /** Called when the session can no longer be renewed. */
      onSignedOut?: () => void;
      /**
       * Browsers: the server keeps the refresh token in an HttpOnly cookie that page scripts cannot read
       * (`X-Session-Transport: cookie`). `store` then only holds a token from before, which is handed over once.
       */
      cookieSession?: boolean;
    },
  ) {}

  get hasSession(): boolean {
    return this.accessToken !== null;
  }

  /** Takes over a fresh session: the access token stays in memory, the refresh token goes to the store (or is a cookie). */
  async adopt(tokens: { accessToken: string; refreshToken?: string | undefined }): Promise<void> {
    this.accessToken = tokens.accessToken;
    if (this.config.cookieSession) await this.config.store.save(null);
    else if (tokens.refreshToken) await this.config.store.save(tokens.refreshToken);
  }

  async clear(): Promise<void> {
    this.accessToken = null;
    await this.config.store.save(null);
  }

  /** On launch: trade the stored refresh token for an access token. False when there is none or it was refused. */
  restore(): Promise<boolean> {
    return this.refresh();
  }

  async request<S extends z.ZodType | undefined = undefined>(
    method: string,
    path: string,
    options: Options<S> = {},
  ): Promise<S extends z.ZodType ? z.infer<S> : void> {
    let response = await this.send(method, path, options);
    if (response.status === 401 && !options.anonymous && (await this.errorCode(response)) === "invalid_token") {
      // the access token expired: renew once (shared with any other call doing the same) and try again
      if (await this.refresh()) response = await this.send(method, path, options);
    }
    if (!response.ok) throw await this.toError(response);
    if (!options.schema) return undefined as never;
    return options.schema.parse(await response.json()) as never;
  }

  async signOut(): Promise<void> {
    const refreshToken = await this.config.store.load();
    await this.clear();
    if (refreshToken || this.config.cookieSession) {
      // best effort: the token is already forgotten locally (and the server clears the cookie)
      await this.send("POST", "/auth/logout", { body: refreshToken ? { refreshToken } : {}, anonymous: true }).catch(() => undefined);
    }
  }

  private refresh(): Promise<boolean> {
    // one renewal at a time: two calls that both find the token expired must not spend the refresh token twice
    this.refreshing ??= this.doRefresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async doRefresh(): Promise<boolean> {
    // in cookie mode a token still in the store is from before the cookie: it is sent once and the answer moves
    // the session into the cookie (adopt then empties the store)
    const refreshToken = await this.config.store.load();
    if (!refreshToken && !this.config.cookieSession) return false;
    let response: Response;
    try {
      response = await this.send("POST", "/auth/refresh", { body: refreshToken ? { refreshToken } : {}, anonymous: true });
    } catch {
      return false; // offline: keep the session, the next call tries again
    }
    if (response.ok) {
      const tokens = TokenPair.parse(await response.json());
      await this.adopt(tokens);
      return true;
    }
    if (response.status === 401) {
      await this.clear();
      this.config.onSignedOut?.();
    }
    return false;
  }

  private send(method: string, path: string, options: Options<undefined | z.ZodType>): Promise<Response> {
    const doFetch = this.config.fetch ?? fetch;
    // the refresh cookie is scoped to /auth on the API, so only those calls carry credentials
    const cookie = this.config.cookieSession && path.startsWith("/auth/");
    return doFetch(`${this.config.baseUrl}${path}`, {
      method,
      ...(cookie ? { credentials: "include" as const } : {}),
      headers: {
        "content-type": "application/json",
        ...(cookie ? { "x-session-transport": "cookie" } : {}),
        ...(this.accessToken && !options.anonymous ? { authorization: `Bearer ${this.accessToken}` } : {}),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
  }

  private async errorCode(response: Response): Promise<string | null> {
    try {
      return ((await response.clone().json()) as ErrorResponse).code;
    } catch {
      return null;
    }
  }

  private async toError(response: Response): Promise<ApiError> {
    try {
      const body = (await response.json()) as ErrorResponse;
      return new ApiError(response.status, body.code, body.details);
    } catch {
      return new ApiError(response.status, `http_${response.status}`);
    }
  }
}

export { SessionResponse };
