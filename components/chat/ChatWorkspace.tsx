"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Ably from "ably";
import { AuthSession, ITask } from "@/lib/types";
import { getUserAvatar } from "@/lib/avatarHelper";
import { RoleBadge } from "@/components/ui/Badge";
import { Skeleton } from "@/components/ui/Skeleton";
import NewChatModal from "@/components/chat/NewChatModal";
import TaskPickerModal from "@/components/chat/TaskPickerModal";
import {
  Send,
  Search,
  Plus,
  Paperclip,
  Mic,
  Square,
  Pin,
  Bookmark,
  Volume2,
  VolumeX,
  CheckCheck,
  Edit2,
  Trash2,
  Clock,
  Briefcase,
  FileText,
  CheckCircle2,
  XCircle,
  X,
  MoreVertical,
  Download,
  Users,
  MessageSquare,
  Sparkles,
  FileCheck2,
  CalendarClock,
  Loader2,
  CheckSquare,
  FolderOpen,
  Image as ImageIcon,
  Check,
  ExternalLink,
} from "lucide-react";
import Image from "next/image";

const MAX_FILE_BYTES = 300 * 1024 * 1024; // 300 MB

interface ChatWorkspaceProps {
  currentUser: AuthSession;
  initialConversationId?: string | null;
}

const getId = (val: any): string => {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (val._id) return val._id.toString();
  if (val.userId) return val.userId.toString();
  return val.toString();
};

