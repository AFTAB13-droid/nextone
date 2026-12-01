import React from "react";
import { PersistentPortalLayout } from "@/components/layout/PortalContext";

export default function ManagerLayout({ children }: { children: React.ReactNode }) {
  return <PersistentPortalLayout>{children}</PersistentPortalLayout>;
}
