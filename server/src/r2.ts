import { AwsClient } from "aws4fetch";

/** Cloudflare R2, where photos are kept. The bucket is public: anyone who has a file's address can open it. */

const { R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL } = process.env;

/** null when it isn't set up (or the endpoint is mistyped): the rest of the server still runs. */
const r2 =
  R2_ENDPOINT && R2_BUCKET && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_PUBLIC_URL && URL.canParse(R2_ENDPOINT)
    ? {
        client: new AwsClient({
          accessKeyId: R2_ACCESS_KEY_ID,
          secretAccessKey: R2_SECRET_ACCESS_KEY,
          service: "s3",
          region: "auto",
          retries: 2,
        }),
        // Cloudflare shows the endpoint with the bucket on the end; either form works.
        bucket: `${new URL(R2_ENDPOINT).origin}/${R2_BUCKET}`,
        publicUrl: R2_PUBLIC_URL.replace(/\/+$/, ""),
      }
    : null;
if (!r2) {
  console.log("Cloudflare R2 is off (see .env.example): no profile photos or stories, and friends' photos go in the database");
}

export const r2Ready = r2 !== null;
export const publicUrl = (key: string) => `${r2!.publicUrl}/${key}`;

async function request(method: "GET" | "PUT" | "DELETE", key: string, init?: RequestInit, ms = 10_000) {
  if (!r2) throw new Error("R2 isn't set up");
  const res = await r2.client.fetch(`${r2.bucket}/${key}`, { ...init, method, signal: AbortSignal.timeout(ms) });
  if (!res.ok && !(method === "GET" && res.status === 404)) {
    throw new Error(`R2 ${method} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
  return res;
}

export async function putFile(key: string, data: Buffer, type: string, cacheControl: string) {
  const headers = { "Content-Type": type, "Cache-Control": cacheControl };
  // Bigger files get longer: a 10 MB video shouldn't fail on a slow moment.
  await request("PUT", key, { body: new Uint8Array(data), headers }, data.length > 1024 * 1024 ? 60_000 : 10_000);
}
export const putWebp = (key: string, webp: Buffer, cacheControl: string) =>
  putFile(key, webp, "image/webp", cacheControl);

const HOUR_MS = 60 * 60_000;
/**
 * A link to open one file directly, for 2 to 3 hours. It's the same for everyone who asks within the hour, so browsers
 * can use the copy they already have.
 */
export async function signedUrl(key: string): Promise<string> {
  if (!r2) throw new Error("R2 isn't set up");
  const hour = new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS);
  const datetime = hour.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const url = `${r2.bucket}/${key}?X-Amz-Expires=${3 * 3600}`;
  return (await r2.client.sign(url, { aws: { signQuery: true, datetime } })).url;
}

/** The file, or null if there is none. */
export async function getFile(key: string): Promise<Buffer | null> {
  const res = await request("GET", key);
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

/** Deletes in the background, a few at a time. Problems are only logged. */
export async function removeFiles(keys: string[]) {
  for (let i = 0; i < keys.length; i += 10) {
    const batch = keys.slice(i, i + 10).map((key) => request("DELETE", key));
    for (const r of await Promise.allSettled(batch)) {
      if (r.status === "rejected") console.error("photo delete failed", r.reason);
    }
  }
}
