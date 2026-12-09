"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  UserCircle,
  Users,
  X,
  LayoutDashboard,
} from "lucide-react";
import Sidebar from "../parts/DashboardSidebar";
import NotificationBell from "./NotificationBell";
import { RefDataPrefetcher } from "./RefDataPrefetcher";
import { useCurrentUser } from "@/lib/data/use-current-user";

const COLLAPSE_KEY = "yali.sidebar.collapsed";

function getFocusable(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex !== -1);
}

function getActiveMobileTab(pathname: string, tabs: { href: string }[]): string | null {
  let best: string | null = null;
  for (const tab of tabs) {
    const matches =
      pathname === tab.href || (tab.href !== "/dashboard" && pathname.startsWith(tab.href + "/"));
    if (matches && (!best || tab.href.length > best.length)) {
      best = tab.href;
    }
  }
  return best;
}

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, role, loading } = useCurrentUser();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [sidebarReady, setSidebarReady] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    try {
      const saved = localStorage.getItem(COLLAPSE_KEY);
      if (saved === "1") setCollapsed(true);
    } catch {}
    setSidebarReady(true);
  }, []);

  useEffect(() => {
    if (!sidebarReady) return;
    try {
      localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0");
    } catch {}
  }, [collapsed, sidebarReady]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const returnFocusTo = menuButtonRef.current;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusables = getFocusable(drawerRef.current);
    (focusables[0] || drawerRef.current)?.focus?.();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        return;
      }
      if (e.key !== "Tab") return;
      const nodes = getFocusable(drawerRef.current);
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
      returnFocusTo?.focus?.();
    };
  }, [mobileOpen]);

  const displayName =
    (user?.user_metadata?.first_name as string | undefined) ||
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email ||
    "Member";
  const isAdmin = (role || "").toLowerCase() === "admin";

  const mobileTabs = [
    isAdmin
      ? { href: "/dashboard", label: "Home", icon: LayoutDashboard }
      : { href: "/dashboard/members", label: "Members", icon: Users },
    { href: "/dashboard/chat", label: "Chat", icon: MessageSquare },
    ...(isAdmin ? [{ href: "/dashboard/members", label: "Members", icon: Users }] : [{ href: "/dashboard/chat/groups", label: "Groups", icon: Users }]),
    { href: "/dashboard/profile", label: "Profile", icon: UserCircle },
  ];
  const activeMobileHref = getActiveMobileTab(pathname, mobileTabs);

  return (
    <div className="min-h-screen bg-background">
      {user && <RefDataPrefetcher />}

      {/* Mobile navigation drawer */}
      <div className={`fixed inset-0 z-50 lg:hidden ${mobileOpen ? "" : "pointer-events-none"}`} aria-hidden={!mobileOpen}>
        <div
          className={`absolute inset-0 bg-black/50 backdrop-blur-[2px] transition-opacity duration-200 ${mobileOpen ? "opacity-100" : "opacity-0"}`}
          onClick={() => setMobileOpen(false)}
        />
        <div
          ref={drawerRef}
          id="mobile-nav"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          tabIndex={-1}
          className={`absolute inset-y-0 left-0 w-72 max-w-[85vw] transform bg-sidebar shadow-xl outline-none transition-transform duration-200 ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}
        >
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="absolute right-2 top-2 z-10 inline-flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
          <Sidebar isAdmin={isAdmin} isSidebarOpen={true} collapsed={false} onNavigate={() => setMobileOpen(false)} />
        </div>
      </div>

      {/* Desktop persistent sidebar */}
      <aside
        className={`hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:flex-col lg:border-r lg:border-sidebar-border lg:bg-sidebar ${
          sidebarReady ? "lg:transition-[width] lg:duration-200" : ""
        } ${collapsed ? "lg:w-20" : "lg:w-64"}`}
      >
        <Sidebar isAdmin={isAdmin} isSidebarOpen={true} collapsed={collapsed} />
      </aside>

      <div
        className={`flex min-h-screen flex-col ${
          sidebarReady ? "transition-[padding] duration-200" : ""
        } ${collapsed ? "lg:pl-20" : "lg:pl-64"}`}
      >
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-card/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-card/85 sm:h-16 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button
              ref={menuButtonRef}
              type="button"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:inline-flex"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-pressed={collapsed}
            >
              {collapsed ? <PanelLeftOpen className="h-5 w-5" aria-hidden="true" /> : <PanelLeftClose className="h-5 w-5" aria-hidden="true" />}
            </button>
            <Link
              href={isAdmin ? "/dashboard" : "/dashboard/profile"}
              className="truncate whitespace-nowrap text-sm font-bold tracking-tight text-foreground sm:text-base"
            >
              YALI AMS
            </Link>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-4">
            <NotificationBell />
            <span className="hidden max-w-[12rem] truncate text-sm text-muted-foreground md:inline" aria-live="polite">
              {loading ? "Welcome" : `Welcome, ${displayName}`}
            </span>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] outline-none sm:px-6 sm:py-6 lg:px-8 lg:pb-8">
          {children}
        </main>

        <footer className="hidden border-t border-border bg-card px-4 py-4 text-center text-sm text-muted-foreground sm:px-6 lg:block">
          &copy; {new Date().getFullYear()} YALI Rwanda Chapter
        </footer>
      </div>

      {/* Mobile thumb-zone bottom navigation bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-card/90 lg:hidden"
      >
        <ul className="grid h-14 grid-cols-5 items-center px-1">
          {mobileTabs.map((tab) => {
            const Icon = tab.icon;
            const active = tab.href === activeMobileHref;
            return (
              <li key={tab.href} className="h-full">
                <Link
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium transition-colors ${
                    active ? "text-primary font-semibold" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span className="truncate max-w-[64px]">{tab.label}</span>
                </Link>
              </li>
            );
          })}
          <li className="h-full">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav"
              className="flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <Menu className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>More</span>
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}
