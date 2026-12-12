"use client";

import { useEffect, useState } from "react";
import { useApp } from "../lib/app-context";

/** A red strip while the browser has no connection; screens keep their state and carry on when it returns. */
export function OfflineBar() {
  const { t } = useApp();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => { window.removeEventListener("online", sync); window.removeEventListener("offline", sync); };
  }, []);
  return offline ? <div className="offline" role="alert">{t("offlineBar")}</div> : null;
}
