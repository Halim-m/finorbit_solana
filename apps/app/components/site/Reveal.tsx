"use client";

import { useEffect, useRef, type ElementType, type ReactNode } from "react";

// Scroll-reveal wrapper. Mirrors the design's IntersectionObserver: elements rise
// into place when they enter the viewport (transform-only, so they're always
// visible even if JS/observer never fires), with a small per-row stagger and a
// post-load fallback that reveals anything still hidden.
export function Reveal({
  as: Tag = "div",
  className = "",
  index = 0,
  children,
  ...rest
}: {
  as?: ElementType;
  className?: string;
  index?: number;
  children?: ReactNode;
} & Record<string, unknown>) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    el.style.transitionDelay = (index % 3) * 0.07 + "s";

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    io.observe(el);

    const fallback = window.setTimeout(() => {
      if (!el.classList.contains("in")) el.classList.add("in");
    }, 1800);

    return () => {
      io.disconnect();
      window.clearTimeout(fallback);
    };
  }, [index]);

  const Component = Tag as ElementType;
  return (
    <Component ref={ref} className={`reveal ${className}`.trim()} {...rest}>
      {children}
    </Component>
  );
}
