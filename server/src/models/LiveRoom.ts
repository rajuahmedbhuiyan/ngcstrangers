import mongoose, { Schema } from "mongoose";

/**
 * Chats that were open when the server shut down, so people can carry on after a restart or deploy.
 * Written only at shutdown, deleted as soon as someone comes back, and expired after 15 minutes.
 */
const liveRoomSchema = new Schema({
  tokens: { type: [String], required: true, index: true },
  data: { type: Schema.Types.Mixed, required: true },
  createdAt: { type: Date, default: () => new Date(), expires: 15 * 60 },
});

export const LiveRoom = mongoose.model("LiveRoom", liveRoomSchema);
