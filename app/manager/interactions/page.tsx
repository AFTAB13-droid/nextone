"use client";

import React, { useState, useEffect } from "react";
import PortalShell from "@/components/layout/PortalShell";
import { InteractionHub } from "@/components/interactions/InteractionHub";
import PageSkeleton from "@/components/ui/PageSkeleton";
import { fastFetch } from "@/lib/fastFetch";
import { AuthSession } from "@/lib/types";

export default function ManagerInteractionsPage() {
  const [currentUser, setCurrentUser] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fastFetch<{ user: AuthSession }>("/api/auth/me", { ttlMs: 60000 })
      .then((d) => {
        if (d?.user) setCurrentUser(d.user);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !currentUser) {
    return <PageSkeleton cards={2} rows={5} />;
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