const formatBytes = (bytes: number = 0): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const formatTime = (d?: string | Date): string => {
  if (!d) return "";
  return new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

export function ChatWorkspace({ currentUser, initialConversationId }: ChatWorkspaceProps) {
  const uid = currentUser.userId;

  // Conversations & Selection
  const [conversations, setConversations] = useState<any[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [activeConvId, setActiveConvId] = useState<string | null>(initialConversationId || null);
  const [convSearch, setConvSearch] = useState("");
  const [viewSavedOnly, setViewSavedOnly] = useState(false);
  const [savedMessages, setSavedMessages] = useState<any[]>([]);

  // Messages
  const [messages, setMessages] = useState<any[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [msgSearchOpen, setMsgSearchOpen] = useState(false);
  const [msgSearch, setMsgSearch] = useState("");

  // Composer
  const [text, setText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduledFor, setScheduledFor] = useState("");

  // Voice Recorder
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Request Composer Modal / Inline
  const [requestOpen, setRequestOpen] = useState(false);
  const [reqTitle, setReqTitle] = useState("");
  const [reqDesc, setReqDesc] = useState("");

  // Modals & Menus
  const [isNewChatOpen, setIsNewChatOpen] = useState(false);
  const [isTaskPickerOpen, setIsTaskPickerOpen] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [openMenuMsgId, setOpenMenuMsgId] = useState<string | null>(null);
  const [decisionReasonMap, setDecisionReasonMap] = useState<Record<string, string>>({});
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  // Multi-Select Delete & Media/Saved Drawer
  const [selectMode, setSelectMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState<string[]>([]);
  const [infoDrawerTab, setInfoDrawerTab] = useState<"saved" | "media" | "files" | null>(null);

  // Real-Time Ably + Auto-Fallback
  const [realtimeMode, setRealtimeMode] = useState<"ably" | "fallback">("fallback");
  const ablyRef = useRef<Ably.Realtime | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastSyncRef = useRef<string>(new Date().toISOString());

  const scrollToBottom = useCallback(() => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 40);
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/chat/conversations");
      if (res.ok) {
        const data = await res.json();
        setConversations(data.conversations || []);
        window.dispatchEvent(new Event("chat-unread-updated"));
      }
    } catch {
      // silent
    } finally {
      setLoadingConvs(false);
    }
  }, []);

  const markAsRead = useCallback(async (convId: string) => {
    setConversations((prev) =>
      prev.map((c) => {
        if (c._id !== convId) return c;
        return {
          ...c,
          participantStates: (c.participantStates || []).map((ps: any) =>
            getId(ps.userId) === uid ? { ...ps, unreadCount: 0 } : ps
          ),
        };
      })
    );
    window.dispatchEvent(new Event("chat-unread-updated"));
    fetch(`/api/chat/conversations/${convId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "read" }),
    }).catch(() => {});
  }, [uid]);

  const loadMessages = useCallback(
    async (convId: string, opts?: { silent?: boolean; search?: string }) => {
      if (!opts?.silent) setLoadingMsgs(true);
      try {
        let url = `/api/chat/messages?conversationId=${convId}`;
        if (opts?.search) url += `&search=${encodeURIComponent(opts.search)}`;
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json();
          setMessages(data.messages || []);
          lastSyncRef.current = new Date().toISOString();
          if (!opts?.search) {
            markAsRead(convId);
          }
          if (!opts?.silent) scrollToBottom();
        }
      } catch {
        // silent
      } finally {
        if (!opts?.silent) setLoadingMsgs(false);
      }
    },
    [markAsRead, scrollToBottom]
  );

  const loadSavedMessages = useCallback(async () => {
    try {
      const res = await fetch("/api/chat/messages?allBookmarked=true");
      if (res.ok) {
        const data = await res.json();
        setSavedMessages(data.messages || []);
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (viewSavedOnly) {
      loadSavedMessages();
    }
  }, [viewSavedOnly, loadSavedMessages]);

  useEffect(() => {
    if (activeConvId && !viewSavedOnly) {
      loadMessages(activeConvId, { search: msgSearch });
    }
  }, [activeConvId, viewSavedOnly, msgSearch, loadMessages]);

  // Initialize Ably Realtime with Automatic Fallback
  useEffect(() => {
    if (!uid || typeof window === "undefined") return;

    let mounted = true;
    const client = new Ably.Realtime({
      authUrl: "/api/chat/ably-token",
      autoConnect: true,
    });
    ablyRef.current = client;

    client.connection.on((stateChange) => {
      if (!mounted) return;
      if (stateChange.current === "connected") {
        setRealtimeMode("ably");
      } else if (
        stateChange.current === "disconnected" ||
        stateChange.current === "suspended" ||
        stateChange.current === "failed" ||
        stateChange.current === "closed"
      ) {
        setRealtimeMode("fallback");
      }
    });

    const userChannel = client.channels.get(`user:${uid}`);
    userChannel.subscribe("inbox-update", () => {
      loadConversations();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("chat-unread-updated"));
      }
    });

    return () => {
      mounted = false;
      try {
        userChannel.unsubscribe();
        client.close();
      } catch {}
      ablyRef.current = null;
    };
  }, [uid, loadConversations]);

  // Subscribe to Active Conversation Channel (or Auto-Fallback Delta Sync)
  useEffect(() => {
    if (!activeConvId) return;

    const client = ablyRef.current;
    let channel: Ably.Types.RealtimeChannelCallbacks | null = null;

    if (client) {
      channel = client.channels.get(`chat:${activeConvId}`);

      channel.subscribe("new-message", (msg: Ably.Types.Message) => {
        const incoming = msg.data;
        if (!incoming?._id) return;
        setMessages((prev) => {
          if (prev.some((m) => m._id === incoming._id)) return prev;
          return [...prev, incoming];
        });
        scrollToBottom();
        if (getId(incoming.senderId) !== uid) {
          markAsRead(activeConvId);
        }
        loadConversations();
      });

      channel.subscribe("message-updated", (msg: Ably.Types.Message) => {
        const updated = msg.data;
        if (!updated?._id) return;
        setMessages((prev) => prev.map((m) => (m._id === updated._id ? updated : m)));
      });

      channel.subscribe("message-deleted", (msg: Ably.Types.Message) => {
        const { messageId, message } = msg.data || {};
        if (!messageId) return;
        setMessages((prev) =>
          prev.map((m) => (m._id === messageId ? message || { ...m, deletedForEveryone: true } : m))
        );
      });

      channel.subscribe("messages-bulk-deleted", (msg: Ably.Types.Message) => {
        const { messageIds } = msg.data || {};
        if (!Array.isArray(messageIds) || messageIds.length === 0) return;
        const idSet = new Set(messageIds);
        setMessages((prev) =>
          prev.map((m) =>
            idSet.has(m._id)
              ? { ...m, deletedForEveryone: true, text: "", media: undefined }
              : m
          )
        );
      });

      channel.subscribe("messages-read", (msg: Ably.Types.Message) => {
        const { readerId } = msg.data || {};
        if (!readerId) return;
        setMessages((prev) =>
          prev.map((m) => {
            const readList = m.readBy || [];
            if (readList.some((r: any) => getId(r) === readerId)) return m;
            return { ...m, readBy: [...readList, readerId] };
          })
        );
      });

      channel.subscribe("pin-updated", (msg: Ably.Types.Message) => {
        const { pinnedMessageIds } = msg.data || {};
        setConversations((prev) =>
          prev.map((c) => (c._id === activeConvId ? { ...c, pinnedMessageIds } : c))
        );
      });
    }

    // Automatic Fallback Poller (active only when Ably is not connected)
    const fallbackInterval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (ablyRef.current?.connection.state === "connected") return;
      loadMessages(activeConvId, { silent: true, search: msgSearch });
      loadConversations();
    }, 2800);

    return () => {
      clearInterval(fallbackInterval);
      if (channel) {
        try {
          channel.unsubscribe();
        } catch {}
      }
    };
  }, [activeConvId, uid, msgSearch, loadMessages, loadConversations, markAsRead, scrollToBottom]);

  const activeConv = useMemo(
    () => conversations.find((c) => c._id === activeConvId) || null,
    [conversations, activeConvId]
  );

  const getConvDisplay = (conv: any) => {
    if (conv.type === "group") {
      return {
        name: conv.name || "Group Chat",
        subtitle: `${conv.participantIds?.length || 0} members`,
        avatarUser: null,
        isOnline: false,
      };
    }
    const other = (conv.participantIds || []).find((p: any) => getId(p) !== uid);
    return {
      name: other?.name || "Team Member",
      subtitle: other?.designation || other?.role || "",
      avatarUser: other,
      isOnline: other?.currentStatus === "active",
    };
  };

  const getMyState = (conv: any) => {
    return (conv?.participantStates || []).find((ps: any) => getId(ps.userId) === uid) || {
      unreadCount: 0,
      isMuted: false,
    };
  };

  const filteredConversations = useMemo(() => {
    const q = convSearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => {
      const disp = getConvDisplay(c);
      return (
        disp.name.toLowerCase().includes(q) ||
        (c.lastMessage?.text && c.lastMessage.text.toLowerCase().includes(q))
      );
    });
  }, [conversations, convSearch, uid]);

  // Optimistic Send Helper
  const dispatchMessage = async (payload: {
    type: "text" | "media" | "voice" | "request" | "task_card";
    text?: string;
    media?: any;
    requestMeta?: { title: string; description: string };
    taskObj?: ITask;
  }) => {
    if (!activeConvId) return;
    const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const isScheduled = Boolean(scheduledFor);

    const optimisticMsg: any = {
      _id: tempId,
      conversationId: activeConvId,
      senderId: {
        _id: uid,
        name: currentUser.name,
        role: currentUser.role,
        avatar: currentUser.avatar,
      },
      type: payload.type,
      text: payload.text || "",
      media: payload.media,
      readBy: [uid],
      bookmarkedBy: [],
      isEdited: false,
      deletedForEveryone: false,
      scheduledFor: isScheduled ? scheduledFor : null,
      isDispatched: !isScheduled,
      createdAt: new Date().toISOString(),
      requestMeta: payload.requestMeta
        ? {
            ...payload.requestMeta,
            approverRole: currentUser.role === "manager" ? "admin" : "manager",
            status: "pending",
          }
        : undefined,
      taskRef: payload.taskObj
        ? {
            taskId: payload.taskObj._id,
            taskCode: payload.taskObj.taskId || `#${payload.taskObj._id.slice(-6)}`,
            title: payload.taskObj.title,
            status: payload.taskObj.status,
            priority: payload.taskObj.priority,
            dueDate: payload.taskObj.dueDate,
            progressPercentage: payload.taskObj.progressPercentage || 0,
          }
        : undefined,
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    scrollToBottom();

    const scheduleToSend = scheduledFor || undefined;
    if (isScheduled) {
      setScheduledFor("");
      setScheduleOpen(false);
    }

    try {
      const res = await fetch("/api/chat/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: activeConvId,
          type: payload.type,
          text: payload.text,
          media: payload.media,
          requestMeta: payload.requestMeta,
          taskId: payload.taskObj?._id,
          scheduledFor: scheduleToSend,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send");

      setMessages((prev) => {
        const replaced = prev.map((m) => (m._id === tempId ? data.message : m));
        // Deduplicate in case Ably event arrived first
        const seen = new Set<string>();
        return replaced.filter((m) => {
          if (seen.has(m._id)) return false;
          seen.add(m._id);
          return true;
        });
      });
      loadConversations();
    } catch (err: unknown) {
      setMessages((prev) => prev.filter((m) => m._id !== tempId));
      setUploadError(err instanceof Error ? err.message : "Failed to send message");
      setTimeout(() => setUploadError(null), 5000);
    }
  };

  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !activeConvId) return;
    setText("");
    await dispatchMessage({ type: "text", text: trimmed });
  };

  // Cloudflare R2 Direct Upload (Enforces 300 MB limit)
  const uploadFileToR2 = async (file: File, forceKind?: "voice") => {
    setUploadError(null);
    if (file.size > MAX_FILE_BYTES) {
      setUploadError(
        `File "${file.name}" (${formatBytes(file.size)}) exceeds the 300 MB limit and cannot be sent.`
      );
      return;
    }

    setUploading(true);
    try {
      const signRes = await fetch("/api/chat/upload-sign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          sizeBytes: file.size,
        }),
      });
      const signData = await signRes.json();
      if (!signRes.ok) throw new Error(signData.error || "Upload authorization failed");

      const putRes = await fetch(signData.uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
        },
        body: file,
      });
      if (!putRes.ok) {
        throw new Error("Cloudflare R2 upload failed. Check bucket CORS settings.");
      }

      const kind: "image" | "pdf" | "voice" | "file" = forceKind
        ? "voice"
        : file.type.startsWith("image/")
        ? "image"
        : file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
        ? "pdf"
        : "file";

      await dispatchMessage({
        type: kind === "voice" ? "voice" : "media",
        text: text.trim(),
        media: {
          url: signData.publicUrl,
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          sizeBytes: file.size,
          kind,
        },
      });
      setText("");
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : "Upload error");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Voice Note Recording
  const startVoiceRecording = async () => {
    setUploadError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size > 500) {
          const file = new File([blob], `voice_note_${Date.now()}.webm`, {
            type: blob.type || "audio/webm",
          });
          await uploadFileToR2(file, "voice");
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setUploadError("Microphone access denied or unavailable");
    }
  };

  const stopVoiceRecording = () => {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
    setRecordSeconds(0);
  };

  // Message Actions (Optimistic)
  const handleSaveEdit = async (msgId: string) => {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    const prevMsgs = messages;
    setMessages((prev) =>
      prev.map((m) => (m._id === msgId ? { ...m, text: trimmed, isEdited: true } : m))
    );
    setEditingMsgId(null);

    try {
      const res = await fetch(`/api/chat/messages/${msgId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "edit", text: trimmed }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setMessages(prevMsgs);
    }
  };

  const handleDelete = async (msgId: string, mode: "me" | "everyone") => {
    setOpenMenuMsgId(null);
    const prevMsgs = messages;
    if (mode === "me") {
      setMessages((prev) => prev.filter((m) => m._id !== msgId));
    } else {
      setMessages((prev) =>
        prev.map((m) =>
          m._id === msgId ? { ...m, deletedForEveryone: true, text: "", media: undefined } : m
        )
      );
    }
    try {
      const res = await fetch(`/api/chat/messages/${msgId}?mode=${mode}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
    } catch {
      setMessages(prevMsgs);
    }
  };

  const toggleSelectMsg = (msgId: string) => {
    setSelectedMsgIds((prev) =>
      prev.includes(msgId) ? prev.filter((id) => id !== msgId) : [...prev, msgId]
    );
  };

  const handleBulkDelete = async (mode: "me" | "everyone") => {
    if (selectedMsgIds.length === 0) return;
    const prevMsgs = messages;
    const idSet = new Set(selectedMsgIds);

    if (mode === "me") {
      setMessages((prev) => prev.filter((m) => !idSet.has(m._id)));
    } else {
      setMessages((prev) =>
        prev.map((m) => {
          if (!idSet.has(m._id)) return m;
          const canDel = getId(m.senderId) === uid || currentUser.role === "admin";
          return canDel
            ? { ...m, deletedForEveryone: true, text: "", media: undefined }
            : m;
        })
      );
    }

    const idsToDelete = [...selectedMsgIds];
    setSelectMode(false);
    setSelectedMsgIds([]);

    try {
      const res = await fetch("/api/chat/messages/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageIds: idsToDelete, mode }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setMessages(prevMsgs);
    }
  };

  const handleTogglePin = async (msgId: string) => {
    setOpenMenuMsgId(null);
    try {
      const res = await fetch(`/api/chat/messages/${msgId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pin" }),
      });
      if (res.ok) {
        const data = await res.json();
        setConversations((prev) =>
          prev.map((c) =>
            c._id === activeConvId ? { ...c, pinnedMessageIds: data.pinnedMessageIds } : c
          )
        );
      }
    } catch {}
  };

  const handleToggleBookmark = async (msgId: string) => {
    setOpenMenuMsgId(null);
    setMessages((prev) =>
      prev.map((m) => {
        if (m._id !== msgId) return m;
        const list = m.bookmarkedBy || [];
        const has = list.some((id: any) => getId(id) === uid);
        return {
          ...m,
          bookmarkedBy: has
            ? list.filter((id: any) => getId(id) !== uid)
            : [...list, uid],
        };
      })
    );
    await fetch(`/api/chat/messages/${msgId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "bookmark" }),
    }).catch(() => {});
  };

  const handleToggleMute = async () => {
    if (!activeConvId) return;
    setConversations((prev) =>
      prev.map((c) => {
        if (c._id !== activeConvId) return c;
        return {
          ...c,
          participantStates: (c.participantStates || []).map((ps: any) =>
            getId(ps.userId) === uid ? { ...ps, isMuted: !ps.isMuted } : ps
          ),
        };
      })
    );
    await fetch(`/api/chat/conversations/${activeConvId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mute" }),
    }).catch(() => {});
  };

  const handleRequestDecision = async (msgId: string, decision: "approved" | "rejected") => {
    const reason = decisionReasonMap[msgId] || "";
    setMessages((prev) =>
      prev.map((m) =>
        m._id === msgId
          ? {
              ...m,
              requestMeta: {
                ...m.requestMeta,
                status: decision,
                decisionReason: reason,
                decidedBy: { name: currentUser.name, role: currentUser.role },
              },
            }
          : m
      )
    );
    await fetch(`/api/chat/messages/${msgId}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reason }),
    }).catch(() => {});
  };

  const isAdminOrManager = currentUser.role === "admin" || currentUser.role === "manager";
  const canSendRequest = currentUser.role === "employee" || currentUser.role === "manager";

  const chatImages = useMemo(
    () => messages.filter((m) => !m.deletedForEveryone && m.media?.kind === "image" && m.media?.url),
    [messages]
  );
  const chatFilesAndVoice = useMemo(
    () =>
      messages.filter(
        (m) =>
          !m.deletedForEveryone &&
          (m.media?.kind === "pdf" || m.media?.kind === "file" || m.media?.kind === "voice")
      ),
    [messages]
  );
  const chatSaved = useMemo(
    () =>
      messages.filter(
        (m) =>
          !m.deletedForEveryone &&
          (m.bookmarkedBy || []).some((b: any) => getId(b) === uid)
      ),
    [messages, uid]
  );

  const canBulkDeleteEveryone = useMemo(() => {
    if (selectedMsgIds.length === 0) return false;
    if (currentUser.role === "admin") return true;
    return selectedMsgIds.some((id) => {
      const m = messages.find((msg) => msg._id === id);
      return m && getId(m.senderId) === uid;
    });
  }, [selectedMsgIds, messages, uid, currentUser.role]);

  const formatDateDivider = (iso: string) => {
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return "Today";
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };

  return (
    <div className="h-[calc(100vh-145px)] min-h-[560px] bg-white rounded-3xl border border-slate-200/90 shadow-sm overflow-hidden flex">
      {/* ================= LEFT CONVERSATION LIST ================= */}
      <div
        className={`w-full md:w-80 lg:w-96 border-r border-slate-200/80 flex flex-col bg-slate-50/40 shrink-0 ${
          activeConvId || viewSavedOnly ? "hidden md:flex" : "flex"
        }`}
      >
        {/* Top Controls */}
        <div className="p-4 border-b border-slate-200/70 space-y-3 bg-white">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-black text-slate-900">Chats</h3>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 ${
                  realtimeMode === "ably"
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-indigo-50 text-indigo-700 border border-indigo-200"
                }`}
                title={
                  realtimeMode === "ably"
                    ? "Ably Live WebSockets Active"
                    : "Smart Auto-Sync Active"
                }
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    realtimeMode === "ably" ? "bg-emerald-500 animate-pulse" : "bg-indigo-500"
                  }`}
                />
                <span>{realtimeMode === "ably" ? "Live" : "Sync"}</span>
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setViewSavedOnly(!viewSavedOnly)}
                className={`p-2 rounded-xl text-xs font-bold border transition-all ${
                  viewSavedOnly
                    ? "bg-amber-50 text-amber-700 border-amber-200"
                    : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
                title="Saved / Bookmarked Messages"
              >
                <Bookmark className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setIsNewChatOpen(true)}
                className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 shadow-xs transition-all"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New</span>
              </button>
            </div>
          </div>

          <div className="relative">
            <input
              type="text"
              placeholder="Search conversations..."
              value={convSearch}
              onChange={(e) => setConvSearch(e.target.value)}
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
            />
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
          </div>
        </div>

        {/* Conversation Items */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {loadingConvs ? (
            <div className="p-4 space-y-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="flex items-center gap-3 p-2">
                  <Skeleton className="w-11 h-11 rounded-2xl shrink-0" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-32" />
                    <Skeleton className="h-2.5 w-44" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredConversations.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 space-y-2">
              <MessageSquare className="w-8 h-8 mx-auto opacity-40" />
              <p className="font-semibold text-slate-600">No conversations yet</p>
              <p>Click &ldquo;New&rdquo; to message anyone in the organization.</p>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const disp = getConvDisplay(conv);
              const myState = getMyState(conv);
              const isSelected = conv._id === activeConvId && !viewSavedOnly;
              const unread = myState.unreadCount || 0;

              return (
                <button
                  key={conv._id}
                  onClick={() => {
                    setViewSavedOnly(false);
                    setActiveConvId(conv._id);
                  }}
                  className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-all ${
                    isSelected
                      ? "bg-indigo-50/90 border-l-4 border-l-indigo-600"
                      : "hover:bg-white"
                  }`}
                >
                  <div className="relative shrink-0">
                    {conv.type === "group" ? (
                      <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-600 to-cyan-600 text-white flex items-center justify-center font-bold shadow-xs">
                        <Users className="w-5 h-5" />
                      </div>
                    ) : (
                      <div className="w-11 h-11 rounded-2xl overflow-hidden bg-slate-100 ring-1 ring-slate-200">
                        <Image
                          src={getUserAvatar(disp.avatarUser || { name: disp.name })}
                          alt={disp.name}
                          width={44}
                          height={44}
                          className="w-full h-full object-cover"
                          unoptimized
                        />
                      </div>
                    )}
                    {disp.isOnline && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-900 truncate">
                        {disp.name}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {formatTime(conv.lastMessage?.sentAt || conv.updatedAt)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-1">
                      <p className="text-[11px] text-slate-500 truncate">
                        {conv.lastMessage?.text || disp.subtitle || "Start chatting..."}
                      </p>
                      <div className="flex items-center gap-1 shrink-0">
                        {myState.isMuted && <VolumeX className="w-3 h-3 text-slate-400" />}
                        {unread > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-emerald-500 text-white text-[10px] font-black flex items-center justify-center shadow-xs">
                            {unread > 99 ? "99+" : unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* ================= RIGHT PANEL: SAVED BOOKMARKS OR ACTIVE CHAT ================= */}
      <div
        className={`flex-1 flex flex-col min-w-0 bg-slate-50/30 ${
          !activeConvId && !viewSavedOnly ? "hidden md:flex" : "flex"
        }`}
      >
        {viewSavedOnly ? (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-white border-b border-slate-200/80 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Bookmark className="w-4 h-4 text-amber-500" />
                <h3 className="text-sm font-black text-slate-900">Saved / Bookmarked Messages</h3>
              </div>
              <button
                onClick={() => setViewSavedOnly(false)}
                className="text-xs font-bold text-slate-500 hover:text-slate-800"
              >
                Close
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-3">
              {savedMessages.length === 0 ? (
                <div className="text-center py-16 text-xs text-slate-400">
                  No saved messages yet. Click the Bookmark icon on any message to save it here.
                </div>
              ) : (
                savedMessages.map((m) => (
                  <div
                    key={m._id}
                    className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs space-y-2.5 hover:border-indigo-200 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-xl overflow-hidden bg-slate-100 ring-1 ring-slate-200 shrink-0">
                          <Image
                            src={getUserAvatar(m.senderId || { name: "User" })}
                            alt={m.senderId?.name || "User"}
                            width={28}
                            height={28}
                            className="w-full h-full object-cover"
                            unoptimized
                          />
                        </div>
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900">
                            {m.senderId?.name || "User"}
                          </span>{" "}
                          <span className="text-slate-400 font-normal">
                            in {m.conversationId?.name || "Direct Chat"}
                          </span>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {new Date(m.createdAt).toLocaleString()}
                      </span>
                    </div>

                    {m.media?.kind === "image" && m.media?.url && (
                      <img
                        src={m.media.url}
                        alt={m.media.name || "Saved image"}
                        onClick={() => setLightboxImage(m.media.url)}
                        className="max-h-56 rounded-xl object-cover cursor-pointer border border-slate-200"
                      />
                    )}

                    {(m.media?.kind === "pdf" || m.media?.kind === "file") && m.media?.url && (
                      <a
                        href={m.media.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2.5 p-2.5 rounded-xl border bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100"
                      >
                        <FileText className="w-5 h-5 text-indigo-600 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold truncate">{m.media.name}</p>
                          <p className="text-[10px] text-slate-500">{formatBytes(m.media.sizeBytes)}</p>
                        </div>
                        <Download className="w-4 h-4 text-slate-500 shrink-0" />
                      </a>
                    )}

                    {m.media?.kind === "voice" && m.media?.url && (
                      <audio controls src={m.media.url} className="w-full max-w-sm h-9" />
                    )}

                    {m.type === "task_card" && m.taskRef && (
                      <div className="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs">
                        <span className="font-mono text-[10px] font-bold text-indigo-600">
                          {m.taskRef.taskCode || "TASK"} • {m.taskRef.status}
                        </span>
                        <p className="font-bold text-slate-900 mt-0.5">{m.taskRef.title}</p>
                      </div>
                    )}

                    {m.type === "request" && m.requestMeta && (
                      <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs">
                        <span className="text-[10px] font-black uppercase text-amber-800">
                          Request ({m.requestMeta.status})
                        </span>
                        <p className="font-bold text-slate-900 mt-0.5">{m.requestMeta.title}</p>
                        {m.requestMeta.description && (
                          <p className="text-[11px] text-slate-600 mt-0.5">{m.requestMeta.description}</p>
                        )}
                      </div>
                    )}

                    {m.text && (
                      <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                        {m.text}
                      </p>
                    )}

                    <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                      <button
                        onClick={() => {
                          setViewSavedOnly(false);
                          setActiveConvId(getId(m.conversationId));
                        }}
                        className="text-[11px] font-bold text-indigo-600 hover:underline flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open Conversation</span>
                      </button>
                      <button
                        onClick={() => {
                          handleToggleBookmark(m._id);
                          setSavedMessages((prev) => prev.filter((item) => item._id !== m._id));
                        }}
                        className="text-[11px] font-bold text-amber-600 hover:text-amber-700"
                      >
                        Remove Bookmark
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : !activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 space-y-3">
            <div className="w-16 h-16 rounded-3xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <MessageSquare className="w-8 h-8" />
            </div>
            <h3 className="text-base font-black text-slate-800">Nexton Team Chat</h3>
            <p className="text-xs max-w-sm">
              Select a conversation on the left or click &ldquo;New&rdquo; to chat with anyone in
              your organization, share up to 300 MB files, send voice notes, or submit requests.
            </p>
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <div className="px-5 py-3.5 bg-white border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  onClick={() => setActiveConvId(null)}
                  className="md:hidden text-xs font-bold text-indigo-600 px-2 py-1 rounded-lg bg-indigo-50"
                >
                  ← Back
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-black text-slate-900 truncate">
                      {getConvDisplay(activeConv).name}
                    </h3>
                    {activeConv.type === "group" && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100">
                        Group • {activeConv.participantIds?.length || 0}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    {getConvDisplay(activeConv).subtitle}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {msgSearchOpen && (
                  <input
                    type="text"
                    autoFocus
                    placeholder="Search in chat..."
                    value={msgSearch}
                    onChange={(e) => setMsgSearch(e.target.value)}
                    className="w-40 sm:w-52 text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                )}
                <button
                  onClick={() => {
                    setMsgSearchOpen(!msgSearchOpen);
                    if (msgSearchOpen) setMsgSearch("");
                  }}
                  className={`p-2 rounded-xl border text-xs transition-colors ${
                    msgSearchOpen
                      ? "bg-indigo-50 text-indigo-600 border-indigo-200"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                  title="Search messages"
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    setSelectMode(!selectMode);
                    setSelectedMsgIds([]);
                  }}
                  className={`p-2 rounded-xl border text-xs transition-colors ${
                    selectMode
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                  title="Select messages to delete"
                >
                  <CheckSquare className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setInfoDrawerTab(infoDrawerTab ? null : "media")}
                  className={`p-2 rounded-xl border text-xs transition-colors ${
                    infoDrawerTab
                      ? "bg-indigo-50 text-indigo-600 border-indigo-200"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                  title="Media, Files & Saved Messages"
                >
                  <FolderOpen className="w-4 h-4" />
                </button>
                <button
                  onClick={handleToggleMute}
                  className={`p-2 rounded-xl border text-xs transition-colors ${
                    getMyState(activeConv).isMuted
                      ? "bg-rose-50 text-rose-600 border-rose-200"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                  title={getMyState(activeConv).isMuted ? "Unmute notifications" : "Mute notifications"}
                >
                  {getMyState(activeConv).isMuted ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Pinned Messages Banner */}
            {activeConv.pinnedMessageIds && activeConv.pinnedMessageIds.length > 0 && (
              <div className="px-5 py-2 bg-amber-50/90 border-b border-amber-200/80 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Pin className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span className="font-bold text-amber-900 shrink-0">Pinned:</span>
                  <span className="text-amber-800 truncate">
                    {activeConv.pinnedMessageIds[activeConv.pinnedMessageIds.length - 1]?.text ||
                      "Pinned attachment"}
                  </span>
                </div>
                <button
                  onClick={() =>
                    handleTogglePin(
                      getId(activeConv.pinnedMessageIds[activeConv.pinnedMessageIds.length - 1])
                    )
                  }
                  className="text-[11px] font-bold text-amber-700 hover:underline shrink-0"
                >
                  Unpin
                </button>
              </div>
            )}

            {/* Selection Action Bar */}
            {selectMode && (
              <div className="px-5 py-2.5 bg-indigo-950 text-white flex flex-wrap items-center justify-between gap-2 text-xs shadow-sm z-20">
                <div className="flex items-center gap-3">
                  <span className="font-black">
                    {selectedMsgIds.length} selected
                  </span>
                  <button
                    onClick={() =>
                      setSelectedMsgIds(
                        selectedMsgIds.length === messages.length
                          ? []
                          : messages.map((m) => m._id)
                      )
                    }
                    className="text-[11px] font-bold text-indigo-200 hover:text-white underline"
                  >
                    {selectedMsgIds.length === messages.length ? "Unselect All" : "Select All"}
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    disabled={selectedMsgIds.length === 0}
                    onClick={() => handleBulkDelete("me")}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 font-bold disabled:opacity-40 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete for Me</span>
                  </button>
                  {canBulkDeleteEveryone && (
                    <button
                      disabled={selectedMsgIds.length === 0}
                      onClick={() => handleBulkDelete("everyone")}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 font-bold disabled:opacity-40 flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete for Everyone</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setSelectMode(false);
                      setSelectedMsgIds([]);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 font-bold"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Message Feed + Optional Media/Saved Drawer */}
            <div className="flex-1 flex min-h-0 overflow-hidden">
            <div
              className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3 bg-gradient-to-b from-slate-50/80 via-white to-indigo-50/20"
              onClick={() => setOpenMenuMsgId(null)}
            >
              {loadingMsgs ? (
                <div className="space-y-4">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className={`flex ${i % 2 === 0 ? "justify-start" : "justify-end"}`}>
                      <Skeleton className="h-16 w-64 rounded-2xl" />
                    </div>
                  ))}
                </div>
              ) : messages.length === 0 ? (
                <div className="text-center py-16 text-xs text-slate-400">
                  No messages yet. Say hello!
                </div>
              ) : (
                messages.map((m, idx) => {
                  const senderIdStr = getId(m.senderId);
                  const isMine = senderIdStr === uid;
                  const senderName = m.senderId?.name || "User";
                  const readByOthers = (m.readBy || []).some((r: any) => getId(r) !== senderIdStr);
                  const isBookmarked = (m.bookmarkedBy || []).some((b: any) => getId(b) === uid);
                  const isPinned = (activeConv.pinnedMessageIds || []).some(
                    (p: any) => getId(p) === m._id
                  );
                  const isSelectedMsg = selectedMsgIds.includes(m._id);
                  const prevMsg = idx > 0 ? messages[idx - 1] : null;
                  const showDateDivider =
                    !prevMsg ||
                    new Date(prevMsg.createdAt).toDateString() !==
                      new Date(m.createdAt).toDateString();

                  return (
                    <React.Fragment key={m._id}>
                      {showDateDivider && (
                        <div className="flex justify-center my-2">
                          <span className="px-3 py-1 rounded-full bg-slate-200/70 text-slate-600 text-[10px] font-bold tracking-wide shadow-2xs">
                            {formatDateDivider(m.createdAt)}
                          </span>
                        </div>
                      )}
                    <div
                      onClick={() => {
                        if (selectMode) toggleSelectMsg(m._id);
                      }}
                      className={`flex flex-col ${isMine ? "items-end" : "items-start"} group relative rounded-2xl transition-colors ${
                        selectMode ? "cursor-pointer px-2 py-1" : ""
                      } ${isSelectedMsg ? "bg-indigo-100/70 ring-1 ring-indigo-300" : ""}`}
                    >
                      {!isMine && activeConv.type === "group" && (
                        <span className="text-[10px] font-bold text-slate-500 ml-9 mb-0.5">
                          {senderName}
                        </span>
                      )}

                      <div className={`flex items-start gap-2 max-w-[88%] sm:max-w-[72%] ${isMine ? "flex-row-reverse" : ""}`}>
                        {selectMode && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSelectMsg(m._id);
                            }}
                            className={`mt-2 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                              isSelectedMsg
                                ? "bg-indigo-600 border-indigo-600 text-white"
                                : "bg-white border-slate-300 text-transparent"
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {!isMine && activeConv.type === "group" && (
                          <div className="w-7 h-7 rounded-xl overflow-hidden bg-slate-200 shrink-0 mt-0.5 ring-1 ring-slate-200">
                            <Image
                              src={getUserAvatar(m.senderId || { name: senderName })}
                              alt={senderName}
                              width={28}
                              height={28}
                              className="w-full h-full object-cover"
                              unoptimized
                            />
                          </div>
                        )}
                        {/* Bubble */}
                        <div
                          className={`rounded-2xl px-4 py-2.5 shadow-sm text-xs space-y-2 relative ${
                            m.deletedForEveryone
                              ? "bg-slate-100 text-slate-400 italic border border-slate-200"
                              : isMine
                              ? "bg-gradient-to-br from-indigo-600 to-indigo-700 text-white rounded-tr-sm"
                              : "bg-white text-slate-800 border border-slate-200/90 rounded-tl-sm"
                          }`}
                        >
                          {!m.isDispatched && m.scheduledFor && (
                            <div className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-200 border border-amber-300/30 inline-flex items-center gap-1">
                              <CalendarClock className="w-3 h-3" />
                              <span>Scheduled: {new Date(m.scheduledFor).toLocaleString()}</span>
                            </div>
                          )}

                          {m.deletedForEveryone ? (
                            <p>This message was deleted for everyone</p>
                          ) : (
                            <>
                              {/* Media / Image / PDF */}
                              {m.media && m.media.kind === "image" && (
                                <img
                                  src={m.media.url}
                                  alt={m.media.name}
                                  onClick={() => setLightboxImage(m.media.url)}
                                  className="max-h-64 rounded-xl object-cover cursor-pointer border border-black/10"
                                />
                              )}

                              {m.media && (m.media.kind === "pdf" || m.media.kind === "file") && (
                                <a
                                  href={m.media.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`flex items-center gap-2.5 p-2.5 rounded-xl border ${
                                    isMine
                                      ? "bg-white/10 border-white/20 text-white hover:bg-white/15"
                                      : "bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100"
                                  }`}
                                >
                                  <FileText className="w-5 h-5 shrink-0" />
                                  <div className="min-w-0 flex-1">
                                    <p className="font-bold truncate">{m.media.name}</p>
                                    <p className="text-[10px] opacity-80">
                                      {formatBytes(m.media.sizeBytes)}
                                    </p>
                                  </div>
                                  <Download className="w-4 h-4 shrink-0" />
                                </a>
                              )}

                              {/* Voice Note */}
                              {m.media && m.media.kind === "voice" && (
                                <div className="min-w-[220px]">
                                  <audio controls src={m.media.url} className="w-full h-8" />
                                </div>
                              )}

                              {/* Task Mention Card */}
                              {m.type === "task_card" && m.taskRef && (
                                <div
                                  className={`p-3 rounded-xl border space-y-1.5 ${
                                    isMine
                                      ? "bg-white/10 border-white/20 text-white"
                                      : "bg-indigo-50/60 border-indigo-200 text-slate-900"
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                                    <span className="flex items-center gap-1 font-bold">
                                      <Briefcase className="w-3 h-3" />
                                      {m.taskRef.taskCode || "TASK"}
                                    </span>
                                    <span className="uppercase font-black">
                                      {m.taskRef.priority} • {m.taskRef.status}
                                    </span>
                                  </div>
                                  <p className="font-extrabold text-xs">{m.taskRef.title}</p>
                                  {typeof m.taskRef.progressPercentage === "number" && (
                                    <div className="w-full h-1.5 rounded-full bg-black/15 overflow-hidden">
                                      <div
                                        style={{ width: `${m.taskRef.progressPercentage}%` }}
                                        className="h-full bg-emerald-400"
                                      />
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Approval Request Card */}
                              {m.type === "request" && m.requestMeta && (
                                <div
                                  className={`p-3.5 rounded-xl border space-y-2.5 min-w-[240px] ${
                                    isMine
                                      ? "bg-white text-slate-900 border-indigo-200"
                                      : "bg-slate-50 text-slate-900 border-slate-200"
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 flex items-center gap-1">
                                      <FileCheck2 className="w-3.5 h-3.5" />
                                      Approval Request
                                    </span>
                                    <span
                                      className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                        m.requestMeta.status === "approved"
                                          ? "bg-emerald-100 text-emerald-700"
                                          : m.requestMeta.status === "rejected"
                                          ? "bg-rose-100 text-rose-700"
                                          : "bg-amber-100 text-amber-800"
                                      }`}
                                    >
                                      {m.requestMeta.status}
                                    </span>
                                  </div>
                                  <p className="font-extrabold text-xs text-slate-900">
                                    {m.requestMeta.title}
                                  </p>
                                  {m.requestMeta.description && (
                                    <p className="text-[11px] text-slate-600 leading-relaxed">
                                      {m.requestMeta.description}
                                    </p>
                                  )}
                                  {m.requestMeta.decisionReason && (
                                    <p className="text-[11px] text-slate-700 bg-white p-2 rounded-lg border border-slate-200">
                                      <strong>Note:</strong> {m.requestMeta.decisionReason}
                                    </p>
                                  )}

                                  {/* Approver Controls */}
                                  {m.requestMeta.status === "pending" &&
                                    !isMine &&
                                    ((m.requestMeta.approverRole === "admin" &&
                                      currentUser.role === "admin") ||
                                      (m.requestMeta.approverRole === "manager" &&
                                        (currentUser.role === "manager" ||
                                          currentUser.role === "admin"))) && (
                                      <div className="pt-2 border-t border-slate-200 space-y-2">
                                        <input
                                          type="text"
                                          placeholder="Optional reason / note..."
                                          value={decisionReasonMap[m._id] || ""}
                                          onChange={(e) =>
                                            setDecisionReasonMap((prev) => ({
                                              ...prev,
                                              [m._id]: e.target.value,
                                            }))
                                          }
                                          className="w-full text-[11px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800"
                                        />
                                        <div className="flex items-center gap-2">
                                          <button
                                            onClick={() => handleRequestDecision(m._id, "approved")}
                                            className="flex-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center gap-1"
                                          >
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            <span>Approve</span>
                                          </button>
                                          <button
                                            onClick={() => handleRequestDecision(m._id, "rejected")}
                                            className="flex-1 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center justify-center gap-1"
                                          >
                                            <XCircle className="w-3.5 h-3.5" />
                                            <span>Reject</span>
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                </div>
                              )}

                              {/* Inline Edit Mode vs Normal Text */}
                              {editingMsgId === m._id ? (
                                <div className="flex items-center gap-1.5 min-w-[200px]">
                                  <input
                                    type="text"
                                    value={editingText}
                                    onChange={(e) => setEditingText(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") handleSaveEdit(m._id);
                                      if (e.key === "Escape") setEditingMsgId(null);
                                    }}
                                    className="flex-1 text-xs bg-white text-slate-900 rounded-lg px-2.5 py-1 focus:outline-none"
                                  />
                                  <button
                                    onClick={() => handleSaveEdit(m._id)}
                                    className="text-[10px] font-bold px-2 py-1 rounded bg-emerald-500 text-white"
                                  >
                                    Save
                                  </button>
                                </div>
                              ) : (
                                m.text && (
                                  <p className="leading-relaxed whitespace-pre-wrap break-words">
                                    {m.text}
                                  </p>
                                )
                              )}
                            </>
                          )}

                          {/* Footer: Timestamp, X-style Edited badge, Pin/Save icons, and 2-Tick System ONLY */}
                          <div
                            className={`flex items-center justify-end gap-1.5 text-[10px] pt-0.5 ${
                              isMine && !m.deletedForEveryone ? "text-indigo-100/80" : "text-slate-400"
                            }`}
                          >
                            {isPinned && <Pin className="w-2.5 h-2.5 text-amber-400" />}
                            {isBookmarked && <Bookmark className="w-2.5 h-2.5 text-amber-400 fill-current" />}
                            {m.isEdited && !m.deletedForEveryone && (
                              <span className="italic opacity-85">edited</span>
                            )}
                            <span>{formatTime(m.createdAt)}</span>
                            {/* ONLY 2 TICKS: Gray when sent/unread, Blue when seen */}
                            {isMine && !m.deletedForEveryone && (
                              <CheckCheck
                                className={`w-3.5 h-3.5 ${
                                  readByOthers ? "text-sky-300" : "text-slate-300/80"
                                }`}
                              />
                            )}
                          </div>
                        </div>

                        {/* Context Action Menu Button */}
                        {!m.deletedForEveryone && (
                          <div className="relative">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuMsgId(openMenuMsgId === m._id ? null : m._id);
                              }}
                              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                              <MoreVertical className="w-3.5 h-3.5" />
                            </button>

                            {openMenuMsgId === m._id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className={`absolute z-30 top-7 ${
                                  isMine ? "right-0" : "left-0"
                                } w-44 bg-white rounded-2xl shadow-xl border border-slate-200 py-1.5 text-xs font-semibold text-slate-700`}
                              >
                                {isMine && m.text && (
                                  <button
                                    onClick={() => {
                                      setEditingMsgId(m._id);
                                      setEditingText(m.text);
                                      setOpenMenuMsgId(null);
                                    }}
                                    className="w-full px-3.5 py-2 hover:bg-slate-50 flex items-center gap-2 text-left"
                                  >
                                    <Edit2 className="w-3.5 h-3.5 text-indigo-600" />
                                    <span>Edit Message</span>
                                  </button>
                                )}
                                <button
                                  onClick={() => handleTogglePin(m._id)}
                                  className="w-full px-3.5 py-2 hover:bg-slate-50 flex items-center gap-2 text-left"
                                >
                                  <Pin className="w-3.5 h-3.5 text-amber-600" />
                                  <span>{isPinned ? "Unpin Message" : "Pin Message"}</span>
                                </button>
                                <button
                                  onClick={() => handleToggleBookmark(m._id)}
                                  className="w-full px-3.5 py-2 hover:bg-slate-50 flex items-center gap-2 text-left"
                                >
                                  <Bookmark className="w-3.5 h-3.5 text-amber-500" />
                                  <span>{isBookmarked ? "Remove Bookmark" : "Save Message"}</span>
                                </button>
                                <button
                                  onClick={() => {
                                    setSelectMode(true);
                                    setSelectedMsgIds([m._id]);
                                    setOpenMenuMsgId(null);
                                  }}
                                  className="w-full px-3.5 py-2 hover:bg-slate-50 flex items-center gap-2 text-left"
                                >
                                  <CheckSquare className="w-3.5 h-3.5 text-indigo-600" />
                                  <span>Select Multiple</span>
                                </button>
                                <button
                                  onClick={() => handleDelete(m._id, "me")}
                                  className="w-full px-3.5 py-2 hover:bg-rose-50 text-rose-600 flex items-center gap-2 text-left"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete for Me</span>
                                </button>
                                {(isMine || currentUser.role === "admin") && (
                                  <button
                                    onClick={() => handleDelete(m._id, "everyone")}
                                    className="w-full px-3.5 py-2 hover:bg-rose-50 text-rose-700 font-bold flex items-center gap-2 text-left"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Delete for Everyone</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    </React.Fragment>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Right Slide-Over Media, Docs & Saved Drawer */}
            {infoDrawerTab && (
              <div className="w-72 sm:w-80 border-l border-slate-200 bg-white flex flex-col shrink-0">
                <div className="p-3.5 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-black text-slate-900">Chat Vault</span>
                  <button
                    onClick={() => setInfoDrawerTab(null)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1 p-2 bg-slate-50 border-b border-slate-200 text-[11px] font-bold">
                  <button
                    onClick={() => setInfoDrawerTab("media")}
                    className={`py-1.5 rounded-lg transition-colors ${
                      infoDrawerTab === "media"
                        ? "bg-white text-indigo-600 shadow-2xs"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    Photos ({chatImages.length})
                  </button>
                  <button
                    onClick={() => setInfoDrawerTab("files")}
                    className={`py-1.5 rounded-lg transition-colors ${
                      infoDrawerTab === "files"
                        ? "bg-white text-indigo-600 shadow-2xs"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    Files ({chatFilesAndVoice.length})
                  </button>
                  <button
                    onClick={() => setInfoDrawerTab("saved")}
                    className={`py-1.5 rounded-lg transition-colors ${
                      infoDrawerTab === "saved"
                        ? "bg-white text-amber-600 shadow-2xs"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    Saved ({chatSaved.length})
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-3">
                  {infoDrawerTab === "media" &&
                    (chatImages.length === 0 ? (
                      <div className="text-center py-12 text-xs text-slate-400 space-y-2">
                        <ImageIcon className="w-7 h-7 mx-auto opacity-40" />
                        <p>No photos shared in this chat yet.</p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {chatImages.map((m) => (
                          <div
                            key={m._id}
                            onClick={() => setLightboxImage(m.media.url)}
                            className="aspect-square rounded-xl overflow-hidden border border-slate-200 cursor-pointer hover:opacity-90 relative group"
                          >
                            <img
                              src={m.media.url}
                              alt={m.media.name || "Photo"}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ))}
                      </div>
                    ))}

                  {infoDrawerTab === "files" &&
                    (chatFilesAndVoice.length === 0 ? (
                      <div className="text-center py-12 text-xs text-slate-400 space-y-2">
                        <FileText className="w-7 h-7 mx-auto opacity-40" />
                        <p>No documents or voice notes yet.</p>
                      </div>
                    ) : (
                      chatFilesAndVoice.map((m) =>
                        m.media.kind === "voice" ? (
                          <div
                            key={m._id}
                            className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[10px] text-slate-500">
                              <span className="font-bold text-slate-700">
                                {m.senderId?.name || "Voice Note"}
                              </span>
                              <span>{formatTime(m.createdAt)}</span>
                            </div>
                            <audio controls src={m.media.url} className="w-full h-8" />
                          </div>
                        ) : (
                          <a
                            key={m._id}
                            href={m.media.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200 hover:bg-slate-100 text-xs"
                          >
                            <FileText className="w-5 h-5 text-indigo-600 shrink-0" />
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-slate-800 truncate">{m.media.name}</p>
                              <p className="text-[10px] text-slate-500">
                                {formatBytes(m.media.sizeBytes)} • {formatTime(m.createdAt)}
                              </p>
                            </div>
                            <Download className="w-4 h-4 text-slate-400 shrink-0" />
                          </a>
                        )
                      )
                    ))}

                  {infoDrawerTab === "saved" &&
                    (chatSaved.length === 0 ? (
                      <div className="text-center py-12 text-xs text-slate-400 space-y-2">
                        <Bookmark className="w-7 h-7 mx-auto opacity-40" />
                        <p>No saved messages in this chat.</p>
                      </div>
                    ) : (
                      chatSaved.map((m) => (
                        <div
                          key={m._id}
                          className="p-3 rounded-xl bg-amber-50/50 border border-amber-200/80 space-y-2 text-xs"
                        >
                          <div className="flex items-center justify-between text-[10px] text-slate-500">
                            <span className="font-bold text-slate-800">{m.senderId?.name || "User"}</span>
                            <span>{formatTime(m.createdAt)}</span>
                          </div>
                          {m.media?.kind === "image" && (
                            <img
                              src={m.media.url}
                              alt={m.media.name || "Saved"}
                              onClick={() => setLightboxImage(m.media.url)}
                              className="w-full max-h-36 object-cover rounded-lg cursor-pointer"
                            />
                          )}
                          {(m.media?.kind === "pdf" || m.media?.kind === "file") && (
                            <a
                              href={m.media.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 font-bold text-indigo-600 truncate"
                            >
                              <FileText className="w-4 h-4 shrink-0" />
                              <span className="truncate">{m.media.name}</span>
                            </a>
                          )}
                          {m.media?.kind === "voice" && (
                            <audio controls src={m.media.url} className="w-full h-8" />
                          )}
                          {m.text && <p className="text-slate-700 whitespace-pre-wrap">{m.text}</p>}
                          <button
                            onClick={() => handleToggleBookmark(m._id)}
                            className="text-[10px] font-bold text-amber-700 hover:underline"
                          >
                            Remove Bookmark
                          </button>
                        </div>
                      ))
                    ))}
                </div>
              </div>
            )}
            </div>

            {/* Composer Error / Upload / Schedule / Request Drawers */}
            {uploadError && (
              <div className="mx-4 mb-2 px-4 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700 flex items-center justify-between">
                <span>{uploadError}</span>
                <button onClick={() => setUploadError(null)}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {scheduleOpen && isAdminOrManager && (
              <div className="mx-4 mb-2 p-3 rounded-2xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-indigo-600" />
                  <span className="font-bold text-indigo-900">Schedule Message:</span>
                  <input
                    type="datetime-local"
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="bg-white border border-indigo-200 rounded-xl px-2.5 py-1 text-xs font-medium text-slate-800"
                  />
                </div>
                <button
                  onClick={() => {
                    setScheduleOpen(false);
                    setScheduledFor("");
                  }}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
              </div>
            )}

            {requestOpen && canSendRequest && (
              <div className="mx-4 mb-2 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <FileCheck2 className="w-4 h-4 text-indigo-600" />
                    Send Approval Request ({currentUser.role === "manager" ? "To Admin" : "To Manager"})
                  </span>
                  <button onClick={() => setRequestOpen(false)}>
                    <X className="w-4 h-4 text-slate-400" />
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="Request title (e.g. Leave request / Budget approval)..."
                  value={reqTitle}
                  onChange={(e) => setReqTitle(e.target.value)}
                  className="w-full text-xs bg-white border border-slate-200 rounded-xl px-3 py-2 text-slate-900"
                />
                <textarea
                  rows={2}
                  placeholder="Describe details..."
                  value={reqDesc}
                  onChange={(e) => setReqDesc(e.target.value)}
                  className="w-full text-xs bg-white border border-slate-200 rounded-xl px-3 py-2 text-slate-900"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!reqTitle.trim()}
                    onClick={() => {
                      dispatchMessage({
                        type: "request",
                        requestMeta: { title: reqTitle, description: reqDesc },
                      });
                      setReqTitle("");
                      setReqDesc("");
                      setRequestOpen(false);
                    }}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    Submit Request Card
                  </button>
                </div>
              </div>
            )}

            {/* Composer Bar */}
            <form
              onSubmit={handleSendText}
              className="p-3.5 bg-white border-t border-slate-200/80 flex items-center gap-2"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) uploadFileToR2(file);
                }}
              />

              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 transition-colors shrink-0"
                title="Attach Image or PDF (Max 300 MB)"
              >
                {uploading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                ) : (
                  <Paperclip className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={recording ? stopVoiceRecording : startVoiceRecording}
                className={`p-2.5 rounded-xl border transition-all shrink-0 flex items-center gap-1 ${
                  recording
                    ? "bg-rose-600 text-white border-rose-600 animate-pulse"
                    : "bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200"
                }`}
                title={recording ? "Stop & Send Voice Note" : "Record Voice Note"}
              >
                {recording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
                {recording && <span className="text-[11px] font-mono font-bold">{recordSeconds}s</span>}
              </button>

              {canSendRequest && (
                <button
                  type="button"
                  onClick={() => setRequestOpen(!requestOpen)}
                  className={`p-2.5 rounded-xl border transition-colors shrink-0 ${
                    requestOpen
                      ? "bg-indigo-50 text-indigo-600 border-indigo-200"
                      : "bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200"
                  }`}
                  title="Send Approval Request"
                >
                  <FileCheck2 className="w-4 h-4" />
                </button>
              )}

              {isAdminOrManager && (
                <>
                  <button
                    type="button"
                    onClick={() => setIsTaskPickerOpen(true)}
                    className="p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 transition-colors shrink-0"
                    title="Mention Task Card"
                  >
                    <Briefcase className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleOpen(!scheduleOpen)}
                    className={`p-2.5 rounded-xl border transition-colors shrink-0 ${
                      scheduleOpen || scheduledFor
                        ? "bg-indigo-50 text-indigo-600 border-indigo-200"
                        : "bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200"
                    }`}
                    title="Schedule Message"
                  >
                    <Clock className="w-4 h-4" />
                  </button>
                </>
              )}

              <input
                type="text"
                placeholder={
                  scheduledFor
                    ? "Type scheduled message..."
                    : "Type a message (Enter to send)..."
                }
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="flex-1 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
              />

              <button
                type="submit"
                disabled={!text.trim() || uploading}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-all flex items-center gap-1.5 disabled:opacity-50 shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">{scheduledFor ? "Schedule" : "Send"}</span>
              </button>
            </form>
          </>
        )}
      </div>

      {/* Image Lightbox */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <img
            src={lightboxImage}
            alt="Preview"
            className="max-w-full max-h-full rounded-2xl shadow-2xl object-contain"
          />
        </div>
      )}

      {/* Modals */}
      <NewChatModal
        isOpen={isNewChatOpen}
        onClose={() => setIsNewChatOpen(false)}
        currentUserId={uid}
        currentUserRole={currentUser.role}
        onConversationCreated={(conv) => {
          setConversations((prev) => {
            const exists = prev.some((c) => c._id === conv._id);
            return exists ? prev : [conv, ...prev];
          });
          setViewSavedOnly(false);
          setActiveConvId(conv._id);
        }}
      />

      <TaskPickerModal
        isOpen={isTaskPickerOpen}
        onClose={() => setIsTaskPickerOpen(false)}
        onSelectTask={(taskObj) => {
          dispatchMessage({
            type: "task_card",
            text: text.trim(),
            taskObj,
          });
          setText("");
        }}
      />
    </div>
  );
}

export default ChatWorkspace;
