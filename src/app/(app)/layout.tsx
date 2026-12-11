"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { UploadProvider, useUploads } from "@/components/UploadProvider";
import { Wordmark } from "@/components/Wordmark";
import { supabaseBrowser } from "@/lib/supabase/client";

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`relative flex h-14 items-center whitespace-nowrap px-2 text-sm sm:px-3 font-medium transition-colors ${
        active ? "text-ink" : "text-muted hover:text-ink"
      }`}
    >
      {children}
      <span
        aria-hidden
        className={`absolute inset-x-2 -bottom-px h-0.5 bg-ink sm:inset-x-3 transition-transform duration-200 ${
          active ? "scale-x-100" : "scale-x-0"
        }`}
      />
    </Link>
  );
}

function ActiveUploadsBadge() {
  const { tasks } = useUploads();
  const active = tasks.filter((t) => t.stage !== "done" && t.stage !== "error").length;
  if (!active) return null;
  return (
    <span
      className="tnum ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1.5 text-[11px] font-semibold text-white"
      aria-label={`${active} uploading`}
    >
      {active}
    </span>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();

  if (loading || !session) {
    return <div className="flex flex-1 items-center justify-center text-sm text-muted">Loading…</div>;
  }

  return (
    <UploadProvider>
      <header className="sticky top-0 z-20 border-b border-rule bg-white/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:gap-6 sm:px-6">
          <Link href="/" className="text-[15px]" aria-label="Search Platform, home">
            <Wordmark />
          </Link>
          <nav className="flex items-center">
            <NavLink href="/">Search</NavLink>
            <NavLink href="/library">
              Library
              <ActiveUploadsBadge />
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-4 whitespace-nowrap text-sm">
            <span className="hidden max-w-56 truncate text-muted md:inline">{session.user.email}</span>
            <button
              onClick={() => supabaseBrowser().auth.signOut()}
              className="-mr-2.5 rounded-md px-2.5 py-1.5 font-medium sm:mr-0 text-muted transition-colors hover:bg-panel hover:text-ink"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
    </UploadProvider>
  );
}
