'use client';

import { FormEvent, useState } from 'react';
import { apiFetch } from '@/lib/api';

export interface StaffSession {
  accessToken: string;
  refreshToken: string;
  user: {
    sub: string;
    email: string;
    fullName: string;
    role: string;
    organizationId: string;
    branchId: string | null;
  };
}

export function StaffLoginCard({
  title,
  defaultEmail,
  onAuthenticated,
}: {
  title: string;
  defaultEmail: string;
  onAuthenticated: (session: StaffSession) => void;
}) {
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState('Password123!');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const session = await apiFetch<StaffSession>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de autenticación');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D8B36A]">
          Sunnix Gastro · ARGENTO
        </p>
        <h1 className="mt-2 text-xl font-bold text-white">{title}</h1>
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs text-neutral-400">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-800 bg-[#0A0A0A] px-3 py-2.5 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-400">Contraseña</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-800 bg-[#0A0A0A] px-3 py-2.5 text-sm text-white"
            />
          </div>
          {error && <p className="text-xs text-red-400">{error}</p>}
          <button
            disabled={loading}
            type="submit"
            className="w-full rounded-xl bg-[#D8B36A] py-2.5 text-sm font-bold text-black disabled:opacity-50"
          >
            {loading ? 'Ingresando...' : 'Ingresar'}
          </button>
        </form>
      </div>
    </main>
  );
}
