"use client";

import React, { useEffect } from "react";
import Sidebar from "./Sidebar";
import Header from "./Header";
import { AuthSession } from "@/lib/types";
import OfflineScreen from "@/components/ui/OfflineScreen";
import AmbientTracker from "@/components/telemetry/AmbientTracker";
import ElectronBridge from "@/components/telemetry/ElectronBridge";
import DesktopWakeBanner from "@/components/telemetry/DesktopWakeBanner";
import PushNotificationBanner from "@/components/notifications/PushNotificationBanner";
import InAppToastContainer from "@/components/notifications/InAppToastContainer";
import FirstLoginWelcomeModal from "@/components/onboarding/FirstLoginWelcomeModal";
import { usePortalContext } from "./PortalContext";

interface PortalShellProps {
  user: AuthSession;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function PortalShell({ user, title, subtitle, children }: PortalShellProps) {
  const { isInsideLayout, setHeaderMeta } = usePortalContext();

  useEffect(() => {
    if (isInsideLayout) {
      setHeaderMeta(title, subtitle);
    }
  }, [isInsideLayout, title, subtitle, setHeaderMeta]);

  // Inside /admin, /manager, or /employee persistent layout: Sidebar & Header stay mounted!
  if (isInsideLayout) {
    return <>{children}</>;
  }

  return (
    <div className="flex h-screen overflow-hidden bg-portal-pattern font-sans text-slate-800 antialiased selection:bg-indigo-500 selection:text-white">
      <FirstLoginWelcomeModal user={user} />
      <InAppToastContainer />
      <OfflineScreen />
      <AmbientTracker user={user} />
      <ElectronBridge user={user} />
      <DesktopWakeBanner />

      <Sidebar role={user.role} user={user} />

      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-y-auto">
        <Header user={user} title={title} subtitle={subtitle} />
        <PushNotificationBanner />
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 w-full">
          {children}
        </main>
      </div>
    </div>
  );
}

export default PortalShell;
