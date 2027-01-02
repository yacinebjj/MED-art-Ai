import { AuthProvider } from "@/providers/AuthProvider";
import { PomodoroAuthSync } from "@/providers/PomodoroAuthSync";
import { PomodoroAnnouncer } from "@/providers/PomodoroAnnouncer";
// Its own light module: importing it from AiLanguageSelect shipped Radix Select to every dashboard page.
import { LanguageStoreHydrator } from "@/components/course/workspace/LanguageStoreHydrator";
// "Which language?" before every AI generation (lib/generation-language-gate.ts) — its dialog is a lazy chunk.
import { GenerationLanguageHost } from "@/components/ai/GenerationLanguageHost";
import { ChunkErrorRecovery } from "@/components/pwa/ChunkErrorRecovery";
import { PaywallProvider } from "@/components/billing/PaywallProvider";
import { DeviceGuard } from "@/components/security/DeviceGuard";
import { OnboardingProvider } from "@/lib/onboarding/onboarding-context";
import { TourHost } from "@/components/onboarding/TourHost";
import { CopilotReplyNotifier } from "@/components/assistant/CopilotReplyNotifier";
import { SupportHost } from "@/components/support/SupportHost";
import { OutboxSync } from "@/providers/OutboxSync";
import { RouteMotionProvider } from "@/providers/RouteMotionProvider";
import { RouteProgress } from "@/components/layout/RouteProgress";
import { AzkarMount } from "@/components/spiritual/AzkarMount";

/**
 * Root layout for everything under /dashboard/**. Deliberately minimal —
 * just the auth context every page needs. Visual chrome (Sidebar/Topbar)
 * lives in app/dashboard/(shell)/layout.tsx so full-screen workspaces
 * outside that group — app/dashboard/demo/[slug] — can render without it.
 */
export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthProvider>
      <RouteMotionProvider>
        <PomodoroAuthSync />
        <PomodoroAnnouncer />
        <OutboxSync />
        <LanguageStoreHydrator />
        <GenerationLanguageHost />
        <ChunkErrorRecovery />
        <RouteProgress />
        <PaywallProvider>
          <OnboardingProvider>
            {children}
            <TourHost />
            {/* The hourly verse or dhikr — it waits for tours, and holds tours back while it is on screen. */}
            <AzkarMount />
          </OnboardingProvider>
          {/* A Copilot answer that finished while the student was on another page. */}
          <CopilotReplyNotifier />
          {/* « Support & Avis »: opens over any page, the courses included. */}
          <SupportHost />
          <DeviceGuard />
        </PaywallProvider>
      </RouteMotionProvider>
    </AuthProvider>
  );
}
