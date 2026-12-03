"use client";

import React, { useState, useEffect } from "react";
import PortalShell from "@/components/layout/PortalShell";
import PageSkeleton from "@/components/ui/PageSkeleton";
import { fastFetch } from "@/lib/fastFetch";
import ProductivityView from "@/components/productivity/ProductivityView";
import { AuthSession } from "@/lib/types";

export default function EmployeeProductivityPage() {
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
      title="Personal Notes & To-dos"
      subtitle="Strictly private scratchpad for your daily personal tasks, snippets, and private reminders"
    >
      <ProductivityView currentUser={currentUser} />
    </PortalShell>
  );
}
