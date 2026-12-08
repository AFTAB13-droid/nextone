import mongoose, { Schema, Model } from "mongoose";

export interface IChatMessage {
  _id?: string;
  conversationId: mongoose.Types.ObjectId | string;
  senderId: mongoose.Types.ObjectId | string;
  type: "text" | "media" | "voice" | "request" | "task_card";
  text: string;
  media?: {
    url: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
    kind: "image" | "pdf" | "voice" | "file";
  };
  isEdited: boolean;
  editedAt?: Date | null;
  deletedFor: (mongoose.Types.ObjectId | string)[];
  deletedForEveryone: boolean;
  readBy: (mongoose.Types.ObjectId | string)[];
  bookmarkedBy: (mongoose.Types.ObjectId | string)[];
  requestMeta?: {
    title: string;
    description: string;
    targetApproverId?: mongoose.Types.ObjectId | string;
    approverRole: "manager" | "admin";
    status: "pending" | "approved" | "rejected";
    decisionReason?: string;
    decidedBy?: mongoose.Types.ObjectId | string;
    decidedAt?: Date;
  };
  taskRef?: {
    taskId: mongoose.Types.ObjectId | string;
    taskCode?: string;
    title: string;
    status: string;
    priority: string;
    dueDate?: Date | string;
    progressPercentage?: number;
  };
  scheduledFor?: Date | null;
  isDispatched: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

const ChatMessageSchema = new Schema<IChatMessage>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: "ChatConversation",
      required: true,
      index: true,
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ["text", "media", "voice", "request", "task_card"],
      default: "text",
    },
    text: {
      type: String,
      default: "",
      trim: true,
    },
    media: {
      url: { type: String },
      name: { type: String },
      mimeType: { type: String },
      sizeBytes: { type: Number },
      kind: { type: String, enum: ["image", "pdf", "voice", "file"] },
    },
    isEdited: { type: Boolean, default: false },
    editedAt: { type: Date, default: null },
    deletedFor: [{ type: Schema.Types.ObjectId, ref: "User" }],
    deletedForEveryone: { type: Boolean, default: false },
    readBy: [{ type: Schema.Types.ObjectId, ref: "User" }],
    bookmarkedBy: [{ type: Schema.Types.ObjectId, ref: "User" }],
    requestMeta: {
      title: { type: String },
      description: { type: String },
      targetApproverId: { type: Schema.Types.ObjectId, ref: "User" },
      approverRole: { type: String, enum: ["manager", "admin"] },
      status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
      decisionReason: { type: String, default: "" },
      decidedBy: { type: Schema.Types.ObjectId, ref: "User" },
      decidedAt: { type: Date },
    },
    taskRef: {
      taskId: { type: Schema.Types.ObjectId, ref: "Task" },
      taskCode: { type: String },
      title: { type: String },
      status: { type: String },
      priority: { type: String },
      dueDate: { type: Date },
      progressPercentage: { type: Number },
    },
    scheduledFor: { type: Date, default: null, index: true },
    isDispatched: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

ChatMessageSchema.index({ conversationId: 1, isDispatched: 1, createdAt: 1 });
ChatMessageSchema.index({ isDispatched: 1, scheduledFor: 1 });

const ChatMessage: Model<IChatMessage> =
  mongoose.models.ChatMessage ||
  mongoose.model<IChatMessage>("ChatMessage", ChatMessageSchema);

export default ChatMessage;
