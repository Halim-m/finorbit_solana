import type { ReactNode } from "react";

/** Everything but the landing page: the app's own look (.fs) wraps it, so the landing page (.lp) and the app never style each other. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <div className="fs">{children}</div>;
}
