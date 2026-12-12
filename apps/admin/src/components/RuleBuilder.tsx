import type { AnalyticsCatalog, RuleCondition, RuleGroup, RuleWindow } from '@finscope/contracts';
import { useEffect, useRef, useState } from 'react';
import { formatRule, parseRuleText, ruleFromEnglish } from '../api';
import { describeError } from '../List';
import { isBase58 } from '../lib/format';
import { useCatalog } from '../lib/hooks';
import {
  cleanRule, countConditions, defaultCondition, emptyRule, enumOptions, hasStart, isGroup, isoDay, MULTI, OP_LABEL, opsFor, paramOptions,
  ruleComplete, switchMetric, switchOp, windowLabel, type Metric, type RuleNode,
} from '../lib/rule';

const EXAMPLES = [
  'people who bought meme coins for over $500 in the last 30 days and still hold some',
  'whales active in the last two weeks',
  'traders who used Raydium more than 20 times since September and are in profit',
];

type Mode = 'english' | 'visual' | 'text';

/**
 * A segment rule, three ways: plain English (DeepSeek turns it into a rule, checked against the catalog), a visual
 * editor of and/or/not groups and conditions with time windows, and the text form. `value` is the tree the API takes.
 */
export function RuleBuilder({ value, onChange, readOnly = false, startIn = 'visual' }: {
  value: RuleGroup; onChange: (g: RuleGroup) => void; readOnly?: boolean; startIn?: Mode;
}) {
  const { catalog, byKey, query } = useCatalog();
  const [mode, setMode] = useState<Mode>(readOnly ? 'visual' : startIn);
  const [text, setText] = useState('');
  const [textError, setTextError] = useState('');
  const [ask, setAsk] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState('');
  const [notes, setNotes] = useState<{ from: string; notes: string[] } | null>(null);
  const lastSent = useRef('');

  // the text form follows the tree (once every condition has a value)
  useEffect(() => {
    const key = JSON.stringify(value);
    if (key === lastSent.current) return;
    if (!value.rules.length) {
      lastSent.current = key;
      setText('');
      setTextError('');
      return;
    }
    if (!ruleComplete(value)) return;
    let live = true;
    const t = setTimeout(() => {
      formatRule(cleanRule(value))
        .then((r) => {
          if (!live) return;
          lastSent.current = key;
          setText(r.text);
          setTextError('');
        })
        .catch((e) => live && setTextError(describeError(e)));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [value]);

  const applyText = async () => {
    if (!text.trim()) {
      onChange(emptyRule());
      return;
    }
    try {
      const r = await parseRuleText(text);
      lastSent.current = JSON.stringify(r.rule);
      setText(r.text);
      setTextError('');
      onChange(r.rule);
    } catch (e) {
      setTextError(describeError(e));
    }
  };

  // the model's answer is an ordinary rule: it lands in the visual editor to be checked and changed by hand
  const applyAsk = async () => {
    const v = ask.trim();
    if (v.length < 3 || asking) return;
    setAsking(true);
    setAskError('');
    try {
      const r = await ruleFromEnglish(v);
      lastSent.current = JSON.stringify(r.rule);
      setText(r.text);
      setNotes({ from: v, notes: r.notes });
      onChange(r.rule);
      setMode('visual');
    } catch (e) {
      setAskError(describeError(e));
    } finally {
      setAsking(false);
    }
  };

  if (query.error) return <p className="error">Could not load the metric catalog: {describeError(query.error)}</p>;
  if (!catalog) return <p className="muted">Loading the metric catalog…</p>;

  const n = countConditions(value);
  return (
    <div className="rule">
      <div className="rule-head">
        <div className="seg" role="tablist" aria-label="Rule editor mode">
          {!readOnly && <button type="button" role="tab" aria-selected={mode === 'english'} className={mode === 'english' ? 'on' : ''} onClick={() => setMode('english')}>Plain English</button>}
          <button type="button" role="tab" aria-selected={mode === 'visual'} className={mode === 'visual' ? 'on' : ''} onClick={() => setMode('visual')}>Builder</button>
          <button type="button" role="tab" aria-selected={mode === 'text'} className={mode === 'text' ? 'on' : ''} onClick={() => setMode('text')}>Text</button>
        </div>
        <span className="muted small">{n === 0 ? 'No conditions: everyone matches.' : `${n} condition${n === 1 ? '' : 's'}`}</span>
        {!readOnly && n > 0 && <button type="button" className="ghost small" onClick={() => { onChange(emptyRule()); setNotes(null); }}>Clear</button>}
      </div>

      {mode === 'english' && !readOnly && (
        <div className="rule-text">
          <textarea value={ask} rows={3} maxLength={1000} disabled={asking} aria-label="Describe the people in plain English"
            placeholder={`e.g. ${EXAMPLES[0]}`} onChange={(e) => setAsk(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void applyAsk(); }} />
          <div className="row">
            <button type="button" onClick={() => void applyAsk()} disabled={asking || ask.trim().length < 3}>{asking ? 'Thinking… (up to 45 s)' : 'Turn into a rule'}</button>
            <span className="muted small">DeepSeek writes the rule; it is checked against the catalog and opens in the builder for you to review.</span>
          </div>
          <div className="row examples">
            <span className="muted small">Try:</span>
            {EXAMPLES.map((x) => <button key={x} type="button" className="chip" onClick={() => setAsk(x)}>{x}</button>)}
          </div>
          {askError && <p className="error">{askError}</p>}
        </div>
      )}

      {mode === 'visual' && (
        <>
          <PeriodBar rule={value} onChange={onChange} readOnly={readOnly} />
          <GroupEditor group={value} onChange={onChange} catalog={catalog} byKey={byKey} depth={0} readOnly={readOnly} period={value.window ?? undefined} />
        </>
      )}

      {mode === 'text' && (
        <div className="rule-text">
          <textarea value={text} spellCheck={false} readOnly={readOnly} rows={4} aria-label="Rule as text"
            placeholder="e.g. portfolio_usd >= 1k AND category[meme].bought_usd > 500 WITHIN 30d"
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void applyText(); }} />
          {!readOnly && <div className="row"><button type="button" onClick={() => void applyText()}>Apply</button><span className="muted small">⌘/Ctrl + Enter</span></div>}
          <SyntaxHelp catalog={catalog} />
        </div>
      )}

      {mode !== 'text' && text && <code className="rule-preview" title="This rule as text">{text}</code>}
      {notes && mode !== 'english' && (
        <div className="nl-note">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>From plain English: “{notes.from}”</strong>
            <button type="button" className="icon" aria-label="Dismiss" onClick={() => setNotes(null)}>×</button>
          </div>
          {notes.notes.length > 0 ? (
            <>
              <span className="small">Left out or assumed, check these:</span>
              <ul>{notes.notes.map((x) => <li key={x}>{x}</li>)}</ul>
            </>
          ) : <span className="small muted">Everything was mapped onto the catalog. Review the conditions above.</span>}
        </div>
      )}
      {textError && <p className="error">{textError}</p>}
    </div>
  );
}

function SyntaxHelp({ catalog }: { catalog: AnalyticsCatalog }) {
  return (
    <details className="help">
      <summary>Syntax</summary>
      <ul>
        <li><code>AND</code>, <code>OR</code>, <code>NOT</code>, parentheses; <code>= != &gt; &gt;= &lt; &lt;=</code>; numbers take <code>k</code> and <code>m</code> (<code>10k</code>, <code>1.5m</code>)</li>
        <li><code>size_band IN (whale, dolphin)</code>, <code>top_category = meme</code></li>
        <li>families: <code>category[meme].bought_usd &gt; 100</code>, <code>token[&lt;mint&gt;].held_usd &gt;= 50</code>, <code>txtype[swap].tx_count &gt;= 10</code>, <code>protocol[raydium].volume_usd &gt; 1k</code></li>
        <li>time: <code>… WITHIN 30d</code>, <code>… BETWEEN 2026-09-01 AND 2026-10-31</code>, <code>… SINCE 2026-09-01</code>, <code>… UNTIL 2026-11-30</code></li>
        <li>a period for a whole group: <code>WITHIN 30d (category[meme].buy_count &gt;= 3 AND txtype[swap].volume_usd &gt; 1k)</code></li>
        <li>first time: <code>FIRST category[ai].buy_count &gt;= 1 WITHIN 30d</code> · holdings on a past day: <code>category[meme].held_usd &gt;= 500 ASOF 2026-11-30</code></li>
      </ul>
      <p className="small muted">Metric keys: {catalog.metrics.slice(0, 12).map((m) => m.key).join(', ')}… (the builder lists them all). Categories: {catalog.categories.map((c) => c.key).join(', ')}.</p>
    </details>
  );
}

/** One period for the whole rule: every windowed condition (and holdings, at its last day) reads in it. */
function PeriodBar({ rule, onChange, readOnly }: { rule: RuleGroup; onChange: (g: RuleGroup) => void; readOnly: boolean }) {
  const set = (window: RuleWindow | undefined) => {
    const { window: _w, ...rest } = rule;
    onChange(window ? { ...rest, window } : rest);
  };
  return (
    <div className="period-bar">
      <strong>Period</strong>
      <WindowPicker value={rule.window ?? undefined} readOnly={readOnly} onChange={set} />
      <span className="muted small">
        {rule.window
          ? 'Buys, sells, volume and counts read within this period; holdings at its last day. Scores and other all-time numbers do not change.'
          : 'All time. Pick a period to read every condition within it.'}
      </span>
    </div>
  );
}

function GroupEditor({ group, onChange, catalog, byKey, depth, readOnly, onRemove, period }: {
  group: RuleGroup; onChange: (g: RuleGroup) => void; catalog: AnalyticsCatalog; byKey: Record<string, Metric>; depth: number;
  readOnly: boolean; onRemove?: () => void; period?: RuleWindow;
}) {
  const inner = depth === 0 ? period : (group.window ?? period);
  const set = (rules: RuleNode[]) => onChange({ ...group, rules });
  const first = byKey[period ? 'total_volume_usd' : 'portfolio_usd'] ?? catalog.metrics[0];
  const joiner = group.op === 'and' ? 'AND' : 'OR';
  return (
    <div className={`group depth-${depth % 3}${group.negate ? ' negated' : ''}`}>
      <div className="group-bar">
        {!readOnly ? (
          <>
            <div className="seg small" role="group" aria-label="Match">
              <button type="button" className={group.op === 'and' ? 'on' : ''} onClick={() => onChange({ ...group, op: 'and' })} title="Every condition must hold">ALL of</button>
              <button type="button" className={group.op === 'or' ? 'on' : ''} onClick={() => onChange({ ...group, op: 'or' })} title="At least one condition must hold">ANY of</button>
            </div>
            <label className="check"><input type="checkbox" checked={!!group.negate} onChange={(e) => onChange({ ...group, negate: e.target.checked })} /> NOT</label>
            {depth > 0 && (
              <span className="when-inline" title="This group's own period">
                <WindowPicker value={group.window ?? undefined} readOnly={readOnly} allLabel={period ? `rule period (${windowLabel(period)})` : 'all time'}
                  onChange={(w) => { const { window: _w, ...rest } = group; onChange(w ? { ...rest, window: w } : rest); }} />
              </span>
            )}
          </>
        ) : (
          <span className="small"><b>{group.negate ? 'NOT ' : ''}{group.op === 'and' ? 'ALL of' : 'ANY of'}</b>{depth > 0 && group.window ? ` · ${windowLabel(group.window)}` : ''}</span>
        )}
        <span className="grow" />
        {onRemove && !readOnly && <button type="button" className="icon" aria-label="Remove group" title="Remove group" onClick={onRemove}>×</button>}
      </div>
      {group.rules.length === 0 && <div className="muted small pad">No conditions: everyone matches.</div>}
      {group.rules.map((r, i) => {
        const update = (node: RuleNode) => set(group.rules.map((x, j) => (j === i ? node : x)));
        const remove = () => set(group.rules.filter((_, j) => j !== i));
        return (
          <div className="rule-item" key={i}>
            {i > 0 && <span className="joiner">{joiner}</span>}
            {isGroup(r)
              ? <GroupEditor group={r} onChange={update} catalog={catalog} byKey={byKey} depth={depth + 1} readOnly={readOnly} onRemove={remove} period={inner} />
              : <ConditionEditor cond={r} onChange={update} onRemove={remove} catalog={catalog} byKey={byKey} readOnly={readOnly} period={inner} />}
          </div>
        );
      })}
      {!readOnly && first && (
        <div className="row add-row">
          <button type="button" className="ghost small" onClick={() => set([...group.rules, defaultCondition(first, catalog)])}>+ Condition</button>
          {depth < 5 && (
            <button type="button" className="ghost small" onClick={() => set([...group.rules, { op: group.op === 'and' ? 'or' : 'and', rules: [defaultCondition(first, catalog)] }])}>+ Group</button>
          )}
        </div>
      )}
    </div>
  );
}

function ConditionEditor({ cond, onChange, onRemove, catalog, byKey, readOnly, period }: {
  cond: RuleCondition; onChange: (c: RuleCondition) => void; onRemove: () => void; catalog: AnalyticsCatalog; byKey: Record<string, Metric>;
  readOnly: boolean; period?: RuleWindow;
}) {
  const { grouped, familyLabel } = useCatalog();
  const m = byKey[cond.metric];
  if (!m) {
    return (
      <div className="cond">
        <span className="error">Unknown metric: {cond.metric}</span>
        {!readOnly && <button type="button" className="icon" aria-label="Remove condition" onClick={onRemove}>×</button>}
      </div>
    );
  }
  const ops = opsFor(m, catalog);
  const params = m.family ? paramOptions(m.family, catalog) : null;
  return (
    <div className="cond" title={m.desc}>
      <select className="metric" value={cond.metric} disabled={readOnly} aria-label="Metric" onChange={(e) => onChange(switchMetric(cond, byKey[e.target.value]!, m, catalog))}>
        {grouped.map(([g, ms]) => (
          <optgroup key={g} label={g}>{ms.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</optgroup>
        ))}
      </select>
      {m.family && (params ? (
        params.length ? (
          <select className="param" value={cond.param ?? ''} disabled={readOnly} aria-label={familyLabel(m.family)} onChange={(e) => onChange({ ...cond, param: e.target.value })}>
            {cond.param && !params.some((p) => p.value === cond.param) && <option value={cond.param}>{cond.param}</option>}
            {params.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        ) : (
          <input className="param" value={cond.param ?? ''} readOnly={readOnly} aria-label={familyLabel(m.family)} placeholder={m.family === 'protocol' ? 'DEX, e.g. raydium' : familyLabel(m.family)}
            onChange={(e) => onChange({ ...cond, param: e.target.value.trim() })} />
        )
      ) : (
        <input className={`param mint${cond.param && !isBase58(cond.param) ? ' invalid' : ''}`} value={cond.param ?? ''} readOnly={readOnly} aria-label="Token mint"
          placeholder="Token mint address" spellCheck={false} onChange={(e) => onChange({ ...cond, param: e.target.value.trim() })} />
      ))}
      <select className="op" value={cond.cmp} disabled={readOnly} aria-label="Operator" onChange={(e) => onChange(switchOp(cond, e.target.value))}>
        {!ops.includes(cond.cmp) && <option value={cond.cmp}>{OP_LABEL[cond.cmp] ?? cond.cmp}</option>}
        {ops.map((o) => <option key={o} value={o}>{OP_LABEL[o] ?? o}</option>)}
      </select>
      <ValueInput m={m} catalog={catalog} multi={MULTI.has(cond.cmp)} value={cond.value} readOnly={readOnly} onChange={(value) => onChange({ ...cond, value })} />
      {m.windowed && <TimeInput cond={cond} m={m} readOnly={readOnly} onChange={onChange} period={period} />}
      {m.asOf && !cond.window && (
        <label className="when" title="Read from that day's close; empty = the latest close">
          as of
          <input type="date" value={cond.asOf ?? ''} readOnly={readOnly} max={isoDay(0)}
            onChange={(e) => { const { asOf: _a, ...rest } = cond; onChange(e.target.value ? { ...rest, asOf: e.target.value } : rest); }} />
        </label>
      )}
      {!readOnly && <button type="button" className="icon del" aria-label="Remove condition" title="Remove condition" onClick={onRemove}>×</button>}
    </div>
  );
}

const PRESETS = [7, 30, 90, 180, 365];

/** All time, the last N days, a date range, since a day or until a day. */
function WindowPicker({ value: w, onChange, readOnly, allLabel = 'all time' }: {
  value: RuleWindow | undefined; onChange: (w: RuleWindow | undefined) => void; readOnly: boolean; allLabel?: string;
}) {
  const mode = !w ? 'all' : 'lastDays' in w ? (PRESETS.includes(w.lastDays) ? String(w.lastDays) : 'days') : w.from && w.to ? 'range' : w.from ? 'since' : 'until';
  return (
    <span className="when">
      <select value={mode} disabled={readOnly} aria-label="Time window" onChange={(e) => {
        const v = e.target.value;
        if (v === 'all') onChange(undefined);
        else if (v === 'range') onChange({ from: isoDay(30), to: isoDay(0) });
        else if (v === 'since') onChange({ from: isoDay(30) });
        else if (v === 'until') onChange({ to: isoDay(0) });
        else if (v === 'days') onChange({ lastDays: 60 });
        else onChange({ lastDays: Number(v) });
      }}>
        <option value="all">{allLabel}</option>
        {PRESETS.map((d) => <option key={d} value={d}>last {d} days</option>)}
        <option value="days">last … days</option>
        <option value="range">between two dates</option>
        <option value="since">since a date</option>
        <option value="until">until a date</option>
      </select>
      {w && 'lastDays' in w && mode === 'days' && (
        <input type="number" min={1} max={3650} value={w.lastDays} readOnly={readOnly} className="days" aria-label="Days"
          onChange={(e) => onChange({ lastDays: Math.min(3650, Math.max(1, Number(e.target.value) || 1)) })} />
      )}
      {w && !('lastDays' in w) && w.from !== undefined && (
        <input type="date" value={w.from} readOnly={readOnly} aria-label="From (included)" onChange={(e) => onChange(w.to ? { from: e.target.value, to: w.to } : { from: e.target.value })} />
      )}
      {w && !('lastDays' in w) && w.to !== undefined && (
        <input type="date" value={w.to} readOnly={readOnly} aria-label="To (included)" onChange={(e) => onChange(w.from ? { from: w.from, to: e.target.value } : { to: e.target.value })} />
      )}
    </span>
  );
}

/** When the condition counts: the rule's period (or all time) or its own window; "for the first time" where it means something. */
function TimeInput({ cond, m, readOnly, onChange, period }: { cond: RuleCondition; m: Metric; readOnly: boolean; onChange: (c: RuleCondition) => void; period?: RuleWindow }) {
  const set = (window: RuleWindow | undefined) => {
    const { window: _w, first, asOf: _a, ...rest } = cond;
    onChange(window ? { ...rest, window, ...(first ? { first } : {}) } : { ...rest, ...(first && period ? { first } : {}) });
  };
  return (
    <span className="when">
      <WindowPicker value={cond.window ?? undefined} onChange={set} readOnly={readOnly} allLabel={period ? `rule period (${windowLabel(period)})` : 'all time'} />
      {m.firstable && hasStart(cond.window ?? period) && (
        <label className="check" title="Nothing of it before the window started">
          <input type="checkbox" checked={!!cond.first} disabled={readOnly}
            onChange={(e) => { const { first: _f, ...rest } = cond; onChange(e.target.checked ? { ...rest, first: true } : rest); }} />
          first time
        </label>
      )}
    </span>
  );
}

function ValueInput({ m, catalog, multi, value, onChange, readOnly }: {
  m: Metric; catalog: AnalyticsCatalog; multi: boolean; value: RuleCondition['value']; onChange: (v: RuleCondition['value']) => void; readOnly: boolean;
}) {
  const { valueLabel } = useCatalog();
  const options = m.type === 'enum' || m.type === 'list' ? enumOptions(m, catalog) : [];
  if (options.length) {
    if (multi) {
      const sel = new Set((Array.isArray(value) ? value : []).map(String));
      return (
        <div className="chips val" role="group" aria-label="Values">
          {options.map((o) => (
            <button type="button" key={o.value} disabled={readOnly} className={sel.has(o.value) ? 'chip on' : 'chip'} aria-pressed={sel.has(o.value)}
              onClick={() => { if (sel.has(o.value)) sel.delete(o.value); else sel.add(o.value); onChange([...sel]); }}>
              {valueLabel(o.label)}
            </button>
          ))}
        </div>
      );
    }
    return (
      <select className="val" value={String(value ?? '')} disabled={readOnly} aria-label="Value" onChange={(e) => onChange(e.target.value)}>
        {value !== '' && !options.some((o) => o.value === String(value)) && <option value={String(value)}>{String(value)}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{valueLabel(o.label)}</option>)}
      </select>
    );
  }
  if (multi || m.type === 'list') {
    const list = Array.isArray(value) ? value.join(', ') : String(value ?? '');
    return <input className="val" value={list} readOnly={readOnly} aria-label="Values, comma separated" placeholder="a, b, c"
      onChange={(e) => onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))} />;
  }
  if (m.type === 'date') return <input className="val" type="date" value={String(value ?? '')} readOnly={readOnly} aria-label="Date" onChange={(e) => onChange(e.target.value)} />;
  if (m.type === 'text') return <input className="val" value={String(value ?? '')} readOnly={readOnly} aria-label="Text" onChange={(e) => onChange(e.target.value)} />;
  const unit = m.type === 'usd' ? '$' : m.type === 'days' ? 'days' : m.type === 'pct' ? '0–1' : m.type === 'score' ? '0–1' : '';
  return (
    <span className="num-input val">
      {unit === '$' && <span className="unit">$</span>}
      <input type="number" step="any" min={m.type === 'pct' || m.type === 'score' ? 0 : undefined} max={m.type === 'pct' || m.type === 'score' ? 1 : undefined}
        value={value === '' || value === null || value === undefined ? '' : String(value)} readOnly={readOnly} aria-label="Value"
        placeholder={m.type === 'pct' ? 'e.g. 0.5 = 50%' : undefined}
        onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
      {unit && unit !== '$' && <span className="unit">{unit}</span>}
    </span>
  );
}
