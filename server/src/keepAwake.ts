/**
 * Render's free plan puts a server to sleep after 15 minutes without visitors, so visit ourselves every 12.
 * The request must go through the public address to count. Does nothing outside Render.
 */
export function keepAwake(url = process.env.RENDER_EXTERNAL_URL, everyMs = 12 * 60_000) {
  if (!url) return;
  console.log(`Keeping awake: pinging ${url}/health every ${everyMs / 60_000} minutes`);
  setInterval(async () => {
    try {
      const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) console.error("Keep-awake ping failed:", res.status);
    } catch (err) {
      console.error("Keep-awake ping failed:", (err as Error).message);
    }
  }, everyMs).unref();
}
