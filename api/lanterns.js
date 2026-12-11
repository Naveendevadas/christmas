/* Shared wish lanterns.
   GET  /api/lanterns  -> { lanterns: [{ name, wish, t }] } oldest first
   POST /api/lanterns  { name, wish } -> { ok: true }
   Both need the family code (header x-family-code) to match the FAMILY_CODE env var,
   so only people with the family link can see or add lanterns.

   Storage: MongoDB Atlas, through MONGODB_URI (the Vercel Marketplace integration adds it).
   Vercel's own disk is read-only and wiped between runs, so a file cannot hold lanterns. */
import { createHash, timingSafeEqual } from "node:crypto";

const KEEP = 200; // stored
const SHOW = 40; // sent to the page (it shows at most 40)
const LIMIT = 6; // lanterns per visitor per 10 minutes
const WINDOW = 600; // seconds

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

/* ---------- MongoDB ---------- */
let mongo; // reused across requests while the function stays warm
async function mongoDb() {
  if (!mongo) {
    mongo = (async () => {
      const { MongoClient } = await import("mongodb");
      const client = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 5 });
      await client.connect();
      const db = client.db(process.env.MONGODB_DB || "christmas");
      // rate-limit entries delete themselves when they expire
      await db.collection("ratelimit").createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });
      await db.collection("lanterns").createIndex({ t: -1 });
      return db;
    })().catch((e) => {
      mongo = undefined; // try again on the next request
      throw e;
    });
  }
  return mongo;
}
const mongoStore = {
  async list() {
    const db = await mongoDb();
    const docs = await db
      .collection("lanterns")
      .find({}, { projection: { _id: 0, name: 1, wish: 1, t: 1 } })
      .sort({ t: -1 })
      .limit(SHOW)
      .toArray();
    return docs.reverse();
  },
  async add(item, visitor) {
    const db = await mongoDb();
    const rl = await db.collection("ratelimit").findOneAndUpdate(
      { _id: visitor },
      { $inc: { n: 1 }, $setOnInsert: { expireAt: new Date(Date.now() + WINDOW * 1000) } },
      { upsert: true, returnDocument: "after" },
    );
    if ((rl?.n ?? rl?.value?.n ?? 1) > LIMIT) return false;
    const lanterns = db.collection("lanterns");
    await lanterns.insertOne({ ...item });
    // keep only the newest KEEP
    const old = await lanterns.find({}, { projection: { t: 1 } }).sort({ t: -1 }).skip(KEEP).limit(1).toArray();
    if (old.length) await lanterns.deleteMany({ t: { $lte: old[0].t } });
    return true;
  },
};

const pickStore = () => (process.env.MONGODB_URI ? mongoStore : null);

/* ---------- requests ---------- */
function codeOk(request) {
  const want = process.env.FAMILY_CODE || "";
  const got = request.headers.get("x-family-code") || "";
  if (!want) return false; // no code set: stay closed rather than open to everyone
  const a = Buffer.from(want);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

// plain text only, no control characters, trimmed to the form's limits
const clean = (v, max) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";

// a hashed visitor id for the rate limit, so no raw IP address is stored
const visitorOf = (request) => {
  const ip = (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
  return createHash("sha256").update(`xmas:${ip}`).digest("hex").slice(0, 32);
};

const storeError = (e) => {
  console.error("lantern storage:", e?.message || e);
  return json({ error: "storage error" }, 503);
};

export async function GET(request) {
  if (!codeOk(request)) return json({ error: "family code needed" }, 403);
  const store = pickStore();
  if (!store) return json({ error: "storage not set up" }, 503);
  try {
    return json({ lanterns: await store.list() });
  } catch (e) {
    return storeError(e);
  }
}

export async function POST(request) {
  if (!codeOk(request)) return json({ error: "family code needed" }, 403);
  const store = pickStore();
  if (!store) return json({ error: "storage not set up" }, 503);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad request" }, 400);
  }
  const name = clean(body?.name, 24);
  const wish = clean(body?.wish, 80);
  if (!name || !wish) return json({ error: "name and wish needed" }, 400);
  try {
    const ok = await store.add({ name, wish, t: Date.now() }, visitorOf(request));
    return ok ? json({ ok: true }) : json({ error: "too many lanterns, try again later" }, 429);
  } catch (e) {
    return storeError(e);
  }
}
