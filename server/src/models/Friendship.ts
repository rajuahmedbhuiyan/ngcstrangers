import mongoose, { Schema } from "mongoose";

/** Two people who both chose "Stay in touch". Members are anonymous browser ids. */
const friendshipSchema = new Schema(
  {
    members: { type: [String], required: true, index: true },
    key: { type: String, required: true, unique: true }, // sorted "a|b"
    lastMessage: {
      type: new Schema({ sender: String, text: String, at: Date }, { _id: false }),
      default: undefined,
    },
    // clientId -> when they last read the conversation
    reads: { type: Map, of: Date, default: {} },
    // clientId -> the profile they show others, so their friend sees it while they're offline too. Empty while hidden.
    profiles: {
      type: Map,
      of: new Schema({ name: String, gender: String, photo: String }, { _id: false }),
      default: undefined,
    },
  },
  { timestamps: true },
);

export const Friendship = mongoose.model("Friendship", friendshipSchema);
