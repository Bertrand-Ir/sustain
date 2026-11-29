import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import type { ScenarioStatus, StrategyId } from '../../shared/types';
import { useStrategyStyle } from '../lib/strategy';

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} style={disabled ? { opacity: 0.5 } : undefined} />
  );
}

export function Segmented<T extends string>({ value, options, onChange, size }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; size?: 'sm' }) {
  return (
    <div className="seg" role="tablist" style={size === 'sm' ? { transform: 'scale(0.96)' } : undefined}>
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, tabs, onChange, right }: { value: T; tabs: { value: T; label: string; count?: number }[]; onChange: (v: T) => void; right?: ReactNode }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} className={value === t.value ? 'on' : ''} onClick={() => onChange(t.value)}>
          {t.label}
          {t.count !== undefined && t.count > 0 && <span className="count">{t.count}</span>}
        </button>
      ))}
      {right && <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>{right}</div>}
    </div>
  );
}

export function StrategyTag({ id, size = 22 }: { id: StrategyId; size?: number }) {
  const s = useStrategyStyle(id);
  return (
    <span className="strategy-tag" style={{ background: s.color, width: size, height: size, fontSize: size * 0.45 }} aria-label={s.name}>
      {s.short}
    </span>
  );
}

const STATUS: Record<ScenarioStatus, { label: string; cls: string; pulse?: boolean }> = {
  paused: { label: 'Paused', cls: '' },
  standby: { label: 'Not traded', cls: '' },
  warming: { label: 'Warming up', cls: 'info', pulse: true },
  watching: { label: 'Watching', cls: 'info', pulse: true },
  armed: { label: 'Order armed', cls: 'brand' },
  'in-position': { label: 'In position', cls: 'up' },
  halted: { label: 'Halted', cls: 'warn' },
  error: { label: 'Error', cls: 'down' },
};

export function StatusPill({ status }: { status: ScenarioStatus }) {
  const s = STATUS[status];
  return (
    <span className={`pill ${s.cls}`}>
      <span className={`dot ${s.pulse ? 'pulse' : ''}`} />
      {s.label}
    </span>
  );
}

export function Modal({ title, subtitle, onClose, children, footer, size }: { title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'sm' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    // focus the sheet itself: auto-focusing a field would scroll past the top on phones
    ref.current?.focus({ preventScroll: true });
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${size ?? ''}`} role="dialog" aria-modal="true" ref={ref} tabIndex={-1} style={{ outline: 'none' }}>
        <div className="modal-head">
          <div className="grow">
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-btn sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="ico">{icon}</div>
      <strong>{title}</strong>
      {children && <div style={{ maxWidth: 320 }}>{children}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, tone, icon }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: string; icon?: ReactNode }) {
  return (
    <div className="stat">
      <div className="k">
        {icon}
        {label}
      </div>
      <div className={`v num ${tone ?? ''}`}>{value}</div>
      {sub && <div className="s">{sub}</div>}
    </div>
  );
}

export function Field({ label, hint, children, right }: { label: ReactNode; hint?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="field">
      <label>
        {label}
        {right && <span style={{ marginLeft: 'auto' }}>{right}</span>}
      </label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export function Confirm({ title, message, confirm, danger, onConfirm, onClose }: { title: string; message: ReactNode; confirm: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal
      size="sm"
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className={`btn ${danger ? 'danger' : 'primary'}`}
            style={danger ? { background: 'var(--down)', borderColor: 'var(--down)', color: '#fff' } : undefined}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirm}
          </button>
        </>
      }
    >
      <div className="muted" style={{ fontSize: 13 }}>
        {message}
      </div>
    </Modal>
  );
}
