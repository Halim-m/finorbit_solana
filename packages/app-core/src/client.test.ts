import { describe, expect, it } from "vitest";
import { ApiClient, ApiError, type TokenStore } from "./client";
import { Profile } from "@finscope/contracts";

const memoryStore = (initial: string | null = null): TokenStore & { value: string | null } => ({
  value: initial,
  async load() {
    return this.value;
  },
  async save(v) {
    this.value = v;
  },
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const profile = { id: 1, name: null, nickname: null, email: null, providers: ["dev"], locale: "tr", onboarded: false };
const pair = (n: number) => ({ accessToken: `access-${n}`, refreshToken: `refresh-${n}`, tokenType: "bearer", expiresIn: 900 });

function server(handler: (req: { method: string; path: string; auth: string | null; body: any }) => Response | Promise<Response>) {
  const calls: { method: string; path: string; auth: string | null; body: any }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const req = {
      method: init.method ?? "GET",
      path: url.replace("https://api.test", ""),
      auth: ((init.headers as Record<string, string>)["authorization"] ?? null) as string | null,
      body: init.body ? JSON.parse(init.body as string) : undefined,
    };
    calls.push(req);
    return handler(req);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

describe("ApiClient", () => {
  it("sends the access token and parses the answer against the contract", async () => {
    const store = memoryStore();
    const { fetchImpl, calls } = server(() => json(200, profile));
    const client = new ApiClient({ baseUrl: "https://api.test", store, fetch: fetchImpl });
    await client.adopt(pair(1));
    expect(store.value).toBe("refresh-1");
    expect(await client.request("GET", "/me", { schema: Profile })).toEqual(profile);
    expect(calls[0]!.auth).toBe("Bearer access-1");
  });

  it("renews an expired access token and repeats the call", async () => {
    const store = memoryStore("refresh-1");
    const { fetchImpl, calls } = server((req) => {
      if (req.path === "/auth/refresh") return json(200, pair(2));
      return req.auth === "Bearer access-2" ? json(200, profile) : json(401, { code: "invalid_token" });
    });
    const client = new ApiClient({ baseUrl: "https://api.test", store, fetch: fetchImpl });
    await client.adopt({ accessToken: "access-1", refreshToken: "refresh-1" });
    await client.request("GET", "/me", { schema: Profile });
    expect(calls.map((c) => c.path)).toEqual(["/me", "/auth/refresh", "/me"]);
    expect(store.value).toBe("refresh-2");
  });

  it("spends the refresh token once when several calls find the access token expired", async () => {
    const store = memoryStore("refresh-1");
    let refreshes = 0;
    const { fetchImpl } = server(async (req) => {
      if (req.path === "/auth/refresh") {
        refreshes++;
        await new Promise((r) => setTimeout(r, 20));
        return json(200, pair(2));
      }
      return req.auth === "Bearer access-2" ? json(200, profile) : json(401, { code: "invalid_token" });
    });
    const client = new ApiClient({ baseUrl: "https://api.test", store, fetch: fetchImpl });
    await client.adopt({ accessToken: "access-1", refreshToken: "refresh-1" });
    const results = await Promise.all([1, 2, 3, 4].map(() => client.request("GET", "/me", { schema: Profile })));
    expect(results).toHaveLength(4);
    expect(refreshes).toBe(1);
  });

  it("signs out when the refresh token is refused, but not when the network is down", async () => {
    const refused = memoryStore("refresh-1");
    let signedOut = 0;
    const a = server(() => json(401, { code: "invalid_refresh_token" }));
    const client = new ApiClient({ baseUrl: "https://api.test", store: refused, fetch: a.fetchImpl, onSignedOut: () => signedOut++ });
    expect(await client.restore()).toBe(false);
    expect(signedOut).toBe(1);
    expect(refused.value).toBeNull();

    const offline = memoryStore("refresh-1");
    const b = new ApiClient({
      baseUrl: "https://api.test",
      store: offline,
      fetch: (async () => {
        throw new TypeError("network request failed");
      }) as unknown as typeof fetch,
      onSignedOut: () => signedOut++,
    });
    expect(await b.restore()).toBe(false);
    expect(signedOut).toBe(1);
    expect(offline.value).toBe("refresh-1");
  });

  it("turns error responses into ApiError with the code and the server's retry hint", async () => {
    const { fetchImpl } = server(() => json(409, { code: "locked_out", details: { retryAfterMs: 27_500 } }));
    const client = new ApiClient({ baseUrl: "https://api.test", store: memoryStore(), fetch: fetchImpl });
    await client.adopt(pair(1));
    const error = await client.request("POST", "/campaigns/1/answers", { body: {} }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: "locked_out", retryAfterMs: 27_500 });
  });

  it("refuses an answer that does not match the contract", async () => {
    const { fetchImpl } = server(() => json(200, { id: "not a number" }));
    const client = new ApiClient({ baseUrl: "https://api.test", store: memoryStore(), fetch: fetchImpl });
    await expect(client.request("GET", "/me", { schema: Profile })).rejects.toThrow();
  });

  it("signs out locally even when the server cannot be reached", async () => {
    const store = memoryStore("refresh-1");
    const client = new ApiClient({
      baseUrl: "https://api.test",
      store,
      fetch: (async () => {
        throw new TypeError("offline");
      }) as unknown as typeof fetch,
    });
    await client.adopt(pair(1));
    await client.signOut();
    expect(store.value).toBeNull();
    expect(client.hasSession).toBe(false);
  });
});

describe("ApiClient with a cookie session (web)", () => {
  function recorder(handler: (path: string, body: any) => Response) {
    const seen: { path: string; credentials?: RequestCredentials; transport?: string; body: any }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const path = url.replace("https://api.test", "");
      const headers = init.headers as Record<string, string>;
      const body = init.body ? JSON.parse(init.body as string) : undefined;
      seen.push({ path, credentials: init.credentials, transport: headers["x-session-transport"], body });
      return handler(path, body);
    }) as unknown as typeof fetch;
    return { fetchImpl, seen };
  }
  const cookiePair = { accessToken: "access-c", tokenType: "bearer", expiresIn: 900 }; // no refreshToken in the body

  it("asks for the cookie only on /auth calls, never keeps a token in the store, and restores from the cookie", async () => {
    const store = memoryStore();
    const { fetchImpl, seen } = recorder((path) => (path === "/auth/refresh" ? json(200, cookiePair) : json(200, profile)));
    const client = new ApiClient({ baseUrl: "https://api.test", store, fetch: fetchImpl, cookieSession: true });
    expect(await client.restore()).toBe(true);
    await client.request("GET", "/me", { schema: Profile });
    expect(seen[0]).toMatchObject({ path: "/auth/refresh", credentials: "include", transport: "cookie", body: {} });
    expect(seen[1]).toMatchObject({ path: "/me", credentials: undefined, transport: undefined });
    expect(store.value).toBeNull();
  });

  it("hands a token left in localStorage by an older version to the API once, then forgets it", async () => {
    const store = memoryStore("refresh-old");
    const { fetchImpl, seen } = recorder(() => json(200, cookiePair));
    const client = new ApiClient({ baseUrl: "https://api.test", store, fetch: fetchImpl, cookieSession: true });
    expect(await client.restore()).toBe(true);
    expect(seen[0]!.body).toEqual({ refreshToken: "refresh-old" });
    expect(store.value).toBeNull();
  });

  it("signs out through the cookie even with nothing in the store", async () => {
    const { fetchImpl, seen } = recorder(() => new Response(null, { status: 204 }));
    const client = new ApiClient({ baseUrl: "https://api.test", store: memoryStore(), fetch: fetchImpl, cookieSession: true });
    await client.signOut();
    expect(seen).toEqual([{ path: "/auth/logout", credentials: "include", transport: "cookie", body: {} }]);
  });
});
