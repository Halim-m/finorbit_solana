"use client";

import { useSite as useApp } from "@/components/site/site-context";
import { DICT } from "@/lib/site-i18n";

// Renders a translated string. Mirrors the design's applyLang(): if the value
// contains markup (e.g. the hero title's <br>/<span class="hl">), it is rendered
// as HTML; otherwise as plain text.
export function T({ k, as: Tag = "span" }: { k: string; as?: keyof React.JSX.IntrinsicElements }) {
  const { lang } = useApp();
  const value = DICT[k]?.[lang] ?? "";

  if (/<[a-z]/i.test(value)) {
    return <Tag dangerouslySetInnerHTML={{ __html: value }} />;
  }
  return <Tag>{value}</Tag>;
}
