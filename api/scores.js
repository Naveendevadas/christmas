/* Family leaderboard for Santa's Sky Run.
   GET  /api/scores -> { top: [{ name, score, gifts, delivered, dist, t }] } best first
   POST /api/scores { name, score, gifts, delivered, dist, ms } -> { ok, best, rank, top }
   Each name keeps only its best run. Needs the family code; see _lib/common.js.

   The browser reports the score, so a determined person could fake one. The checks
   below only stop impossible numbers; this is a family board, not a tournament. */
import { clean, gate, json, mongoDb, readJson, storeError, underLimit, visitorOf } from "./_lib/common.js";

const TOP = 10;
const LIMIT = 30; // saved runs per visitor per 10 minutes
const MAX_SPEED = 52 * 1.45; // the game's top speed, boosted, in metres per second

const int = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : -1); // -1 = invalid

async function topList(db) {
  return db
    .collection("scores")
    .find({}, { projection: { _id: 0, name: 1, score: 1, gifts: 1, delivered: 1, dist: 1, t: 1 } })
    .sort({ score: -1, t: 1 })
    .limit(TOP)
    .toArray();
}

export async function GET(request) {
  const stop = gate(request);
  if (stop) return stop;
  try {
    return json({ top: await topList(await mongoDb()) });
  } catch (e) {
    return storeError("score", e);
  }
}

export async function POST(request) {
  const stop = gate(request);
  if (stop) return stop;
  const body = await readJson(request);
  if (!body) return json({ error: "bad request" }, 400);
  const name = clean(body.name, 24);
  const score = int(body.score);
  const gifts = int(body.gifts);
  const delivered = int(body.delivered);
  const dist = int(body.dist);
  const ms = int(body.ms);
  if (!name) return json({ error: "name needed" }, 400);
  if ([score, gifts, delivered, dist, ms].some((v) => v < 0) || score < 1) return json({ error: "bad numbers" }, 400);
  // impossible runs: further than the sleigh can fly in that time, or more points than the distance allows
  const plausible = dist <= (ms / 1000) * MAX_SPEED + 30 && score <= dist * 8 + 400 && ms <= 6 * 3600 * 1000;
  if (!plausible) return json({ error: "that run does not add up" }, 400);

  try {
    const db = await mongoDb();
    if (!(await underLimit(db, `score:${visitorOf(request)}`, LIMIT, 600))) return json({ error: "too many scores, try again later" }, 429);
    const scores = db.collection("scores");
    const key = name.toLowerCase();
    const prev = await scores.findOne({ _id: key });
    if (!prev || score > prev.score) {
      await scores.replaceOne({ _id: key }, { name, score, gifts, delivered, dist, t: Date.now() }, { upsert: true });
    }
    const best = Math.max(score, prev?.score ?? 0);
    const rank = (await scores.countDocuments({ score: { $gt: best } })) + 1;
    return json({ ok: true, best, rank, top: await topList(db) });
  } catch (e) {
    return storeError("score", e);
  }
}
