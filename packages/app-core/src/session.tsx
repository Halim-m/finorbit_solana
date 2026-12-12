import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NonceResponse, Profile, SessionResponse } from "@finscope/contracts";
import { ApiClient, type TokenStore } from "./client";

type Status = "loading" | "signedOut" | "signedIn";

interface SessionValue {
  status: Status;
  profile: Profile | null;
  client: ApiClient;
  signInGoogle(idToken: string): Promise<void>;
  signInApple(input: { idToken: string; nonce: string; name?: string }): Promise<void>;
  /** Prototype builds only; the server refuses it elsewhere. */
  signInDev(input: { email: string; secret: string }): Promise<void>;
  signInDemo(): Promise<void>;
  /** Asks for a six-digit code by email; sign-in itself is `verifyEmailCode`. */
  requestEmailCode(email: string, locale?: "tr" | "en", captchaToken?: string): Promise<void>;
  verifyEmailCode(email: string, code: string): Promise<void>;
  /** Sign in with a wallet: `sign` is the platform's way to sign the message the server wrote. */
  signInWallet(address: string, sign: (message: string) => Promise<string>, captchaToken?: string): Promise<void>;
  signOut(): Promise<void>;
  refreshProfile(): Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ apiUrl, store, cookieSession = false, children }: { apiUrl: string; store: TokenStore; cookieSession?: boolean; children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [profile, setProfile] = useState<Profile | null>(null);
  const queryClient = useMemo(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5_000 } } }), []);
  const signedOutRef = useRef<() => void>(() => {});
  const client = useMemo(
    () => new ApiClient({ baseUrl: apiUrl, store, cookieSession, onSignedOut: () => signedOutRef.current() }),
    [apiUrl, store, cookieSession],
  );
  signedOutRef.current = () => {
    setProfile(null);
    setStatus("signedOut");
    queryClient.clear();
  };

  const adopt = useCallback(
    async (session: SessionResponse) => {
      await client.adopt(session);
      setProfile(session.user);
      setStatus("signedIn");
    },
    [client],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (await client.restore()) {
        const me = await client.request("GET", "/me", { schema: Profile }).catch(() => null);
        if (!cancelled && me) {
          setProfile(me);
          setStatus("signedIn");
          return;
        }
      }
      if (!cancelled) setStatus("signedOut");
    })();
    return () => {
      cancelled = true;
    };
  }, [client]);

  const value = useMemo<SessionValue>(
    () => ({
      status,
      profile,
      client,
      signInGoogle: async (idToken) =>
        adopt(await client.request("POST", "/auth/google", { body: { idToken }, schema: SessionResponse, anonymous: true })),
      signInApple: async (input) =>
        adopt(await client.request("POST", "/auth/apple", { body: input, schema: SessionResponse, anonymous: true })),
      signInDev: async (input) =>
        adopt(await client.request("POST", "/auth/dev", { body: input, schema: SessionResponse, anonymous: true })),
      signInDemo: async () =>
        adopt(await client.request("POST", "/auth/demo", { schema: SessionResponse, anonymous: true })),
      requestEmailCode: async (email, locale, captchaToken) => {
        await client.request("POST", "/auth/email/request", { body: { email, ...(locale ? { locale } : {}), ...(captchaToken ? { captchaToken } : {}) }, anonymous: true });
      },
      verifyEmailCode: async (email, code) =>
        adopt(await client.request("POST", "/auth/email/verify", { body: { email, code }, schema: SessionResponse, anonymous: true })),
      signInWallet: async (address, sign, captchaToken) => {
        const challenge = await client.request("POST", "/auth/siwe/nonce", { body: { address, ...(captchaToken ? { captchaToken } : {}) }, schema: NonceResponse, anonymous: true });
        const signature = await sign(challenge.message);
        await adopt(await client.request("POST", "/auth/siwe", { body: { nonce: challenge.nonce, signature }, schema: SessionResponse, anonymous: true }));
      },
      signOut: async () => {
        await client.signOut();
        signedOutRef.current();
      },
      refreshProfile: async () => {
        setProfile(await client.request("GET", "/me", { schema: Profile }));
      },
    }),
    [status, profile, client, adopt],
  );

  return (
    <Ctx.Provider value={value}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </Ctx.Provider>
  );
}

export function useSession(): SessionValue {
  const value = useContext(Ctx);
  if (!value) throw new Error("useSession must be used within SessionProvider");
  return value;
}
