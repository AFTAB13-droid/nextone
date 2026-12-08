"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import PortalShell from "@/components/layout/PortalShell";
import { ChatWorkspace } from "@/components/chat/ChatWorkspace";
import { PageShellSkeleton } from "@/components/ui/Skeleton";
import { getCachedUser, setCachedUser } from "@/lib/clientCache";
import { AuthSession } from "@/lib/types";

function EmployeeChatInner() {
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
      subtitle="Real-time messaging, group channels, voice notes, and approval requests"
    >
      <ChatWorkspace currentUser={currentUser} initialConversationId={initialConversationId} />
    </PortalShell>
  );
}

export default function EmployeeChatPage() {
  return (
    <Suspense fallback={<PageShellSkeleton />}>
      <EmployeeChatInner />
    </Suspense>
  );
}
