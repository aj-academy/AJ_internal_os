"use client";

import { memo, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  BarChart3,
  BriefcaseBusiness,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderKanban,
  FolderOpen,
  GraduationCap,
  Handshake,
  Landmark,
  LayoutGrid,
  ListChecks,
  MessageCircle,
  Search,
  Settings,
  ShieldCheck,
  User,
  UserCheck,
  UsersRound,
  Wallet,
} from "lucide-react";
import { AppLogo } from "@/components/branding/AppLogo";
import { cn } from "@/lib/utils";

export interface SidebarItem {
  label: string;
  href: string;
  children?: SidebarItem[];
}

interface SidebarProps {
  roleLabel: string;
  items: SidebarItem[];
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
}

interface SearchHit {
  item: SidebarItem;
  trail: string[];
}

function normalizeRoutePath(p: string | null) {
  if (!p) return "";
  const trimmed = p.replace(/\/$/, "");
  return trimmed || "/";
}

function toLinkHref(href: string): string | { pathname: string } {
  try {
    const u = new URL(href, "https://example.com");
    if (u.search || u.hash) {
      return `${u.pathname}${u.search}${u.hash}`;
    }
    return { pathname: u.pathname || "/" };
  } catch {
    return href;
  }
}

function routePathOnly(href: string) {
  try {
    return normalizeRoutePath(new URL(href, "https://example.com").pathname);
  } catch {
    return normalizeRoutePath(href);
  }
}

function sectionKey(item: SidebarItem) {
  return `${item.label}::${item.href}`;
}

/** True when current location matches this nav link (path + optional ?tab=). */
function isNavLinkActive(href: string, pathNorm: string, activeTab: string | null): boolean {
  try {
    const url = new URL(href, "https://example.com");
    const linkPath = normalizeRoutePath(url.pathname);
    const pathMatches = pathNorm === linkPath || pathNorm.startsWith(`${linkPath}/`);
    if (!pathMatches) return false;
    const linkTab = url.searchParams.get("tab");
    if (linkTab != null) {
      return (activeTab ?? "overview") === linkTab;
    }
    return true;
  } catch {
    return pathNorm === routePathOnly(href);
  }
}

function isUnderNavSection(item: SidebarItem, pathNorm: string, activeTab: string | null): boolean {
  if (!item.children?.length) return false;
  if (item.children.some((child) => isNavLinkActive(child.href, pathNorm, activeTab))) {
    return true;
  }
  if (item.children.some((child) => isUnderNavSection(child, pathNorm, activeTab))) {
    return true;
  }
  return item.children.some((child) => {
    const childPath = routePathOnly(child.href);
    const childParts = childPath.split("/").filter(Boolean);
    const pathParts = pathNorm.split("/").filter(Boolean);
    if (childParts.length < 2 || pathParts.length < 2) return false;
    return childParts[0] === pathParts[0] && childParts[1] === pathParts[1];
  });
}

function collectSearchHits(items: SidebarItem[], trail: string[] = []): SearchHit[] {
  const hits: SearchHit[] = [];
  for (const item of items) {
    if (item.children?.length) {
      hits.push({ item: { label: item.label, href: item.href }, trail });
      hits.push(...collectSearchHits(item.children, [...trail, item.label]));
    } else {
      hits.push({ item, trail });
    }
  }
  return hits;
}

function openActiveSections(
  items: SidebarItem[],
  pathNorm: string,
  activeTab: string | null,
  current: Record<string, boolean>,
): Record<string, boolean> {
  let next = current;
  let changed = false;
  for (const item of items) {
    if (!item.children?.length) continue;
    const key = sectionKey(item);
    if (isUnderNavSection(item, pathNorm, activeTab) && next[key] !== true) {
      if (!changed) {
        next = { ...current };
        changed = true;
      }
      next[key] = true;
    }
    const nested = openActiveSections(item.children, pathNorm, activeTab, next);
    if (nested !== next) {
      next = nested;
      changed = true;
    }
  }
  return changed ? next : current;
}

