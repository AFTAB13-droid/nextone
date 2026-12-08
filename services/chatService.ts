import connectDB from "@/lib/mongodb";
import ChatConversation, { IChatConversation } from "@/models/ChatConversation";
import ChatMessage, { IChatMessage } from "@/models/ChatMessage";
import Task from "@/models/Task";
import User from "@/models/User";
import NotificationService from "@/services/notificationService";
import { publishChatEvent, publishToUsers } from "@/lib/ably";
import { AuthSession } from "@/lib/types";

export class ChatService {
  private static getParticipantUserSelect() {
    return "name email role designation department avatar currentStatus lastActiveAt";
  }

  /**
   * Dispatch any scheduled messages whose scheduledFor <= now
   */
  static async dispatchDueScheduledMessages(conversationId?: string): Promise<number> {
    await connectDB();
    const now = new Date();
    const filter: Record<string, unknown> = {
      isDispatched: false,
      scheduledFor: { $lte: now },
    };
    if (conversationId) {
      filter.conversationId = conversationId;
    }

    const dueMessages = await ChatMessage.find(filter)
      .populate("senderId", this.getParticipantUserSelect())
      .sort({ scheduledFor: 1 });

    if (dueMessages.length === 0) return 0;

    for (const msg of dueMessages) {
      msg.isDispatched = true;
      await msg.save();

      const conv = await ChatConversation.findById(msg.conversationId);
      if (!conv) continue;

      const senderObj = msg.senderId as any;
      const senderIdStr = senderObj?._id?.toString() || msg.senderId.toString();
      const senderName = senderObj?.name || "Team Member";
      const preview =
        msg.text ||
        (msg.type === "voice"
          ? "Voice Note"
          : msg.type === "media"
          ? msg.media?.name || "Attachment"
          : msg.type === "task_card"
          ? `Task: ${msg.taskRef?.title || ""}`
          : "New message");

      conv.lastMessage = {
        messageId: msg._id?.toString(),
        text: preview.slice(0, 140),
        senderId: senderIdStr,
        senderName,
        type: msg.type,
        sentAt: now,
      };

      const recipientIds: string[] = [];
      const notifyIds: string[] = [];

      conv.participantStates = conv.participantStates.map((ps) => {
        const uid = ps.userId.toString();
        if (uid !== senderIdStr) {
          ps.unreadCount = (ps.unreadCount || 0) + 1;
          recipientIds.push(uid);
          if (!ps.isMuted) notifyIds.push(uid);
        }
        return ps;
      });
      await conv.save();

      const serialized = msg.toObject();
      await publishChatEvent(`chat:${conv._id}`, "new-message", serialized);
      await publishToUsers(recipientIds, "inbox-update", {
        conversationId: conv._id?.toString(),
        lastMessage: conv.lastMessage,
      });

      const convTitle = conv.type === "group" ? conv.name || "Group Chat" : senderName;
      await Promise.all(
        notifyIds.map(async (uid) => {
          const u = await User.findById(uid).select("role").lean();
          const rolePrefix = u?.role || "employee";
          return NotificationService.createNotification(
            uid,
            `New message from ${convTitle}`,
            `${senderName}: ${preview.slice(0, 90)}`,
            `/${rolePrefix}/chat?c=${conv._id}`,
            "system"
          ).catch(() => {});
        })
      );
    }

    return dueMessages.length;
  }

  static async listConversations(userId: string) {
    await connectDB();
    await this.dispatchDueScheduledMessages();

    const list = await ChatConversation.find({ participantIds: userId })
      .populate("participantIds", this.getParticipantUserSelect())
      .populate("pinnedMessageIds")
      .sort({ "lastMessage.sentAt": -1, updatedAt: -1 })
      .lean();

    return list;
  }

  static async getTotalUnreadCount(userId: string): Promise<number> {
    await connectDB();
    const convs = await ChatConversation.find({ participantIds: userId })
      .select("participantStates")
      .lean();

    let total = 0;
    for (const c of convs) {
      const st = c.participantStates?.find((p) => p.userId.toString() === userId);
      if (st?.unreadCount) total += st.unreadCount;
    }
    return total;
  }

