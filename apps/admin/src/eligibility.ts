export interface ParsedEligibility {
  entries: { address: string; tierPosition: number }[];
  problems: string[];
}

// a Solana wallet, base58 (case-sensitive: kept exactly as pasted)
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** One CSV record, honouring quotes ("a,b" stays one field, "" is a quote). */
function csvFields(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else current += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      fields.push(current);
      current = '';
    } else current += ch;
  }
  fields.push(current);
  return fields;
}

/**
 * The CSV the analytics panel exports for a frozen campaign ("kademe", ..., "cüzdanlar", ...): one row per person,
 * their wallets in one cell. Tiers are matched by name against the tiers of the campaign being edited.
 */
function parseAnalyticsExport(text: string, tiers: { name: string }[]): ParsedEligibility {
  const entries: ParsedEligibility['entries'] = [];
  const problems: string[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const header = csvFields(lines[0]!).map((h) => h.trim().toLowerCase());
  const tierCol = header.indexOf('kademe');
  const walletCol = header.indexOf('cüzdanlar');
  const byName = new Map(tiers.map((t, i) => [t.name.trim().toLowerCase(), i]));
  const unknown = new Set<string>();
  lines.slice(1).forEach((line, index) => {
    const fields = csvFields(line);
    const tierName = (fields[tierCol] ?? '').trim();
    const position = byName.get(tierName.toLowerCase());
    if (position === undefined) {
      unknown.add(tierName);
      return;
    }
    const wallets = (fields[walletCol] ?? '').split(/\s+/).filter(Boolean);
    if (wallets.length === 0) problems.push(`satır ${index + 2}: cüzdan yok`);
    for (const wallet of wallets) {
      if (ADDRESS.test(wallet)) entries.push({ address: wallet, tierPosition: position });
      else problems.push(`satır ${index + 2}: geçersiz adres`);
    }
  });
  for (const name of unknown) problems.push(`"${name}" adlı kademe bu kampanyada yok (kademe adları eski panelle aynı olmalı)`);
  return { entries, problems };
}

/**
 * Either the analytics panel's CSV export, or plain lines of "address" / "address,tier" (a bare address means the
 * first tier; commas, semicolons, tabs and spaces all separate; a header and blank lines are ignored).
 * Problems name the line.
 */
export function parseEligibility(text: string, tiers: { name: string }[]): ParsedEligibility {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? '';
  if (/(^|,)\s*kademe\s*(,|$)/i.test(first) && /cüzdanlar/i.test(first)) return parseAnalyticsExport(text, tiers);

  const entries: ParsedEligibility['entries'] = [];
  const problems: string[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    const [address, tier] = line.split(/[\s,;]+/);
    if (!ADDRESS.test(address ?? '')) {
      if (index === 0 && /address|adres|wallet|cüzdan/i.test(line)) return; // header
      problems.push(`satır ${index + 1}: geçersiz adres`);
      return;
    }
    const position = tier === undefined ? 0 : Number(tier);
    if (!Number.isInteger(position) || position < 0 || position >= tiers.length) {
      problems.push(`satır ${index + 1}: kademe 0-${Math.max(0, tiers.length - 1)} arasında olmalı`);
      return;
    }
    entries.push({ address: address!, tierPosition: position });
  });
  return { entries, problems };
}
