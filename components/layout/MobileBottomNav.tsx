"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  Brain,
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  LifeBuoy,
  ListTodo,
  LogOut,
  Microscope,
  NotebookPen,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { useRouteIntent } from "@/lib/motion";
import { useAuth } from "@/providers/AuthProvider";
import { useLanguage, type Language } from "@/providers/LanguageProvider";
import { useCockpitStore } from "@/store/useCockpitStore";
import { useCockpitUi } from "@/store/useCockpitUi";
import { t } from "@/lib/translations";
import { tCockpit } from "@/lib/translations/cockpit";
import { STUDY_GROUPS_ENABLED } from "@/lib/features";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/Avatar";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/Dialog";
import { InstallAppSheetEntry } from "@/components/pwa/InstallAppEntry";
import { UnifiedLanguageSwitch } from "./cockpit/UnifiedLanguageSwitch";
import { THEME_MODE_ICONS, THEME_MODE_LABELS, useThemeMode, type ThemeMode } from "./cockpit/ThemeModeSwitcher";

// Short, one-word labels: six of them share ~375px, so "MedArt Assistant"
// or "Espace Étude" would wrap or truncate under the icon.
const TAB_LABELS = {
  home: { fr: "Accueil", en: "Home" },
  assistant: { fr: "Copilot", en: "Copilot" },
  study: { fr: "Réviser", en: "Review" },
  notes: { fr: "Notes", en: "Notes" },
  atlas: { fr: "Atlas", en: "Atlas" },
  more: { fr: "Profil", en: "Profile" },
} satisfies Record<string, Record<Language, string>>;

interface Tab {
  href: string;
  key: keyof typeof TAB_LABELS;
  icon: LucideIcon;
  isActive: (pathname: string) => boolean;
  /** Glowing dot on the icon, like the desktop sidebar's NEW pill. */
  badge?: "new";
}

// The 4 places a student goes every day, plus the Atlas Zoom, get a permanent
// thumb target. Every other destination lives in the Menu sheet — native
// iOS/Android bars stay this short for the same reason.
const TABS: Tab[] = [
  {
    href: "/dashboard",
    key: "home",
    icon: LayoutDashboard,
    isActive: (p) => p === "/dashboard" || p.startsWith("/dashboard/module/") || p.startsWith("/dashboard/workspace/"),
  },
  { href: "/dashboard/assistant", key: "assistant", icon: Sparkles, isActive: (p) => p === "/dashboard/assistant" },
  { href: "/dashboard/study", key: "study", icon: Brain, isActive: (p) => p === "/dashboard/study" },
  { href: "/dashboard/notes", key: "notes", icon: NotebookPen, isActive: (p) => p.startsWith("/dashboard/notes") },
  { href: "/dashboard/atlas", key: "atlas", icon: Microscope, isActive: (p) => p.startsWith("/dashboard/atlas"), badge: "new" },
];

const MENU_ROUTES = ["/dashboard/billing", "/dashboard/settings", "/dashboard/todo", "/dashboard/groups"];

const MENU_ITEMS: { href: string; icon: LucideIcon; labelKey: Parameters<typeof tCockpit>[0]; tint: string }[] = [
  { href: "/dashboard/todo", icon: ListTodo, labelKey: "navTodo", tint: "from-cyan-500 to-sky-500" },
  ...(STUDY_GROUPS_ENABLED ? [{ href: "/dashboard/groups", icon: Users, labelKey: "navGroups" as const, tint: "from-blue-500 to-indigo-500" }] : []),
  { href: "/dashboard/billing", icon: CreditCard, labelKey: "navBilling", tint: "from-emerald-500 to-teal-500" },
  { href: "/dashboard/settings", icon: Settings, labelKey: "navSettings", tint: "from-slate-500 to-slate-600" },
];

/**
 * The student's face for the account tab and the sheet header. Any active
 * paid plan wraps it in the neon halo (.avatar-halo, app/globals.css). With a
 * photo, the initial waits a beat before showing, so a cached photo appears
 * directly instead of popping in over the letter.
 */
function StudentAvatar({ className, fallbackClassName, ringClassName }: { className: string; fallbackClassName?: string; ringClassName?: string }) {
  const { profile } = useAuth();
  const paidActive = useCockpitStore((state) => state.overview?.plan?.paidActive ?? false);
  const initial = (profile?.fullName ?? "").trim().charAt(0).toUpperCase() || "E";
  return (
    <span className={cn("relative flex shrink-0 rounded-full", paidActive ? "avatar-halo" : ringClassName)}>
      <Avatar className={className}>
        {profile?.avatarUrl && <AvatarImage src={profile.avatarUrl} alt="" />}
        <AvatarFallback delayMs={profile?.avatarUrl ? 600 : undefined} className={fallbackClassName}>
          {initial}
        </AvatarFallback>
      </Avatar>
    </span>
  );
}

