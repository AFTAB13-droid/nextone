"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import PortalShell from "@/components/layout/PortalShell";
import { ChatWorkspace } from "@/components/chat/ChatWorkspace";
import { PageShellSkeleton } from "@/components/ui/Skeleton";
import { getCachedUser, setCachedUser } from "@/lib/clientCache";
import { AuthSession } from "@/lib/types";

function ManagerChatInner() {
  const searchParams = useSearchParams();
  const initialConversationId = searchParams.get("c");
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
      title="Team Chat"
      subtitle="Real-time messaging, cross-team groups, voice notes, approvals, and task discussions"
    >
      <ChatWorkspace currentUser={currentUser} initialConversationId={initialConversationId} />
    </PortalShell>
  );
}

export default function ManagerChatPage() {
  return (
    <Suspense fallback={<PageShellSkeleton />}>
      <ManagerChatInner />
    </Suspense>
  );
}
