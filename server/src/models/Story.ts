import mongoose, { Schema } from "mongoose";

/** Who can see a story: friends only, everyone, or (hidden) just its owner. */
export const AUDIENCES = ["friends", "everyone", "me"] as const;
export type Audience = (typeof AUDIENCES)[number];

/** A photo or video that's gone after a day. The files are in R2; stories.ts deletes both once it has expired. */
const storySchema = new Schema({
  owner: { type: String, required: true, index: true },
  /** What strangers see of the owner: their profile, kept up to date while the story is up. */
  author: {
    type: new Schema({ name: String, gender: String, photo: String }, { _id: false }),
    default: () => ({}),
  },
  /** The same on all of someone's stories: changing one changes the others. */
  audience: { type: String, enum: AUDIENCES, required: true },
  kind: { type: String, enum: ["image", "video"], required: true },
  key: { type: String, required: true },
  thumbKey: { type: String },
  bytes: { type: Number, required: true },
  w: { type: Number, required: true },
  h: { type: Number, required: true },
  /** Seconds (videos). */
  duration: { type: Number },
  at: { type: Date, required: true },
  expiresAt: { type: Date, required: true, index: true },
  /** One for each person. */
  reactions: { type: [new Schema({ by: String, emoji: String }, { _id: false })], default: [] },
  /** How many people opened it. */
  views: { type: Number, default: 0 },
  /** To count each person once. Scrambled, so it doesn't say who they are, and left out when stories are read. */
  viewers: { type: [String], default: [], select: false },
  /** Who reported it. Hidden from everyone else after a few. */
  reports: { type: [String], default: [] },
});

storySchema.index({ audience: 1, owner: 1, expiresAt: 1 });

export const Story = mongoose.model("Story", storySchema);

/** `viewer` doesn't want to see stories from `owner`. */
const storyMuteSchema = new Schema({
  viewer: { type: String, required: true },
  owner: { type: String, required: true },
});
storyMuteSchema.index({ viewer: 1, owner: 1 }, { unique: true });

export const StoryMute = mongoose.model("StoryMute", storyMuteSchema);
