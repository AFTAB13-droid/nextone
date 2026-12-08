"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Modal } from "@/components/ui/Modal";
import { IUser, UserRole } from "@/lib/types";
import { getUserAvatar } from "@/lib/avatarHelper";
import { RoleBadge } from "@/components/ui/Badge";
import { Search, Users, MessageSquarePlus, Check, Loader2 } from "lucide-react";
import Image from "next/image";

interface NewChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserId: string;
  currentUserRole: UserRole;
  onConversationCreated: (conv: any) => void;
}

export function NewChatModal({
  isOpen,
  onClose,
  currentUserId,
  currentUserRole,
  onConversationCreated,
}: NewChatModalProps) {
  const canCreateGroup = currentUserRole === "admin" || currentUserRole === "manager";
  const [mode, setMode] = useState<"direct" | "group">("direct");
  const [users, setUsers] = useState<IUser[]>([]);
  const [search, setSearch] = useState("");
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSearch("");
    setSelectedMemberIds([]);
    setGroupName("");
    setGroupDesc("");
    setMode("direct");

    setLoadingUsers(true);
    fetch("/api/users")
      .then((r) => r.json())
      .then((d) => {
        const list = (d.users || []).filter(
          (u: IUser) => u._id !== currentUserId && u.isActive !== false
        );
        setUsers(list);
      })
      .catch(() => setError("Failed to load organization directory"))
      .finally(() => setLoadingUsers(false));
  }, [isOpen, currentUserId]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.department && u.department.toLowerCase().includes(q)) ||
        u.role.toLowerCase().includes(q)
    );
  }, [users, search]);

  const handleStartDirect = async (targetUserId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/chat/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "direct", targetUserId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to start chat");
      onConversationCreated(data.conversation);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error starting chat");
    } finally {
      setSubmitting(false);
    }
  };

  const toggleMember = (uid: string) => {
    setSelectedMemberIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) {
      setError("Please enter a group name");
      return;
    }
    if (selectedMemberIds.length === 0) {
      setError("Select at least 1 member for the group");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/chat/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "group",
          name: groupName.trim(),
          description: groupDesc.trim(),
          memberIds: selectedMemberIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create group");
      onConversationCreated(data.conversation);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error creating group");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === "direct" ? "Start Direct Chat" : "Create Organization Group"}
      description={
        mode === "direct"
          ? "Message any Admin, Manager, or Employee across Nexton"
          : "Select any employees or managers from the entire organization"
      }
      maxWidth="lg"
    >
      <div className="space-y-4">
        {canCreateGroup && (
          <div className="flex bg-slate-100 p-1 rounded-2xl text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setMode("direct");
                setError(null);
              }}
              className={`flex-1 py-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
                mode === "direct" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600"
              }`}
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>Direct Message</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("group");
                setError(null);
              }}
              className={`flex-1 py-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
                mode === "group" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600"
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>New Group Chat</span>
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
            {error}
          </div>
        )}

        {mode === "group" && (
          <div className="space-y-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                Group Name *
              </label>
              <input
                type="text"
                placeholder="e.g., Q4 GST & Compliance Team"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                Description (Optional)
              </label>
              <input
                type="text"
                placeholder="Purpose of this group..."
                value={groupDesc}
                onChange={(e) => setGroupDesc(e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
              />
            </div>
          </div>
        )}

        {/* Search Users */}
        <div className="relative">
          <input
            type="text"
            placeholder="Search anyone by name, email, department, or role..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
          />
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
        </div>

        {/* User List */}
        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200/80 rounded-2xl bg-white">
          {loadingUsers ? (
            <div className="py-10 flex items-center justify-center text-xs text-slate-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              <span>Loading directory...</span>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">No users found.</div>
          ) : (
            filteredUsers.map((u) => {
              const isSelected = selectedMemberIds.includes(u._id);
              return (
                <button
                  key={u._id}
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    mode === "direct" ? handleStartDirect(u._id) : toggleMember(u._id)
                  }
                  className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                    isSelected ? "bg-indigo-50/70" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl overflow-hidden bg-slate-100 ring-1 ring-slate-200 shrink-0">
                      <Image
                        src={getUserAvatar(u)}
                        alt={u.name}
                        width={36}
                        height={36}
                        className="w-full h-full object-cover"
                        unoptimized
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900 truncate">{u.name}</span>
                        <RoleBadge role={u.role} />
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {u.designation || u.department || u.email}
                      </p>
                    </div>
                  </div>

                  {mode === "group" ? (
                    <span
                      className={`w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 ${
                        isSelected
                          ? "bg-indigo-600 border-indigo-600 text-white"
                          : "border-slate-300 bg-white"
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold text-indigo-600 shrink-0">
                      Message →
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {mode === "group" && (
          <div className="flex items-center justify-between pt-2">
            <span className="text-xs font-bold text-slate-500">
              {selectedMemberIds.length} member{selectedMemberIds.length === 1 ? "" : "s"} selected
            </span>
            <button
              type="button"
              onClick={handleCreateGroup}
              disabled={submitting || !groupName.trim() || selectedMemberIds.length === 0}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md shadow-indigo-600/20 disabled:opacity-50 transition-all"
            >
              {submitting ? "Creating..." : "Create Group"}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default NewChatModal;
