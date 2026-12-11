"use client";

import { useState } from "react";
import { Wordmark } from "@/components/Wordmark";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setError(error.message);
    // On success the auth provider redirects to the app.
  }

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Wordmark className="text-lg" />
          <h1 className="mt-8 text-2xl font-semibold tracking-tight text-ink">Sign in to your account</h1>
          <p className="mt-1.5 text-sm text-muted">Find the exact passage or moment in your files.</p>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-xl border border-rule bg-white p-6 shadow-sm">
          <label className="block">
            <span className="text-sm font-medium text-ink">Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-rule bg-white px-3 py-2 text-sm text-ink shadow-sm outline-none transition focus:border-ink focus:ring-4 focus:ring-zinc-900/5"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-ink">Password</span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-rule bg-white px-3 py-2 text-sm text-ink shadow-sm outline-none transition focus:border-ink focus:ring-4 focus:ring-zinc-900/5"
            />
          </label>
          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <button
            disabled={busy}
            className="w-full rounded-lg bg-ink px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:opacity-60"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <p className="mt-6 text-center text-xs text-muted">Access is limited to invited accounts.</p>
      </div>
    </main>
  );
}
