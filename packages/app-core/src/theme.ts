// Finorbit Noir — color tokens, ported from noir.css (:root + .noir.dark).
export type Palette = {
  paper: string; paper2: string; card: string;
  ink: string; ink2: string; inkSoft: string;
  yellow: string; yellowD: string; yellowSoft: string;
  red: string; redInk: string; redSoft: string;
  green: string; greenSoft: string;
  muted: string; line: string;
  onYellow: string; inkFill: string; inkFill2: string; onFill: string;
  orbiInk: string; orbiRim: string;
};

export const LIGHT: Palette = {
  paper: "#f5f4f0", paper2: "#e9e7e0", card: "#ffffff",
  ink: "#181712", ink2: "#26241b", inkSoft: "#3a3729",
  yellow: "#f4c63a", yellowD: "#e3b021", yellowSoft: "#fbe8a4",
  red: "#ff5436", redInk: "#7a1c0c", redSoft: "#ffd9cf",
  green: "#1f9d57", greenSoft: "#c7eed5",
  muted: "#7c7a70", line: "rgba(24,23,18,0.14)",
  onYellow: "#181712", inkFill: "#181712", inkFill2: "#26241b", onFill: "#f3efe2",
  orbiInk: "#181712", orbiRim: "transparent",
};

export const DARK: Palette = {
  paper: "#141310", paper2: "#2b2820", card: "#211e16",
  ink: "#f3efe2", ink2: "#e7e2d2", inkSoft: "#c9c3b2",
  yellow: "#f4c63a", yellowD: "#e3b021", yellowSoft: "rgba(244,198,58,0.15)",
  red: "#ff5a3c", redInk: "#ffb3a0", redSoft: "#3a1611",
  green: "#2bb869", greenSoft: "rgba(43,184,105,0.18)",
  muted: "#938d7e", line: "rgba(243,239,226,0.16)",
  onYellow: "#181712", inkFill: "#0c0b07", inkFill2: "#19170f", onFill: "#f3efe2",
  orbiInk: "#211e16", orbiRim: "#f3efe2",
};

// border weight + corner radii
export const B = 2.6;
export const RADIUS = 18;
