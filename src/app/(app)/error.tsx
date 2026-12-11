"use client";

export default function AppError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-lg rounded-xl border border-red-200 bg-red-50 p-6 text-sm">
      <p className="font-semibold text-ink">This page couldn’t load.</p>
      <p className="mt-1 break-words text-red-700">{error.message || String(error)}</p>
      <button
        onClick={reset}
        className="mt-4 rounded-md bg-ink px-3 py-1.5 font-medium text-white transition hover:bg-zinc-800"
      >
        Try again
      </button>
    </div>
  );
}
