/** The Finorbit logo traced from the brand artwork. LOGO_MARK is the yellow symbol (100x100 box, centred on 0,0). */
export const LOGO_MARK =
  'M-35.25 28.75A45.5 45.5 0 0 1-45.5 0V-37.5L-35.92-27.92A45.5 45.5 0 0 1 0-45.5H38L28.2-35.7A45.5 45.5 0 0 1 0 45.5H-26.5L-11.5 30.5A32.6 32.6 0 1 0-26.08 19.58ZM-36-8H-21V6H-36ZM0-23.45A23.45 23.45 0 1 1 0 23.45A23.45 23.45 0 1 1 0-23.45ZM0-11.05A11.05 11.05 0 1 0 0 11.05A11.05 11.05 0 1 0 0-11.05Z';

/** The logo mark alone, no tile: the theme's text colour on light themes, the brand yellow on dark ones (--logo). */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox='-47 -47 94 94' aria-hidden style={{ flex: 'none', display: 'block' }}>
      <path fill='var(--logo, currentColor)' d={LOGO_MARK} />
    </svg>
  );
}
