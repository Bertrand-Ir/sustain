import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { ParamSpec, ParamValues, StrategyMeta } from '../../shared/types';
import { Field, Switch } from './ui';

function ParamInput({ spec, value, onChange }: { spec: ParamSpec; value: ParamValues[string]; onChange: (v: ParamValues[string]) => void }) {
  if (spec.type === 'boolean') {
    return (
      <div className="row between" style={{ minHeight: 32 }}>
        <span className="field-label">{spec.label}</span>
        <Switch on={Boolean(value)} onChange={onChange} label={spec.label} />
      </div>
    );
  }
  if (spec.type === 'select') {
    return (
      <Field label={spec.label} hint={spec.hint}>
        <select className="select" value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {(spec.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </Field>
    );
  }
  const unit = spec.key === 'riskPct' ? '%' : spec.key === 'leverage' ? '×' : spec.key === 'rr' ? 'R' : '';
  return (
    <Field label={<span title={spec.hint}>{spec.label}</span>} hint={spec.group === 'logic' ? spec.hint : undefined}>
      <div className="input-affix" title={spec.hint}>
        <input
          className="input num"
          type="number"
          value={String(value)}
          min={spec.min}
          max={spec.max}
          step={spec.step}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
          onBlur={(e) => {
            let n = Number(e.target.value);
            if (!Number.isFinite(n)) n = Number(spec.min ?? 0);
            if (spec.min !== undefined) n = Math.max(spec.min, n);
            if (spec.max !== undefined) n = Math.min(spec.max, n);
            onChange(n);
          }}
        />
        {unit && <span className="affix">{unit}</span>}
      </div>
    </Field>
  );
}

/** Risk parameters are always visible; strategy logic is tucked behind "Strategy logic". */
export function ParamFields({ meta, values, onChange, compact, narrow }: { meta: StrategyMeta; values: ParamValues; onChange: (v: ParamValues) => void; compact?: boolean; narrow?: boolean }) {
  const [open, setOpen] = useState(!compact);
  const set = (k: string, v: ParamValues[string]) => onChange({ ...values, [k]: v });
  const risk = meta.params.filter((p) => p.group === 'risk');
  const logic = meta.params.filter((p) => p.group === 'logic');
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="grid-3">
        {risk.map((p) => (
          <ParamInput key={p.key} spec={p} value={values[p.key] ?? meta.defaults[p.key]} onChange={(v) => set(p.key, v)} />
        ))}
      </div>
      <button type="button" className="row" style={{ gap: 6, color: 'var(--text-2)', fontSize: 12, fontWeight: 500 }} onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronDown size={14} style={{ transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform .15s' }} />
        Strategy logic
        <span className="faint" style={{ fontWeight: 400 }}>
          · {logic.length} settings
        </span>
      </button>
      {open && (
        <div className={narrow ? 'stack' : 'grid-2'}>
          {logic.map((p) => (
            <ParamInput key={p.key} spec={p} value={values[p.key] ?? meta.defaults[p.key]} onChange={(v) => set(p.key, v)} />
          ))}
        </div>
      )}
    </div>
  );
}
