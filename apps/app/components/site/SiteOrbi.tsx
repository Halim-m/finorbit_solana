// The "Orbi" mascot — geometry taken from the user's edited design (design/svg.svg):
// two triangular peaks on top of the head give the angular, logo-style silhouette. Coordinates are kept in that file's space;
// #181712 is swapped for var(--orbi-ink) so the mascot inverts in dark mode.

const INK = "var(--orbi-ink)";

const SHADOW = `<ellipse cx="396.81549" cy="401" rx="50" ry="8" fill="${INK}" opacity=".14"/>`;

const TRIANGLES =
  `<path transform="rotate(103.342 435.16 222.817)" d="m458.79227,193.37875l-47.26546,-4.3886l15.79196,67.65412l31.4735,-63.26552z" fill="${INK}"/>` +
  `<path transform="rotate(13.7684 328.708 258.301)" d="m352.34066,228.86262l-47.26546,-4.3886l15.79196,67.65412l31.4735,-63.26552z" fill="${INK}"/>`;

const FEET =
  `<ellipse cx="380.81549" cy="381" rx="15" ry="8" fill="${INK}"/>` +
  `<ellipse cx="414.81549" cy="381" rx="15" ry="8" fill="${INK}"/>`;

const HEAD = `<circle cx="396.81549" cy="291" r="84" fill="${INK}"/>`;

function eye(mood: "default" | "worried"): string {
  if (mood === "worried") {
    return (
      `<circle cx="396.81549" cy="283" r="40" fill="#f4c63a"/>` +
      `<circle cx="402.81549" cy="287" r="17" fill="${INK}"/>` +
      `<circle cx="392.81549" cy="277" r="6" fill="#fffdf6"/>` +
      // sweat drop
      `<path d="M452.81549 250 q6 9 0 18 q-6 -9 0 -18Z" fill="#7fb4f5" stroke="${INK}" stroke-width="2"/>`
    );
  }
  return (
    `<circle cx="396.81549" cy="283" r="40" fill="#f4c63a"/>` +
    `<circle cx="396.81549" cy="283" r="17" fill="${INK}"/>` +
    `<circle cx="384.81549" cy="272" r="7" fill="#fffdf6"/>`
  );
}

function mouth(mood: "default" | "worried"): string {
  // smile curves down, worried curves up (frown)
  const d = mood === "worried" ? "m372.81549,333q24,-14 48,0" : "m372.81549,327q24,18 48,0";
  return `<path d="${d}" fill="none" stroke="#f4c63a" stroke-width="8" stroke-linecap="round"/>`;
}

const FULL_VB = "300 195 192 226";
const TINY_VB = "303 199 186 186";

function buildMascot(size: number, full: boolean, mood: "default" | "worried"): string {
  if (full) {
    const h = Math.round((size * 226) / 192);
    return (
      `<svg width="${size}" height="${h}" viewBox="${FULL_VB}" style="overflow:visible">` +
      SHADOW + TRIANGLES + FEET + HEAD + eye(mood) + mouth(mood) +
      "</svg>"
    );
  }
  return (
    `<svg width="${size}" height="${size}" viewBox="${TINY_VB}" style="overflow:visible">` +
    TRIANGLES + HEAD + eye(mood) + mouth(mood) +
    "</svg>"
  );
}

export type OrbiVariant = "mock" | "worried";

export function Orbi({ variant }: { variant: OrbiVariant }) {
  const html =
    variant === "worried" ? buildMascot(96, true, "worried") : buildMascot(34, false, "default");
  return <span className="orbi-wrap" dangerouslySetInnerHTML={{ __html: html }} />;
}
