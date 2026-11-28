import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { Link, Navigate } from 'react-router-dom';
import { ApiError, api } from '../api';
import { useAuth } from '../auth';
import { Button, ErrorBox, Field, Input } from '../ui';

const blank = { name: '', email: '', phone: '', address: '', adminName: '', adminEmail: '', adminPassword: '', confirm: '' };

/** Public page: a business registers itself; a Super Admin approves it before anyone can sign in. */
export default function Register() {
  const { user } = useAuth();
  const [form, setForm] = useState(blank);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ name: string; adminEmail: string } | null>(null);
  if (user) return <Navigate to="/dashboard" replace />;
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.adminPassword !== form.confirm) return setError('The two passwords do not match.');
    setBusy(true);
    setError('');
    try {
      const { confirm: _confirm, ...body } = form;
      const r = await api<{ name: string }>('/auth/register-enterprise', { method: 'POST', body });
      setDone({ name: r.name, adminEmail: form.adminEmail });
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409 ? 'A business or account with one of these emails is already registered.' : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-900 to-indigo-900 p-4">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-xl rounded-2xl bg-white p-8 shadow-xl">
        {done ? (
          <div className="py-6 text-center">
            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 15 }}
              className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-600" aria-hidden="true">✓</motion.div>
            <h1 className="mt-4 text-xl font-semibold">{done.name} is registered</h1>
            <p className="mt-2 text-sm text-gray-600">
              A Super Admin will review it shortly. As soon as it's approved you can sign in with <b>{done.adminEmail}</b>.
            </p>
            <Link to="/login" className="mt-6 inline-block text-sm font-medium text-indigo-600 hover:underline">Back to sign in</Link>
          </div>
        ) : (
          <>
            <h1 className="text-2xl font-semibold">Register your business</h1>
            <p className="mb-6 text-sm text-gray-500">Your enterprise can start selling once a Super Admin approves it.</p>
            <form onSubmit={submit} className="space-y-5">
              {error && <ErrorBox msg={error} />}
              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-semibold uppercase text-gray-400">Business</legend>
                <Field label="Business name"><Input required minLength={2} maxLength={120} value={form.name} onChange={set('name')} autoComplete="organization" /></Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Business email"><Input required type="email" value={form.email} onChange={set('email')} placeholder="contact@yourbusiness.com" /></Field>
                  <Field label="Phone"><Input maxLength={40} value={form.phone} onChange={set('phone')} autoComplete="tel" /></Field>
                </div>
                <Field label="Address"><Input maxLength={300} value={form.address} onChange={set('address')} autoComplete="street-address" /></Field>
              </fieldset>
              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-semibold uppercase text-gray-400">Your admin account</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Your name"><Input required minLength={2} maxLength={120} value={form.adminName} onChange={set('adminName')} autoComplete="name" /></Field>
                  <Field label="Your email (sign-in)"><Input required type="email" value={form.adminEmail} onChange={set('adminEmail')} autoComplete="email" /></Field>
                  <Field label="Password"><Input required type="password" minLength={6} value={form.adminPassword} onChange={set('adminPassword')} autoComplete="new-password" /></Field>
                  <Field label="Confirm password"><Input required type="password" minLength={6} value={form.confirm} onChange={set('confirm')} autoComplete="new-password" /></Field>
                </div>
              </fieldset>
              <Button className="w-full" disabled={busy}>{busy ? 'Sending…' : 'Register'}</Button>
              <p className="text-center text-sm text-gray-500">Already registered? <Link to="/login" className="text-indigo-600 hover:underline">Sign in</Link></p>
            </form>
          </>
        )}
      </motion.div>
    </div>
  );
}
