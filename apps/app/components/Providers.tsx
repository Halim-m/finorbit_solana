"use client";

import { SessionProvider } from "@finscope/app-core";
import type { ReactNode } from "react";
import { AppProvider } from "../lib/app-context";
import { API_URL } from "../lib/config";
import { OfflineBar } from "./OfflineBar";
import { browserTokenStore } from "../lib/storage";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AppProvider>
      <SessionProvider apiUrl={API_URL} store={browserTokenStore} cookieSession>
        <OfflineBar />
        {children}
      </SessionProvider>
    </AppProvider>
  );
}
