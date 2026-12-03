"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { AuthSession } from "@/lib/types";
import { fastFetch } from "@/lib/fastFetch";
import Sidebar from "./Sidebar";
import Header from "./Header";
import OfflineScreen from "@/components/ui/OfflineScreen";
import AmbientTracker from "@/components/telemetry/AmbientTracker";
import ElectronBridge from "@/components/telemetry/ElectronBridge";
import DesktopWakeBanner from "@/components/telemetry/DesktopWakeBanner";
import PushNotificationBanner from "@/components/notifications/PushNotificationBanner";
import InAppToastContainer from "@/components/notifications/InAppToastContainer";
import FirstLoginWelcomeModal from "@/components/onboarding/FirstLoginWelcomeModal";
import PageSkeleton from "@/components/ui/PageSkeleton";

interface PortalContextValue {
  isInsideLayout: boolean;
  user: AuthSession | null;
  setHeaderMeta: (title: string, subtitle?: string) => void;
}

const PortalContext = createContext<PortalContextValue>({
  isInsideLayout: false,
  user: null,
  setHeaderMeta: () => {},
});

export function usePortalContext() {
  return useContext(PortalContext);
}

export function PersistentPortalLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthSession | null>(null);
  const [title, setTitle] = useState<string>("Workspace");
  const [subtitle, setSubtitle] = useState<string | undefined>(undefined);

  useEffect(() => {
    fastFetch<{ user: AuthSession }>("/api/auth/me", {
      ttlMs: 60 * 1000,
      onRevalidate: (fresh) => {
        if (fresh?.user) setUser(fresh.user);
      },
    }).then((data) => {
      if (data?.user) {
        setUser(data.user);
      } else {
        router.replace("/login");
      }
    });

    const handleProfileUpdated = (e: Event) => {
      const custom = e as CustomEvent;
      if (custom.detail) {
        setUser((prev) => (prev ? { ...prev, ...custom.detail } : custom.detail));
      } else {
        fastFetch<{ user: AuthSession }>("/api/auth/me", { forceRefresh: true }).then((d) => {
          if (d?.user) setUser(d.user);
        });
      }
    };

    window.addEventListener("profile-updated", handleProfileUpdated);
    return () => window.removeEventListener("profile-updated", handleProfileUpdated);
  }, []);

  const setHeaderMeta = useCallback((newTitle: string, newSubtitle?: string) => {
    setTitle(newTitle);
    setSubtitle(newSubtitle);
  }, []);

  if (!user) {
    return (
      <div className="flex h-screen overflow-hidden bg-portal-pattern p-6">
        <PageSkeleton cards={4} rows={5} />
      </div>
    );
  }

  return (
    <PortalContext.Provider value={{ isInsideLayout: true, user, setHeaderMeta }}>
      <div className="flex h-screen overflow-hidden bg-portal-pattern font-sans text-slate-800 antialiased selection:bg-indigo-500 selection:text-white">
        <FirstLoginWelcomeModal user={user} />
        <InAppToastContainer />
        <OfflineScreen />
        <AmbientTracker user={user} />
        <ElectronBridge user={user} />
        <DesktopWakeBanner />

        {/* Persistent Sidebar — never remounts across route navigation */}
        <Sidebar role={user.role} user={user} />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0 h-screen overflow-y-auto">
          <Header user={user} title={title} subtitle={subtitle} />
          <PushNotificationBanner />
          <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 w-full">{children}</main>
        </div>
      </div>
    </PortalContext.Provider>
  );
}
