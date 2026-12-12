import { Logo } from "./Logo";

/** Loading: the logo mark turns, like its arrow says. */
export function Busy({ label, size = 56 }: { label?: string; size?: number }) {
  return (
    <div className="center" role="status" aria-live="polite" style={{ minHeight: "40vh" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
        <div className="logo-spin"><Logo size={size} /></div>
        {label && <span className="lbl">{label}</span>}
      </div>
    </div>
  );
}
