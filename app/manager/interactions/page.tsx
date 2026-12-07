"use client";

import React, { useState, useEffect } from "react";
import PortalShell from "@/components/layout/PortalShell";
import { InteractionHub } from "@/components/interactions/InteractionHub";
import { PageShellSkeleton } from "@/components/ui/Skeleton";
import { getCachedUser, setCachedUser } from "@/lib/clientCache";
import { AuthSession } from "@/lib/types";

export default function ManagerInteractionsPage() {
  const [currentUser, setCurrentUser] = useState<AuthSession | null>(() => getCachedUser());

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((d) => {
        if (d.user) {
          setCurrentUser(d.user);
          setCachedUser(d.user);
        }
      })
      .catch(console.error);
  }, []);

  if (!currentUser) {
    return <PageShellSkeleton />;
  }

  return (
    <PortalShell
      user={currentUser}
      title="Team Interactions & Broadcasts"
      subtitle="Broadcast directives to your entire team or send personal messages with media attachments"
    >
      <InteractionHub currentUser={currentUser} />
    </PortalShell>
  );
}
