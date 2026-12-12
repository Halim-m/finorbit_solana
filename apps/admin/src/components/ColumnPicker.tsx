import { useState } from 'react';
import { isBase58, makeField, parseField } from '../lib/format';
import { useCatalog } from '../lib/hooks';
import { paramOptions } from '../lib/rule';

export const MAX_COLUMNS = 20;

/** The table's columns: catalog keys, family ones with their param ("category[meme].bought_usd"). */
export function ColumnPicker({ columns, onChange }: { columns: string[]; onChange: (c: string[]) => void }) {
  const { catalog, byKey, grouped, metricLabel, familyLabel } = useCatalog();
  const [metric, setMetric] = useState('');
  const [param, setParam] = useState('');
  if (!catalog) return null;
  const m = byKey[metric];
  const params = m?.family ? paramOptions(m.family, catalog) : null;
  const chosen = m?.family ? param || params?.[0]?.value || '' : '';
  const ok = !!m && (!m.family || (m.family === 'token' ? isBase58(chosen) : !!chosen));
  const add = () => {
    if (!m || !ok) return;
    const f = makeField(m.key, m.family ? chosen : null);
    if (!columns.includes(f)) onChange([...columns, f]);
    setMetric('');
    setParam('');
  };
  const label = (c: string) => {
    const p = parseField(c);
    return metricLabel(p.metric, p.param);
  };
  const move = (i: number, d: number) => {
    const next = [...columns];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x!);
    onChange(next);
  };
  return (
    <div className="colpicker">
      <div className="chips">
        {columns.map((c, i) => (
          <span key={c} className="chip on" title={c}>
            {i > 0 && <button type="button" aria-label={`Move ${label(c)} left`} onClick={() => move(i, -1)}>‹</button>}
            {label(c)}
            <button type="button" aria-label={`Remove column ${label(c)}`} onClick={() => onChange(columns.filter((x) => x !== c))}>×</button>
          </span>
        ))}
      </div>
      <div className="row">
        <select value={metric} aria-label="Add a column" onChange={(e) => { setMetric(e.target.value); setParam(''); }} disabled={columns.length >= MAX_COLUMNS}>
          <option value="">{columns.length >= MAX_COLUMNS ? `${MAX_COLUMNS} columns at most` : '+ Add a column…'}</option>
          {grouped.map(([g, ms]) => (
            <optgroup key={g} label={g}>{ms.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</optgroup>
          ))}
        </select>
        {m?.family && (params && params.length ? (
          <select value={chosen} aria-label={familyLabel(m.family)} onChange={(e) => setParam(e.target.value)}>
            {params.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        ) : (
          <input value={param} spellCheck={false} aria-label={familyLabel(m.family)} placeholder={m.family === 'token' ? 'Token mint address' : familyLabel(m.family)}
            onChange={(e) => setParam(e.target.value.trim())} onKeyDown={(e) => e.key === 'Enter' && add()} />
        ))}
        {m && <button type="button" className="small" disabled={!ok} onClick={add}>Add</button>}
      </div>
    </div>
  );
}
