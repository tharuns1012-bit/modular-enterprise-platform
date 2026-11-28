import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { Button, ErrorBox, Field, Input } from '../ui';

const DEMO = [
  ['Super Admin', 'admin@platform.com'],
  ['Enterprise', 'owner@acme.com'],
  ['Seller', 'ravi@acme.com'],
  ['Buyer', 'arjun@acme.com'],
];

/** Lock for one email after the API answers 429 (the limit is per account, so other emails stay usable). */
type Lock = { email: string; until: number };

export default function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState({ msg: '', n: 0, waiting: false });
  const [busy, setBusy] = useState(false);
  const [lock, setLock] = useState<Lock | null>(null);
  const [now, setNow] = useState(Date.now());

  // Tick once a second while locked so the countdown updates; clear the lock when it runs out.
  useEffect(() => {
    if (!lock) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= lock.until) setLock(null);
    }, 1000);
    return () => clearInterval(t);
  }, [lock]);

  if (user) return <Navigate to="/dashboard" replace />;

  const secondsLeft = lock ? Math.max(0, Math.ceil((lock.until - now) / 1000)) : 0;
  const isLocked = (mail: string) => !!lock && secondsLeft > 0 && lock.email === mail.trim().toLowerCase();

  const signIn = async (mail: string, pass: string) => {
    setBusy(true);
    setError((e) => ({ msg: '', n: e.n, waiting: false }));
    try {
      await login(mail, pass);
      nav('/dashboard');
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setNow(Date.now());
        setLock({ email: mail.trim().toLowerCase(), until: Date.now() + (err.retryAfter || 60) * 1000 });
      } else {
        // `n` changes on every failure so the shake animation replays.
        // 403 = right password, but the enterprise isn't approved (or was rejected): a notice, not an error shake.
        setError((e) => ({ msg: (err as Error).message, n: e.n + 1, waiting: err instanceof ApiError && err.status === 403 }));
      }
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); signIn(email, password); };
  const formLocked = isLocked(email);

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-900 to-indigo-900 p-4">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md rounded-2xl bg-white p-8 shadow-xl">
        <h1 className="text-2xl font-semibold">EnterpriseHub</h1>
        <p className="mb-6 text-sm text-gray-500">Modular Enterprise Business Platform</p>
        <form onSubmit={submit} className="space-y-4">
          {formLocked ? (
            <div role="alert" className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800">
              Too many attempts for this account. Try again in <span className="font-semibold tabular-nums">{secondsLeft}s</span>.
            </div>
          ) : error.msg && (error.waiting ? (
            <div role="alert" className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800">{error.msg}</div>
          ) : (
            <motion.div key={error.n} role="alert" animate={{ x: [0, -8, 8, -5, 5, 0] }} transition={{ duration: 0.35 }}>
              <ErrorBox msg={error.msg} />
            </motion.div>
          ))}
          <Field label="Email"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></Field>
          <Field label="Password"><Input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
          <Button className="w-full" disabled={busy || formLocked}>
            {busy ? 'Signing in…' : formLocked ? `Locked · ${secondsLeft}s` : 'Sign in'}
          </Button>
        </form>
        <p className="mt-4 text-center text-sm text-gray-500">New business? <Link to="/register" className="font-medium text-indigo-600 hover:underline">Register your enterprise</Link></p>
        <div className="mt-6 border-t pt-4">
          <p className="mb-2 text-xs font-medium uppercase text-gray-400">Demo accounts — click to sign in (password: password@123)</p>
          <div className="grid grid-cols-2 gap-2">
            {DEMO.map(([role, mail]) => (
              <button key={mail} type="button" disabled={busy || isLocked(mail)} onClick={() => signIn(mail, 'password@123')}
                className="rounded-lg border px-2 py-1.5 text-left text-xs transition hover:bg-gray-50 active:scale-[0.98] disabled:opacity-50">
                <div className="font-medium">{role}</div>
                <div className="text-gray-500">{isLocked(mail) ? `Locked · ${secondsLeft}s` : mail}</div>
              </button>
            ))}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
