"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAVIGATION, type NavDivider, type NavHeader, type NavItem, type NavItemType } from "../Other/Sidebar";
import { getActiveRouteSegment } from "@/lib/utils/navigation";
import SidebarFooterAccount from "./SidebarFooter";

type SidebarProps = {
  isAdmin: boolean;
  isSidebarOpen: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
};

const NavLink = ({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}) => {
  const Icon = item.icon;
  const base =
    "group relative flex items-center rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
  const state = active
    ? "bg-primary text-primary-foreground shadow-sm"
    : "text-foreground hover:bg-accent hover:text-accent-foreground";

  return (
    <Link
      href={item.segment}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`${base} ${state} ${collapsed ? "justify-center" : "gap-3"}`}
      title={collapsed ? item.title : undefined}
    >
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      {!collapsed && <span className="truncate">{item.title}</span>}
      {collapsed && (
        <span className="pointer-events-none absolute left-full ml-3 hidden whitespace-nowrap rounded-md bg-foreground px-2.5 py-1.5 text-xs font-medium text-background shadow-lg group-hover:block group-focus-visible:block">
          {item.title}
        </span>
      )}
    </Link>
  );
};

export default function Sidebar({ isAdmin, collapsed, onNavigate }: SidebarProps) {
  const pathname = usePathname();
  const items = NAVIGATION.filter((item) => !item.onlyAdmin || isAdmin);
  const navSegments = items
    .filter((item): item is NavItem => "segment" in item)
    .map((item) => item.segment);
  const activeSegment = getActiveRouteSegment(pathname, navSegments);

  const renderItem = (item: NavItemType, key: string) => {
    if ((item as NavHeader).kind === "header") {
      if (collapsed) return <div key={key} className="my-2 border-t border-sidebar-border" aria-hidden="true" />;
      return (
        <h3 key={key} className="px-3 pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {(item as NavHeader).title}
        </h3>
      );
    }
    if ((item as NavDivider).kind === "divider") {
      return <hr key={key} className="my-2 border-sidebar-border" />;
    }
    const navItem = item as NavItem;
    return (
      <NavLink
        key={navItem.segment}
        item={navItem}
        active={navItem.segment === activeSegment}
        collapsed={collapsed}
        onNavigate={onNavigate}
      />
    );
  };

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className={`flex h-16 items-center border-b border-sidebar-border px-4 ${collapsed ? "justify-center" : "gap-2"}`}>
        <Image src="/yali.png" alt="YALI AMS logo" width={96} height={96} className="max-h-8 w-auto" priority />
        {!collapsed && <span className="text-lg font-bold text-primary">YALI AMS</span>}
      </div>
      <nav aria-label="Primary" className="flex-1 overflow-y-auto p-3">
        <ul className="space-y-1">
          {items.map((item, i) => {
            const key =
              "segment" in item
                ? item.segment
                : item.kind === "header"
                  ? `header:${item.title}`
                  : `divider:${i}`;
            return <li key={key}>{renderItem(item, key)}</li>;
          })}
        </ul>
      </nav>
      <SidebarFooterAccount mini={collapsed} />
    </div>
  );
}
