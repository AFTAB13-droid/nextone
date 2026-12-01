import mongoose, { Schema, Model } from "mongoose";

export interface IScreenSignal {
  _id?: string;
  sessionId: string;
  targetUserId: mongoose.Types.ObjectId | string;
  adminId: mongoose.Types.ObjectId | string;
  status: "pending" | "answered" | "stopped";
  screenIndex?: number;
  offer?: string; // JSON stringified RTCSessionDescriptionInit
  answer?: string; // JSON stringified RTCSessionDescriptionInit
  adminIceCandidates: string[];
  employeeIceCandidates: string[];
  createdAt: Date;
  updatedAt: Date;
}

const ScreenSignalSchema = new Schema<IScreenSignal>(
  {
    sessionId: { type: String, required: true, unique: true, index: true },
    targetUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    adminId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    status: {
      type: String,
      enum: ["pending", "answered", "stopped"],
      default: "pending",
      index: true,
    },
    screenIndex: { type: Number, default: 0 },
    offer: { type: String },
    answer: { type: String },
    adminIceCandidates: { type: [String], default: [] },
    employeeIceCandidates: { type: [String], default: [] },
  },
  { timestamps: true }
);

// Auto-expire signaling documents after 5 minutes to keep DB clean
ScreenSignalSchema.index({ createdAt: 1 }, { expireAfterSeconds: 300 });

const ScreenSignal: Model<IScreenSignal> =
  mongoose.models.ScreenSignal ||
  mongoose.model<IScreenSignal>("ScreenSignal", ScreenSignalSchema);

export default ScreenSignal;
