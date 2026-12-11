/* Shared by the lantern and score endpoints. The leading underscore keeps Vercel
   from turning this folder into an endpoint of its own.

   Storage: MongoDB Atlas, through MONGODB_URI (the Vercel Marketplace integration adds it).
   Vercel's own disk is read-only and wiped between runs, so a file cannot hold data.
   Every request needs the family code (header x-family-code) to match FAMILY_CODE. */
import { createHash, timingSafeEqual } from "node:crypto";

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

let mongo; // reused across requests while the function stays warm
export async function mongoDb() {
  if (!mongo) {
    mongo = (async () => {
      const { MongoClient } = await import("mongodb");
      const client = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 5 });
      await client.connect();
      const db = client.db(process.env.MONGODB_DB || "christmas");
      // rate-limit entries delete themselves when they expire
      await db.collection("ratelimit").createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });
      await db.collection("lanterns").createIndex({ t: -1 });
      await db.collection("scores").createIndex({ score: -1 });
      return db;
    })().catch((e) => {
      mongo = undefined; // try again on the next request
      throw e;
    });
  }
  return mongo;
}

export const hasStore = () => Boolean(process.env.MONGODB_URI);

export function codeOk(request) {
  const want = process.env.FAMILY_CODE || "";
  const got = request.headers.get("x-family-code") || "";
  if (!want) return false; // no code set: stay closed rather than open to everyone
  const a = Buffer.from(want);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

// plain text only, no control characters, trimmed to a limit
export const clean = (v, max) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";

// a hashed visitor id for rate limits, so no raw IP address is stored
export const visitorOf = (request) => {
  const ip = (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
  return createHash("sha256").update(`xmas:${ip}`).digest("hex").slice(0, 32);
};

// true while this visitor is under `limit` actions per `windowSec` for this key
export async function underLimit(db, key, limit, windowSec) {
  const rl = await db.collection("ratelimit").findOneAndUpdate(
    { _id: key },
    { $inc: { n: 1 }, $setOnInsert: { expireAt: new Date(Date.now() + windowSec * 1000) } },
    { upsert: true, returnDocument: "after" },
  );
  return (rl?.n ?? rl?.value?.n ?? 1) <= limit;
}

export const storeError = (what, e) => {
  console.error(`${what} storage:`, e?.message || e);
  return json({ error: "storage error" }, 503);
};

// the checks every request starts with; returns a Response to send back, or null to go on
export function gate(request) {
  if (!codeOk(request)) return json({ error: "family code needed" }, 403);
  if (!hasStore()) return json({ error: "storage not set up" }, 503);
  return null;
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
