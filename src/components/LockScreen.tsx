import { Lock } from 'lucide-react';
import { useState } from 'react';
import { checkAuth, setKey } from '../lib/api';
import { unlock } from '../lib/store';
import { LogoMark } from './Logo';

/** Shown when the server has SUSTAIN_PASSWORD set and this device has no valid key yet. */
export function LockScreen() {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await checkAuth(value);
      if (r.ok) {
        setKey(value);
        unlock();
      } else setError('That password is not right.');
    } catch {
      setError('Cannot reach the engine. Check your connection.');
    }
    setBusy(false);
  };

  return (
    <div className="lock">
      <form className="lock-card" onSubmit={submit}>
        <LogoMark size={44} />
        <h1>Sustain is locked</h1>
        <p className="muted">Enter the password set on the server to open your terminal on this device.</p>
        <div className="input-affix pre" style={{ width: '100%' }}>
          <span className="affix">
            <Lock size={13} />
          </span>
          <input className="input" type="password" autoFocus autoComplete="current-password" placeholder="Password" value={value} onChange={(e) => setValue(e.target.value)} style={{ paddingLeft: 30, height: 40 }} />
        </div>
        {error && <div className="down" style={{ fontSize: 12.5 }}>{error}</div>}
        <button className="btn primary lg block" disabled={!value || busy}>
          {busy ? 'Checking…' : 'Unlock'}
        </button>
      </form>
    </div>
  );
}