  static async getOrCreateDirectConversation(actorId: string, targetUserId: string) {
    await connectDB();
    if (actorId === targetUserId) {
      throw new Error("Cannot start a direct chat with yourself");
    }

    const target = await User.findById(targetUserId).select("_id isActive");
    if (!target) throw new Error("Target user not found");

    const directKey = [actorId, targetUserId].sort().join("::");
    let conv = await ChatConversation.findOne({ type: "direct", directKey })
      .populate("participantIds", this.getParticipantUserSelect())
      .populate("pinnedMessageIds")
      .lean();

    if (conv) return conv;

    const created = await ChatConversation.create({
      type: "direct",
      directKey,
      createdBy: actorId,
      participantIds: [actorId, targetUserId],
      participantStates: [
        { userId: actorId, unreadCount: 0, isMuted: false, lastReadAt: new Date() },
        { userId: targetUserId, unreadCount: 0, isMuted: false },
      ],
    });

    conv = await ChatConversation.findById(created._id)
      .populate("participantIds", this.getParticipantUserSelect())
      .populate("pinnedMessageIds")
      .lean();

    return conv;
  }

  static async createGroupConversation(
    actor: AuthSession,
    payload: { name: string; description?: string; memberIds: string[] }
  ) {
    await connectDB();
    if (actor.role !== "admin" && actor.role !== "manager") {
      throw new Error("Only Admin or Manager can create group chats");
    }
    if (!payload.name || !payload.name.trim()) {
      throw new Error("Group name is required");
    }

    const uniqueMembers = Array.from(new Set([actor.userId, ...(payload.memberIds || [])])).filter(
      Boolean
    );
    if (uniqueMembers.length < 2) {
      throw new Error("Please select at least 1 other member for the group");
    }

    const created = await ChatConversation.create({
      type: "group",
      name: payload.name.trim().slice(0, 80),
      description: (payload.description || "").trim().slice(0, 240),
      createdBy: actor.userId,
      participantIds: uniqueMembers,
      participantStates: uniqueMembers.map((uid) => ({
        userId: uid,
        unreadCount: 0,
        isMuted: false,
        lastReadAt: uid === actor.userId ? new Date() : undefined,
      })),
    });

    const conv = await ChatConversation.findById(created._id)
      .populate("participantIds", this.getParticipantUserSelect())
      .populate("pinnedMessageIds")
      .lean();

    await publishToUsers(
      uniqueMembers.filter((u) => u !== actor.userId),
      "inbox-update",
      { conversationId: created._id.toString() }
    );

    return conv;
  }

