import React from "react";
import { PersistentPortalLayout } from "@/components/layout/PortalContext";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <PersistentPortalLayout>{children}</PersistentPortalLayout>;
}
