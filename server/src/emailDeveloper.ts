import { limitPer } from "./limits.js";

/** So nobody can fill the inbox, or use up what Resend allows in a day. The rest are only in the database. */
const allowEmail = limitPer(50, 24 * 60 * 60_000);

/**
 * Emails a "Report to developer" through Resend (https://resend.com). Needs RESEND_API_KEY and DEVELOPER_EMAIL;
 * without them nothing is sent. The report is already saved by then, so a failed email loses nothing.
 */
export async function emailDeveloper(message: string, contact: string) {
  const key = process.env.RESEND_API_KEY?.trim();
  const to = process.env.DEVELOPER_EMAIL?.trim();
  if (!key || !to || !allowEmail("all")) return;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        // Resend's own address: works without a domain, but only to the email the Resend account was made with.
        from: "NGC Strangers <onboarding@resend.dev>",
        to: [to],
        subject: "New report from NGC Strangers",
        text: `${message}\n\n---\n${contact ? `Wants a reply: ${contact}` : "No contact left."}`,
        ...(contact.includes("@") ? { reply_to: contact } : {}), // "Reply" in the inbox answers them
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) console.error(`Report email failed (${res.status}):`, (await res.text()).slice(0, 300));
  } catch (err) {
    console.error("Report email failed:", (err as Error).message);
  }
}
