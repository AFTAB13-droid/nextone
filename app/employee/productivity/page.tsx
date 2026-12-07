"use client";

import React, { useState, useEffect } from "react";
import PortalShell from "@/components/layout/PortalShell";
import { PageShellSkeleton } from "@/components/ui/Skeleton";
import { getCachedUser, setCachedUser } from "@/lib/clientCache";
import ProductivityView from "@/components/productivity/ProductivityView";
import { AuthSession } from "@/lib/types";

export default function EmployeeProductivityPage() {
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
      title="Personal Notes & To-dos"
      subtitle="Strictly private scratchpad for your daily personal tasks, snippets, and private reminders"
    >
      <ProductivityView currentUser={currentUser} />
    </PortalShell>
  );
}
