import mongoose, { Schema } from "mongoose";

export const REPORT_REASONS = ["spam", "harassment", "sexual", "hate", "underage", "other"] as const;

const reportSchema = new Schema(
  {
    reporterId: { type: String, required: true, index: true },
    reportedId: { type: String, required: true, index: true },
    roomId: { type: String, required: true },
    reason: { type: String, enum: REPORT_REASONS, required: true },
    details: { type: String, maxlength: 500 },
    // Recent messages as evidence, from the reporter's point of view.
    messages: [
      new Schema({ from: String, text: String, at: Date }, { _id: false }),
    ],
    status: { type: String, enum: ["open", "reviewed"], default: "open" },
  },
  { timestamps: true },
);

export const Report = mongoose.model("Report", reportSchema);
