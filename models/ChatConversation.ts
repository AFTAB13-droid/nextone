import mongoose, { Schema, Model } from "mongoose";

export interface IParticipantState {
  userId: mongoose.Types.ObjectId | string;
  unreadCount: number;
  isMuted: boolean;
  lastReadAt?: Date;
}

export interface IChatConversation {
  _id?: string;
  type: "direct" | "group";
  directKey?: string;
  name?: string;
  description?: string;
  createdBy: mongoose.Types.ObjectId | string;
  participantIds: (mongoose.Types.ObjectId | string)[];
  participantStates: IParticipantState[];
  pinnedMessageIds: (mongoose.Types.ObjectId | string)[];
  lastMessage?: {
    messageId?: string;
    text: string;
    senderId: string;
    senderName: string;
    type: string;
    sentAt: Date;
  };
  createdAt?: Date;
  updatedAt?: Date;
}

const ParticipantStateSchema = new Schema<IParticipantState>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    unreadCount: { type: Number, default: 0, min: 0 },
    isMuted: { type: Boolean, default: false },
    lastReadAt: { type: Date, default: null },
  },
  { _id: false }
);

const ChatConversationSchema = new Schema<IChatConversation>(
  {
    type: {
      type: String,
      enum: ["direct", "group"],
      required: true,
    },
    directKey: {
      type: String,
      unique: true,
      sparse: true,
    },
    name: {
      type: String,
      trim: true,
      default: "",
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    participantIds: [
      {
        type: Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true,
      },
    ],
    participantStates: {
      type: [ParticipantStateSchema],
      default: [],
    },
    pinnedMessageIds: [
      {
        type: Schema.Types.ObjectId,
        ref: "ChatMessage",
      },
    ],
    lastMessage: {
      messageId: { type: String, default: "" },
      text: { type: String, default: "" },
      senderId: { type: String, default: "" },
      senderName: { type: String, default: "" },
      type: { type: String, default: "text" },
      sentAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

ChatConversationSchema.index({ participantIds: 1, updatedAt: -1 });

const ChatConversation: Model<IChatConversation> =
  mongoose.models.ChatConversation ||
  mongoose.model<IChatConversation>("ChatConversation", ChatConversationSchema);

export default ChatConversation;