export const Sidebar = memo(function Sidebar({ items, collapsed = false, onToggleCollapse, onNavigate }: SidebarProps) {
  const pathname = usePathname();
  const pathNorm = normalizeRoutePath(pathname);
  const searchParams = useSearchParams();
  const activeTab = searchParams.get("tab");
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");

  const getIcon = (label: string) => {
    const l = label.toLowerCase();
    if (l.includes("sales")) return MessageCircle;
    if (l.includes("academic") || l.includes("student")) return GraduationCap;
    if (l.includes("people") || l.includes("attendance")) return UserCheck;
    if (l.includes("administration")) return Landmark;
    if (l.includes("counselling")) return MessageCircle;
    if (l.includes("leave") || l.includes("permission") || l.includes("calendar")) return CalendarDays;
    if (l.includes("profile")) return User;
    if (l.includes("user") || l.includes("employee")) return UsersRound;
    if (l.includes("client") || l.includes("lead")) return BriefcaseBusiness;
    if (l.includes("portfolio") || l.includes("resource")) return FolderOpen;
    if (l.includes("project") || l.includes("operation")) return FolderKanban;
    if (l.includes("task")) return ListChecks;
    if (l.includes("reimbursement")) return Wallet;
    if (l.includes("finance")) return Wallet;
    if (l.includes("freelance")) return Handshake;
    if (l.includes("policies")) return ShieldCheck;
    if (l.includes("knowledge") || l.includes("guru")) return FileText;
    if (l.includes("integration")) return Settings;
    if (l.includes("reports")) return BarChart3;
    if (l.includes("settings")) return Settings;
    if (l.includes("dashboard")) return LayoutGrid;
    return FileText;
  };

  const uniqueItems = useMemo(() => {
    const dedupe = (list: SidebarItem[]): SidebarItem[] => {
      const seen = new Set<string>();
      return list
        .filter((item) => {
          const key = `${item.label}::${item.href}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((item) => (item.children?.length ? { ...item, children: dedupe(item.children) } : item));
    };
    return dedupe(items);
  }, [items]);

  const searchHits = useMemo(() => collectSearchHits(uniqueItems), [uniqueItems]);
  const normalizedQuery = query.trim().toLowerCase();
  const searching = Boolean(normalizedQuery) && !collapsed;
  const filteredHits = useMemo(() => {
    if (!normalizedQuery) return [];
    return searchHits.filter((hit) => hit.item.label.toLowerCase().includes(normalizedQuery));
  }, [normalizedQuery, searchHits]);

  useEffect(() => {
    setOpenSections((prev) => openActiveSections(uniqueItems, pathNorm, activeTab, prev));
  }, [pathNorm, activeTab, uniqueItems]);

  useEffect(() => {
    if (collapsed) setQuery("");
  }, [collapsed]);

  const toggleSection = (key: string, currentlyOpen: boolean) => {
    if (collapsed) {
      onToggleCollapse?.();
      setOpenSections((prev) => ({ ...prev, [key]: true }));
      return;
    }
    setOpenSections((prev) => ({ ...prev, [key]: !currentlyOpen }));
  };

  const labelClass = (hidden: boolean) =>
    cn(
      "min-w-0 origin-left whitespace-normal break-words leading-snug transition-all duration-300 ease-in-out",
      hidden ? "w-0 scale-95 opacity-0" : "w-auto scale-100 opacity-100",
    );

  const renderItems = (navItems: SidebarItem[], depth: number) =>
    navItems.map((item) => {
      const hasChildren = Boolean(item.children?.length);
      const key = sectionKey(item);
      const hasActiveChild = hasChildren && isUnderNavSection(item, pathNorm, activeTab);
      const isExactParent = pathNorm === routePathOnly(item.href);
      const isLeafActive = !hasChildren && (isExactParent || isNavLinkActive(item.href, pathNorm, activeTab));
      const isExpanded = !collapsed && hasChildren && (openSections[key] ?? false);
      const Icon = getIcon(item.label);
      const parentHighlight = hasActiveChild || (hasChildren && isExactParent && isExpanded);

      return (
        <div key={key} className="space-y-1">
          {hasChildren ? (
            <button
              type="button"
              aria-expanded={isExpanded}
              onClick={() => toggleSection(key, isExpanded)}
              title={collapsed ? item.label : undefined}
              className={cn(
                "group flex min-h-11 w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-all duration-200 ease-out sm:min-h-10",
                parentHighlight ? "bg-white/15 text-white" : "text-white/92 hover:bg-white/15 hover:text-white",
              )}
            >
              <span className="flex min-w-0 items-center gap-3">
                <Icon className="h-4 w-4 shrink-0 text-white/95 group-hover:text-white" />
                <span className={labelClass(collapsed)}>{item.label}</span>
              </span>
              {!collapsed ? (
                <ChevronDown
                  className={cn("h-4 w-4 shrink-0 text-white/70 transition-transform", isExpanded ? "rotate-180" : "rotate-0")}
                />
              ) : null}
            </button>
          ) : (
            <Link
              href={toLinkHref(item.href)}
              onClick={() => onNavigate?.()}
              title={collapsed ? item.label : undefined}
              className={cn(
                "group flex min-h-11 items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 ease-out sm:min-h-10",
                isLeafActive
                  ? "bg-[#fffdf8] text-[#3d3428] shadow-[0_4px_14px_rgba(61,52,40,0.12)]"
                  : "text-white/92 hover:bg-white/15 hover:text-white",
              )}
            >
              <span className="flex min-w-0 items-center gap-3">
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0 transition-colors duration-200",
                    isLeafActive ? "text-[#c9a227]" : "text-white/95 group-hover:text-white",
                  )}
                />
                <span className={labelClass(collapsed)}>{item.label}</span>
              </span>
            </Link>
          )}

          {isExpanded && hasChildren ? (
            <div className={cn("space-y-0.5 border-l border-white/25 pl-3", depth === 0 ? "ml-4 sm:ml-5" : "ml-3")}>
              {renderItems(item.children!, depth + 1)}
            </div>
          ) : null}
        </div>
      );
    });

  return (
    <aside className="flex h-full w-full flex-col overflow-hidden rounded-[1.25rem] border border-[#d4b84a]/70 bg-gradient-to-b from-[#d4b84a] via-[#c9a227] to-[#a68b2e] shadow-[0_12px_36px_rgba(166,139,46,0.22)] transition-all duration-200 ease-out">
      <div className="flex items-center justify-between gap-2 px-3.5 py-4 sm:px-4">
        {!collapsed ? (
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/95 p-0.5 shadow-sm">
              <AppLogo size={32} className="h-8 w-8" priority />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[0.9375rem] font-semibold tracking-tight text-white">AJ Academy</p>
              <p className="truncate text-[0.625rem] font-medium uppercase tracking-[0.12em] text-white/70">
                Internal OS
              </p>
            </div>
          </div>
        ) : (
          <span className="mx-auto inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl bg-white/95 p-0.5 shadow-sm">
            <AppLogo size={32} className="h-8 w-8" priority />
          </span>
        )}
        {onToggleCollapse ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden rounded-xl p-2 text-white/90 transition-colors duration-200 hover:bg-white/20 hover:text-white lg:inline-flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        ) : null}
      </div>

      {!collapsed ? (
        <div className="px-2.5 pb-3 sm:px-3">
          <label className="flex items-center gap-2 rounded-xl border border-white/25 bg-white/15 px-3">
            <Search className="h-4 w-4 shrink-0 text-white/90" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search pages"
              aria-label="Search pages"
              className="h-10 w-full bg-transparent text-sm text-white outline-none placeholder:text-white/70"
            />
          </label>
        </div>
      ) : null}

      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-2.5 pb-4 sm:px-3">
        {searching ? (
          filteredHits.length ? (
            filteredHits.map((hit) => {
              const active = isNavLinkActive(hit.item.href, pathNorm, activeTab);
              const Icon = getIcon(hit.item.label);
              return (
                <Link
                  key={`${hit.trail.join("/")}/${hit.item.label}::${hit.item.href}`}
                  href={toLinkHref(hit.item.href)}
                  onClick={() => {
                    setQuery("");
                    onNavigate?.();
                  }}
                  className={cn(
                    "flex min-h-11 items-start gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 ease-out",
                    active
                      ? "bg-[#fffdf8] text-[#3d3428] shadow-[0_4px_14px_rgba(61,52,40,0.12)]"
                      : "text-white/92 hover:bg-white/15 hover:text-white",
                  )}
                >
                  <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", active ? "text-[#c9a227]" : "text-white/95")} />
                  <span className="min-w-0">
                    <span className="block whitespace-normal break-words leading-snug">{hit.item.label}</span>
                    {hit.trail.length ? (
                      <span className={cn("mt-0.5 block text-[11px] font-medium", active ? "text-[#6b5d4d]" : "text-white/70")}>
                        {hit.trail.join(" · ")}
                      </span>
                    ) : null}
                  </span>
                </Link>
              );
            })
          ) : (
            <p className="rounded-xl bg-white/15 px-3 py-3 text-sm text-white">No pages found</p>
          )
        ) : (
          renderItems(uniqueItems, 0)
        )}
      </nav>
    </aside>
  );
});