  static async getMessages(
    userId: string,
    conversationId: string,
    options?: { since?: string; search?: string; bookmarkedOnly?: boolean }
  ) {
    await connectDB();
    await this.dispatchDueScheduledMessages(conversationId);

    const conv = await ChatConversation.findOne({
      _id: conversationId,
      participantIds: userId,
    }).lean();
    if (!conv) {
      throw new Error("Conversation not found or access denied");
    }

    const query: Record<string, unknown> = {
      conversationId,
      deletedFor: { $ne: userId },
      $or: [{ isDispatched: true }, { isDispatched: false, senderId: userId }],
    };

    if (options?.since) {
      const sinceDate = new Date(options.since);
      if (!isNaN(sinceDate.getTime())) {
        query.updatedAt = { $gt: sinceDate };
      }
    }

    if (options?.search && options.search.trim()) {
      const regex = new RegExp(options.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      query.$and = [
        {
          $or: [
            { text: regex },
            { "media.name": regex },
            { "requestMeta.title": regex },
            { "requestMeta.description": regex },
            { "taskRef.title": regex },
          ],
        },
      ];
    }

    if (options?.bookmarkedOnly) {
      query.bookmarkedBy = userId;
    }

    const messages = await ChatMessage.find(query)
      .populate("senderId", this.getParticipantUserSelect())
      .populate("requestMeta.decidedBy", "name role")
      .sort({ createdAt: 1 })
      .limit(200)
      .lean();

    // Also include scheduled messages authored by this user so Admin/Manager can view their scheduled queue
    const scheduledCount = await ChatMessage.countDocuments({
      conversationId,
      senderId: userId,
      isDispatched: false,
    });

    return { messages, scheduledCount };
  }

  static async getBookmarkedMessages(userId: string) {
    await connectDB();
    return ChatMessage.find({
      bookmarkedBy: userId,
      deletedFor: { $ne: userId },
      deletedForEveryone: false,
      isDispatched: true,
    })
      .populate("senderId", this.getParticipantUserSelect())
      .populate("conversationId", "type name")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
  }

  static async sendMessage(
    actor: AuthSession,
    payload: {
      conversationId: string;
      type?: "text" | "media" | "voice" | "request" | "task_card";
      text?: string;
      media?: IChatMessage["media"];
      requestMeta?: { title: string; description: string; approverRole?: "manager" | "admin" };
      taskId?: string;
      scheduledFor?: string;
    }
  ) {
    await connectDB();
    const conv = await ChatConversation.findOne({
      _id: payload.conversationId,
      participantIds: actor.userId,
    });
    if (!conv) throw new Error("Conversation not found or access denied");

    const msgType = payload.type || "text";
    let isDispatched = true;
    let scheduledDate: Date | null = null;

    if (payload.scheduledFor) {
      if (actor.role !== "admin" && actor.role !== "manager") {
        throw new Error("Only Admin or Manager can schedule messages");
      }
      const dt = new Date(payload.scheduledFor);
      if (isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
        throw new Error("Scheduled time must be in the future");
      }
      isDispatched = false;
      scheduledDate = dt;
    }

    let taskRef: IChatMessage["taskRef"] | undefined;
    if (msgType === "task_card") {
      if (actor.role !== "admin" && actor.role !== "manager") {
        throw new Error("Only Admin or Manager can attach task cards");
      }
      if (!payload.taskId) throw new Error("Task ID is required for task card");
      const t = await Task.findById(payload.taskId).lean();
      if (!t) throw new Error("Task not found");
      taskRef = {
        taskId: t._id,
        taskCode: t.taskId || `#${t._id.toString().slice(-6)}`,
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueDate: t.dueDate,
        progressPercentage: t.progressPercentage || 0,
      };
    }

    let requestMeta: IChatMessage["requestMeta"] | undefined;
    if (msgType === "request") {
      if (!payload.requestMeta?.title?.trim()) {
        throw new Error("Request title is required");
      }
      const approverRole: "manager" | "admin" =
        actor.role === "manager" ? "admin" : payload.requestMeta.approverRole || "manager";

      requestMeta = {
        title: payload.requestMeta.title.trim().slice(0, 140),
        description: (payload.requestMeta.description || "").trim().slice(0, 1000),
        approverRole,
        status: "pending",
      };
    }

    const created = await ChatMessage.create({
      conversationId: conv._id,
      senderId: actor.userId,
      type: msgType,
      text: (payload.text || "").trim(),
      media: payload.media,
      readBy: [actor.userId],
      scheduledFor: scheduledDate,
      isDispatched,
      taskRef,
      requestMeta,
    });

    const populated = await ChatMessage.findById(created._id)
      .populate("senderId", this.getParticipantUserSelect())
      .lean();

    if (isDispatched) {
      const now = new Date();
      const preview =
        (payload.text || "").trim() ||
        (msgType === "voice"
          ? "Voice Note"
          : msgType === "media"
          ? payload.media?.name || "Attachment"
          : msgType === "request"
          ? `Request: ${requestMeta?.title}`
          : msgType === "task_card"
          ? `Task: ${taskRef?.title}`
          : "Message");

      conv.lastMessage = {
        messageId: created._id.toString(),
        text: preview.slice(0, 140),
        senderId: actor.userId,
        senderName: actor.name,
        type: msgType,
        sentAt: now,
      };

      const recipientIds: string[] = [];
      const notifyIds: string[] = [];

      conv.participantStates = conv.participantStates.map((ps) => {
        const uid = ps.userId.toString();
        if (uid !== actor.userId) {
          ps.unreadCount = (ps.unreadCount || 0) + 1;
          recipientIds.push(uid);
          if (!ps.isMuted) notifyIds.push(uid);
        } else {
          ps.lastReadAt = now;
        }
        return ps;
      });
      await conv.save();

      // Instant Ably publish (non-blocking with automatic fallback)
      await publishChatEvent(`chat:${conv._id}`, "new-message", populated);
      await publishToUsers(recipientIds, "inbox-update", {
        conversationId: conv._id.toString(),
        lastMessage: conv.lastMessage,
      });

      const chatTitle = conv.type === "group" ? conv.name || "Group Chat" : actor.name;
      const chatLink = `/${actor.role === "admin" ? "employee" : "employee"}/chat`;
      await Promise.all(
        notifyIds.map(async (uid) => {
          const u = await User.findById(uid).select("role").lean();
          const rolePrefix = u?.role || "employee";
          return NotificationService.createNotification(
            uid,
            msgType === "request" ? `New Approval Request from ${actor.name}` : `New Message • ${chatTitle}`,
            `${actor.name}: ${preview.slice(0, 100)}`,
            `/${rolePrefix}/chat?c=${conv._id}`,
            "system"
          ).catch(() => {});
        })
      );
      void chatLink;
    }

    return populated;
  }

  static async markConversationRead(userId: string, conversationId: string) {
    await connectDB();
    const now = new Date();

    const conv = await ChatConversation.findOne({
      _id: conversationId,
      participantIds: userId,
    });
    if (!conv) throw new Error("Conversation not found");

    let hadUnread = false;
    conv.participantStates = conv.participantStates.map((ps) => {
      if (ps.userId.toString() === userId) {
        if ((ps.unreadCount || 0) > 0) hadUnread = true;
        ps.unreadCount = 0;
        ps.lastReadAt = now;
      }
      return ps;
    });
    await conv.save();

    const updateRes = await ChatMessage.updateMany(
      {
        conversationId,
        isDispatched: true,
        readBy: { $ne: userId },
      },
      { $addToSet: { readBy: userId } }
    );

    if (hadUnread || updateRes.modifiedCount > 0) {
      await publishChatEvent(`chat:${conversationId}`, "messages-read", {
        conversationId,
        readerId: userId,
        readAt: now.toISOString(),
      });
      await publishToUsers([userId], "inbox-update", { conversationId });
    }

    return { success: true };
  }

  static async editMessage(actor: AuthSession, messageId: string, newText: string) {
    await connectDB();
    const msg = await ChatMessage.findById(messageId);
    if (!msg) throw new Error("Message not found");
    if (msg.senderId.toString() !== actor.userId) {
      throw new Error("You can only edit your own messages");
    }
    if (msg.deletedForEveryone) {
      throw new Error("Cannot edit a deleted message");
    }

    msg.text = newText.trim();
    msg.isEdited = true;
    msg.editedAt = new Date();
    await msg.save();

    const populated = await ChatMessage.findById(msg._id)
      .populate("senderId", this.getParticipantUserSelect())
      .populate("requestMeta.decidedBy", "name role")
      .lean();

    await publishChatEvent(`chat:${msg.conversationId}`, "message-updated", populated);
    return populated;
  }

  static async deleteMessage(
    actor: AuthSession,
    messageId: string,
    mode: "me" | "everyone"
  ) {
    await connectDB();
    const msg = await ChatMessage.findById(messageId);
    if (!msg) throw new Error("Message not found");

    if (mode === "everyone") {
      if (msg.senderId.toString() !== actor.userId && actor.role !== "admin") {
        throw new Error("Only the sender or Admin can delete for everyone");
      }
      msg.deletedForEveryone = true;
      msg.text = "";
      msg.media = undefined;
      msg.isDispatched = true;
      await msg.save();

      const populated = await ChatMessage.findById(msg._id)
        .populate("senderId", this.getParticipantUserSelect())
        .lean();

      await publishChatEvent(`chat:${msg.conversationId}`, "message-deleted", {
        messageId: msg._id.toString(),
        mode: "everyone",
        message: populated,
      });
      return { success: true, mode: "everyone", message: populated };
    } else {
      await ChatMessage.findByIdAndUpdate(messageId, {
        $addToSet: { deletedFor: actor.userId },
      });
      return { success: true, mode: "me", messageId };
    }
  }

  static async bulkDeleteMessages(
    actor: AuthSession,
    messageIds: string[],
    mode: "me" | "everyone"
  ) {
    await connectDB();
    const uniqueIds = Array.from(new Set(messageIds.filter(Boolean)));
    if (uniqueIds.length === 0) return { success: true, mode, deletedIds: [] as string[] };

    if (mode === "me") {
      await ChatMessage.updateMany(
        { _id: { $in: uniqueIds } },
        { $addToSet: { deletedFor: actor.userId } }
      );
      return { success: true, mode: "me", deletedIds: uniqueIds };
    }

    const filter: Record<string, unknown> = { _id: { $in: uniqueIds } };
    if (actor.role !== "admin") {
      filter.senderId = actor.userId;
    }

    const eligibleMsgs = await ChatMessage.find(filter).select("_id conversationId").lean();
    const eligibleIds = eligibleMsgs.map((m) => m._id.toString());
    if (eligibleIds.length === 0) {
      throw new Error("No selected messages can be deleted for everyone");
    }

    await ChatMessage.updateMany(
      { _id: { $in: eligibleIds } },
      {
        $set: { deletedForEveryone: true, text: "", isDispatched: true },
        $unset: { media: 1 },
      }
    );

    const convIds = Array.from(new Set(eligibleMsgs.map((m) => m.conversationId.toString())));
    await Promise.all(
      convIds.map((cid) =>
        publishChatEvent(`chat:${cid}`, "messages-bulk-deleted", {
          messageIds: eligibleIds,
          mode: "everyone",
        })
      )
    );

    return { success: true, mode: "everyone", deletedIds: eligibleIds };
  }

  static async togglePinMessage(actor: AuthSession, messageId: string) {
    await connectDB();
    const msg = await ChatMessage.findById(messageId);
    if (!msg) throw new Error("Message not found");

    const conv = await ChatConversation.findOne({
      _id: msg.conversationId,
      participantIds: actor.userId,
    });
    if (!conv) throw new Error("Conversation access denied");

    const exists = conv.pinnedMessageIds.some((id) => id.toString() === messageId);
    if (exists) {
      conv.pinnedMessageIds = conv.pinnedMessageIds.filter((id) => id.toString() !== messageId);
    } else {
      conv.pinnedMessageIds.push(msg._id as any);
    }
    await conv.save();

    const updatedConv = await ChatConversation.findById(conv._id)
      .populate("pinnedMessageIds")
      .lean();

    await publishChatEvent(`chat:${conv._id}`, "pin-updated", {
      conversationId: conv._id.toString(),
      pinnedMessageIds: updatedConv?.pinnedMessageIds || [],
    });

    return { pinnedMessageIds: updatedConv?.pinnedMessageIds || [] };
  }

  static async toggleBookmark(userId: string, messageId: string) {
    await connectDB();
    const msg = await ChatMessage.findById(messageId);
    if (!msg) throw new Error("Message not found");

    const exists = msg.bookmarkedBy.some((id) => id.toString() === userId);
    if (exists) {
      msg.bookmarkedBy = msg.bookmarkedBy.filter((id) => id.toString() !== userId);
    } else {
      msg.bookmarkedBy.push(userId as any);
    }
    await msg.save();
    return { bookmarked: !exists, bookmarkedBy: msg.bookmarkedBy };
  }

  static async toggleMute(userId: string, conversationId: string) {
    await connectDB();
    const conv = await ChatConversation.findOne({
      _id: conversationId,
      participantIds: userId,
    });
    if (!conv) throw new Error("Conversation not found");

    let newMute = false;
    conv.participantStates = conv.participantStates.map((ps) => {
      if (ps.userId.toString() === userId) {
        ps.isMuted = !ps.isMuted;
        newMute = ps.isMuted;
      }
      return ps;
    });
    await conv.save();
    return { isMuted: newMute };
  }

  static async decideRequestMessage(
    actor: AuthSession,
    messageId: string,
    decision: "approved" | "rejected",
    reason?: string
  ) {
    await connectDB();
    const msg = await ChatMessage.findById(messageId);
    if (!msg || msg.type !== "request" || !msg.requestMeta) {
      throw new Error("Approval request message not found");
    }

    const reqRole = msg.requestMeta.approverRole;
    if (reqRole === "admin" && actor.role !== "admin") {
      throw new Error("Only Admin can approve or reject a Manager's request");
    }
    if (reqRole === "manager" && actor.role !== "manager" && actor.role !== "admin") {
      throw new Error("Only a Manager or Admin can approve or reject this request");
    }

    msg.requestMeta.status = decision;
    msg.requestMeta.decisionReason = (reason || "").trim().slice(0, 500);
    msg.requestMeta.decidedBy = actor.userId as any;
    msg.requestMeta.decidedAt = new Date();
    await msg.save();

    const populated = await ChatMessage.findById(msg._id)
      .populate("senderId", this.getParticipantUserSelect())
      .populate("requestMeta.decidedBy", "name role")
      .lean();

    await publishChatEvent(`chat:${msg.conversationId}`, "message-updated", populated);

    // Notify the sender of the decision
    const senderIdStr = msg.senderId.toString();
    const senderUser = await User.findById(senderIdStr).select("role").lean();
    const senderRole = senderUser?.role || "employee";

    await NotificationService.createNotification(
      senderIdStr,
      `Request ${decision === "approved" ? "Approved" : "Rejected"}`,
      `${actor.name} ${decision} your request "${msg.requestMeta.title}"${
        reason ? ` — Reason: ${reason}` : ""
      }`,
      `/${senderRole}/chat?c=${msg.conversationId}`,
      "system"
    ).catch(() => {});

    return populated;
  }
}

export default ChatService;
