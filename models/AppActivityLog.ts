import mongoose, { Schema, Model } from "mongoose";

export interface IAppActivityItem {
  key: string;
  appName: string;
  windowTitle: string;
  activeSeconds: number;
  idleSeconds: number;
  lastSeenAt: Date;
}

export interface IAppActivityLog {
  _id?: string;
  userId: mongoose.Types.ObjectId | string;
  date: string; // YYYY-MM-DD
  screenCount?: number;
  currentApp?: {
    appName: string;
    windowTitle: string;
    isIdle: boolean;
    updatedAt: Date;
  };
  items: IAppActivityItem[];
  createdAt?: Date;
  updatedAt?: Date;
}

const AppActivityItemSchema = new Schema<IAppActivityItem>(
  {
    key: { type: String, required: true },
    appName: { type: String, required: true },
    windowTitle: { type: String, default: "" },
    activeSeconds: { type: Number, default: 0, min: 0 },
    idleSeconds: { type: Number, default: 0, min: 0 },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const AppActivityLogSchema = new Schema<IAppActivityLog>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    date: {
      type: String,
      required: true,
      index: true,
    },
    screenCount: {
      type: Number,
      default: 1,
    },
    currentApp: {
      appName: { type: String, default: "" },
      windowTitle: { type: String, default: "" },
      isIdle: { type: Boolean, default: false },
      updatedAt: { type: Date, default: Date.now },
    },
    items: {
      type: [AppActivityItemSchema],
      default: [],
    },
  },
  { timestamps: true }
);

AppActivityLogSchema.index({ userId: 1, date: -1 }, { unique: true });

const AppActivityLog: Model<IAppActivityLog> =
  mongoose.models.AppActivityLog ||
  mongoose.model<IAppActivityLog>("AppActivityLog", AppActivityLogSchema);

export default AppActivityLog;
