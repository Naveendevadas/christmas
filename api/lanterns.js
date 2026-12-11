/* Shared wish lanterns.
   GET  /api/lanterns  -> { lanterns: [{ name, wish, t }] } oldest first
   POST /api/lanterns  { name, wish } -> { ok: true }
   Needs the family code; see _lib/common.js. */
import { clean, gate, json, mongoDb, readJson, storeError, underLimit, visitorOf } from "./_lib/common.js";

const KEEP = 200; // stored
const SHOW = 40; // sent to the page (it shows at most 40)
const LIMIT = 6; // lanterns per visitor per 10 minutes

export async function GET(request) {
  const stop = gate(request);
  if (stop) return stop;
  try {
    const db = await mongoDb();
    const docs = await db
      .collection("lanterns")
      .find({}, { projection: { _id: 0, name: 1, wish: 1, t: 1 } })
      .sort({ t: -1 })
      .limit(SHOW)
      .toArray();
    return json({ lanterns: docs.reverse() });
  } catch (e) {
    return storeError("lantern", e);
  }
}

export async function POST(request) {
  const stop = gate(request);
  if (stop) return stop;
  const body = await readJson(request);
  if (!body) return json({ error: "bad request" }, 400);
  const name = clean(body.name, 24);
  const wish = clean(body.wish, 80);
  if (!name || !wish) return json({ error: "name and wish needed" }, 400);
  try {
    const db = await mongoDb();
    if (!(await underLimit(db, visitorOf(request), LIMIT, 600))) return json({ error: "too many lanterns, try again later" }, 429);
    const lanterns = db.collection("lanterns");
    await lanterns.insertOne({ name, wish, t: Date.now() });
    // keep only the newest KEEP
    const old = await lanterns.find({}, { projection: { t: 1 } }).sort({ t: -1 }).skip(KEEP).limit(1).toArray();
    if (old.length) await lanterns.deleteMany({ t: { $lte: old[0].t } });
    return json({ ok: true });
  } catch (e) {
    return storeError("lantern", e);
  }
}
