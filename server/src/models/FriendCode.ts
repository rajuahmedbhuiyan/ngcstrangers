import mongoose, { Schema } from "mongoose";

/** A short id people can give each other to become friends. Their real (secret) id can't be found from it. */
const friendCodeSchema = new Schema({
  owner: { type: String, required: true, unique: true },
  code: { type: String, required: true, unique: true },
});

export const FriendCode = mongoose.model("FriendCode", friendCodeSchema);