/** Account + secondary destinations + appearance, as a bottom sheet: every row is a full-width 56px target in the thumb zone. */
function MenuSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const { language } = useLanguage();
  const themeMode = useThemeMode();
  const plan = useCockpitStore((state) => state.overview?.plan ?? null);
  const openSupport = useCockpitUi((state) => state.openSupport);

  async function handleSignOut() {
    onOpenChange(false);
    await signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-0 sm:p-0">
        <div className="px-4 pb-3 pr-12 pt-7">
          <div className="flex items-center gap-3">
            <StudentAvatar className="h-12 w-12" />
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-base font-bold">{profile?.fullName || "Étudiant(e)"}</DialogTitle>
              <DialogDescription className="mt-0 truncate text-xs">
                {plan ? plan.label : profile?.email}
              </DialogDescription>
            </div>
          </div>
        </div>

        <nav className="px-2" aria-label={TAB_LABELS.more[language]}>
          {/* « Installer l'application » first: the sheet closes, the guide opens (components/pwa/InstallAppEntry.tsx). */}
          <InstallAppSheetEntry onOpen={() => onOpenChange(false)} />
          {MENU_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                onClick={() => onOpenChange(false)}
                className="press-feedback flex min-h-14 items-center gap-3 rounded-2xl px-2 text-[15px] font-semibold text-foreground active:bg-accent"
              >
                <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm", item.tint)}>
                  <Icon className="h-5 w-5" />
                </span>
                <span className="flex-1">{tCockpit(item.labelKey, language)}</span>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => {
              haptic();
              onOpenChange(false);
              openSupport();
            }}
            className="press-feedback flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 text-left text-[15px] font-semibold text-foreground active:bg-accent"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-sm">
              <LifeBuoy className="h-5 w-5" />
            </span>
            <span className="flex-1">{tCockpit("navSupport", language)}</span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        </nav>

        <div className="mx-4 my-2 h-px bg-border" />

        <div className="space-y-3 px-4 py-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-muted-foreground">{language === "fr" ? "Langue" : "Language"}</span>
            <UnifiedLanguageSwitch />
          </div>
          <div role="radiogroup" aria-label={language === "fr" ? "Apparence" : "Appearance"} className="grid grid-cols-3 gap-2">
            {(Object.keys(THEME_MODE_LABELS) as ThemeMode[]).map((mode) => {
              const ModeIcon = THEME_MODE_ICONS[mode];
              const active = themeMode.current === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={(event) => themeMode.select(mode, event.currentTarget)}
                  className={cn(
                    "press-feedback flex h-14 flex-col items-center justify-center gap-1 rounded-2xl border text-xs font-semibold",
                    active
                      ? "border-primary-500 bg-primary-500/10 text-primary-700 dark:text-primary-300"
                      : "border-border text-muted-foreground"
                  )}
                >
                  <ModeIcon className={cn("h-4 w-4", mode === "night" && "text-amber-500")} />
                  {THEME_MODE_LABELS[mode][language]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-2 pb-3 pt-1">
          <button
            type="button"
            onClick={handleSignOut}
            className="press-feedback flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 text-[15px] font-semibold text-rose-600 active:bg-rose-500/10 dark:text-rose-400"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10">
              <LogOut className="h-5 w-5" />
            </span>
            {t("signOut", language)}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Native-app-style bottom tab bar (< lg; Sidebar.tsx is desktop-only).
 * Floating glass pill offset above the iOS home indicator by the safe area;
 * each tab is a full flex-1 column at least 56px tall. The last slot is the
 * student's own avatar: it opens the account sheet (bottom sheet) instead of
 * a tiny dropdown anchored to the screen edge.
 *
 * One highlight pill for the whole bar (.dock-indicator, app/globals.css)
 * glides to the tapped tab on a spring — on the tap itself: the route intent
 * (lib/motion.ts) names the destination before its page has loaded. A CSS
 * transition, so the glide keeps its frame rate while the new page mounts.
 */
export function MobileBottomNav({ hidden = false }: { hidden?: boolean }) {
  const pathname = usePathname();
  const intent = useRouteIntent();
  const { language } = useLanguage();
  const { isAdmin } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  // Navigating away (from the sheet or the browser) always closes it.
  useEffect(() => setMenuOpen(false), [pathname]);

  // Where the student is going lights up now; where they are stays the page's aria-current.
  const shownPathname = intent?.pathname ?? pathname;
  const isMenuActive = MENU_ROUTES.some((p) => shownPathname.startsWith(p));
  // The « Admin » tab (before Profil) exists only when the server said this account is an admin (useAuth().isAdmin).
  const adminSlot = isAdmin ? 1 : 0;
  const isAdminActive = isAdmin && shownPathname.startsWith("/admin");
  const highlightIndex = menuOpen || isMenuActive ? TABS.length + adminSlot : isAdminActive ? TABS.length : TABS.findIndex((tab) => tab.isActive(shownPathname));

  return (
    <>
      <nav
        aria-hidden={hidden}
        aria-label="Navigation"
        className={cn(
          "glass-chrome shadow-glass dark:shadow-glass-dark fixed inset-x-3 bottom-3 z-40 flex items-stretch justify-around rounded-[1.75rem] px-1 lg:hidden",
          // Slides away and back on every device, calm motion included (app/globals.css).
          "transition-[transform,opacity] duration-300 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)]",
          hidden ? "pointer-events-none translate-y-[calc(100%+4rem)] opacity-0" : "translate-y-0 opacity-100"
        )}
        // A floating pill takes the safe area as its OFFSET, not as internal
        // padding (which would stretch the pill itself by ~34px under the
        // home indicator). Height and offset are the --dock-* tokens
        // (app/globals.css) the shell's bottom clearance is computed from.
        style={{
          bottom: "var(--dock-offset)",
          left: "max(0.75rem, env(safe-area-inset-left))",
          right: "max(0.75rem, env(safe-area-inset-right))",
        }}
      >
        <span
          aria-hidden
          className="dock-indicator"
          data-visible={highlightIndex >= 0}
          style={{ "--dock-index": Math.max(0, highlightIndex), "--dock-count": TABS.length + 1 + adminSlot } as CSSProperties}
        >
          <span className="absolute inset-1 rounded-[1.4rem] bg-primary-500/15 dark:bg-primary-400/15" />
        </span>
        {TABS.map((tab, index) => (
          <TabButton
            key={tab.href}
            icon={tab.badge ? undefined : tab.icon}
            visual={tab.badge ? <NewDotIcon icon={tab.icon} active={index === highlightIndex} /> : undefined}
            label={TAB_LABELS[tab.key][language]}
            active={index === highlightIndex}
            current={tab.isActive(pathname)}
            href={tab.href}
            tourTarget={tab.key === "assistant" ? "chat" : undefined}
          />
        ))}
        {isAdmin ? <TabButton icon={ShieldCheck} label="Admin" active={isAdminActive} href="/admin" /> : null}
        <TabButton
          visual={
            <StudentAvatar
              className="h-[26px] w-[26px]"
              fallbackClassName="text-[11px]"
              ringClassName={cn("ring-1", isMenuActive || menuOpen ? "ring-primary-500/70" : "ring-border")}
            />
          }
          label={TAB_LABELS.more[language]}
          active={isMenuActive || menuOpen}
          onClick={() => {
            haptic();
            setMenuOpen(true);
          }}
        />
      </nav>
      <MenuSheet open={menuOpen} onOpenChange={setMenuOpen} />
    </>
  );
}

/** A tab icon carrying the "new" dot — drawn through TabButton's `visual` slot, so the active lift still applies. */
function NewDotIcon({ icon: Icon, active }: { icon: LucideIcon; active: boolean }) {
  return (
    <span className="relative flex">
      <Icon
        className={cn("h-[22px] w-[22px] transition-colors duration-300", active ? "text-primary-600 dark:text-primary-300" : "text-muted-foreground")}
        strokeWidth={active ? 2.4 : 2}
      />
      <span aria-hidden className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.9)] ring-2 ring-white dark:ring-slate-900" />
    </span>
  );
}

function TabButton({
  icon: Icon,
  visual,
  label,
  active,
  current = false,
  href,
  onClick,
  tourTarget,
}: {
  icon?: LucideIcon;
  /** Drawn instead of an icon (the account tab's avatar). */
  visual?: ReactNode;
  label: string;
  /** Highlighted — the tab the student is on, or just tapped. */
  active: boolean;
  /** The page actually on screen (aria-current). */
  current?: boolean;
  href?: string;
  onClick?: () => void;
  /** Onboarding tour anchor (data-tour) on phones. */
  tourTarget?: string;
}) {
  const className =
    "relative flex min-h-[var(--dock-height)] flex-1 flex-col items-center justify-center gap-1 rounded-3xl py-2 text-[11px] font-medium transition-transform duration-150 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
  const inner = (
    <>
      {visual ? (
        <span className="dock-tab-icon relative z-10 flex h-[22px] items-center">{visual}</span>
      ) : (
        Icon && (
          <Icon
            className={cn("dock-tab-icon relative z-10 h-[22px] w-[22px]", active ? "text-primary-600 dark:text-primary-300" : "text-muted-foreground")}
            strokeWidth={active ? 2.4 : 2}
          />
        )
      )}
      <span className={cn("relative z-10 leading-none transition-colors duration-300", active ? "font-bold text-primary-700 dark:text-primary-300" : "text-muted-foreground")}>{label}</span>
    </>
  );
  if (href) {
    return (
      <Link href={href} prefetch aria-current={current ? "page" : undefined} onClick={() => haptic(6)} data-active={active} data-tour={tourTarget} className={className}>
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} aria-haspopup="dialog" data-active={active} className={className}>
      {inner}
    </button>
  );
}
