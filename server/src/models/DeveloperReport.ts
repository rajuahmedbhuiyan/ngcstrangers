import mongoose, { Schema } from "mongoose";

export const DEV_REPORT_MIN = 10;
export const DEV_REPORT_MAX = 2000;

/** An email address or a phone number (WhatsApp). */
export const isContact = (s: string) =>
  s.length <= 100 &&
  (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) || (/^\+?[\d\s()-]+$/.test(s) && /^\d{8,15}$/.test(s.replace(/\D/g, ""))));

/** "Report to developer" from the home menu. Read in the database, or by email (see emailDeveloper.ts). */
const developerReportSchema = new Schema({
  owner: { type: String, required: true, index: true },
  message: { type: String, required: true, minlength: DEV_REPORT_MIN, maxlength: DEV_REPORT_MAX },
  /** Where to answer, if they want an answer. */
  contact: String,
  at: { type: Date, default: Date.now },
});

export const DeveloperReport = mongoose.model("DeveloperReport", developerReportSchema);
