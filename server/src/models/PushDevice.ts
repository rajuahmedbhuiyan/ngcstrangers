import mongoose, { Schema } from "mongoose";

/** A browser that gets friend messages as notifications while the site is closed. Its owner is an anonymous browser id. */
const pushDeviceSchema = new Schema({
  owner: { type: String, required: true, index: true },
  /** The address its browser maker gave it. Only for sending to this one browser. */
  endpoint: { type: String, required: true, unique: true },
  /** Messages are encrypted with these, so nobody on the way can read them. */
  keys: { type: new Schema({ p256dh: String, auth: String }, { _id: false }), required: true },
  /** Friendships muted in this browser. */
  muted: { type: [String], default: [] },
  at: { type: Date, required: true },
});

export const PushDevice = mongoose.model("PushDevice", pushDeviceSchema);
