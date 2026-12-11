/* Checks that shared lamps work. Never prints your Atlas link or family code.

   1. Database:  npm run check:db
      Reads MONGODB_URI from .env.local and tests the connection to Atlas.

   2. Live site: npm run check:site -- https://your-site.vercel.app
      Reads FAMILY_CODE from .env.local and asks the deployed site for its lamps.
      Add --post to also light one test lamp ("Lamp check"). */

const [mode, site] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const post = process.argv.includes("--post");
const ok = (msg) => console.log(`  OK    ${msg}`);
const bad = (msg, hint) => {
  console.log(`  FAIL  ${msg}`);
  if (hint) console.log(`        -> ${hint}`);
  process.exitCode = 1;
};

async function checkDb() {
  console.log("Checking the Atlas database...");
  const uri = process.env.MONGODB_URI;
  if (!uri) return bad("MONGODB_URI is not set", "add a line MONGODB_URI=your-atlas-link to .env.local in the project folder");
  if (!/^mongodb(\+srv)?:\/\//.test(uri)) return bad("MONGODB_URI does not start with mongodb+srv://", "copy the full link from Atlas: Connect > Drivers");
  ok("MONGODB_URI found");
  const { MongoClient } = await import("mongodb");
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    await client.db("admin").command({ ping: 1 });
    ok("connected to Atlas");
    const db = client.db(process.env.MONGODB_DB || "christmas");
    const n = await db.collection("lanterns").countDocuments();
    ok(`database "${db.databaseName}" has ${n} lamp${n === 1 ? "" : "s"}`);
  } catch (e) {
    const m = String(e?.message || e);
    if (/auth|Authentication/i.test(m)) bad("Atlas refused the username or password", "check Database Access in Atlas; use a password with only letters and numbers");
    else if (/ENOTFOUND|querySrv/i.test(m)) bad("could not find the cluster address", "copy the link again from Atlas: Connect > Drivers");
    else if (/timed out|Server selection/i.test(m)) bad("Atlas did not answer in time", "in Atlas, Network Access: add 0.0.0.0/0 (allow from anywhere)");
    else bad("could not connect", m.replace(/mongodb(\+srv)?:\/\/[^\s]+/g, "<link hidden>"));
  } finally {
    await client.close().catch(() => {});
  }
}

async function checkSite() {
  if (!site || !/^https?:\/\//.test(site)) return bad("give the site address", "npm run check:site -- https://your-site.vercel.app");
  const code = process.env.FAMILY_CODE;
  if (!code) return bad("FAMILY_CODE is not set", "put the same code you set in Vercel into .env.local");
  const url = `${site.replace(/\/+$/, "")}/api/lanterns`;
  console.log(`Checking ${url} ...`);
  const call = async (opts = {}) => {
    const res = await fetch(url, { ...opts, headers: { "x-family-code": code, "content-type": "application/json", ...(opts.headers || {}) } });
    let body = null;
    try {
      body = await res.json();
    } catch {
      /* not JSON */
    }
    return { res, body };
  };
  const explain = ({ res, body }) => {
    if (res.status === 403) return bad("the site says the family code is wrong", "FAMILY_CODE in Vercel and in .env.local must match exactly; redeploy after changing it");
    if (res.status === 503 && body?.error === "storage not set up") return bad("the site has no MONGODB_URI", "add it in Vercel > Settings > Environment Variables, then redeploy");
    if (res.status === 503) return bad("the site cannot reach Atlas", "open Vercel > Logs and look for 'lantern storage:'; often Network Access 0.0.0.0/0 is missing");
    if (res.status === 404 || !body) return bad(`no lamp server at this address (HTTP ${res.status})`, "check the address, and that the api folder was deployed");
    return bad(`unexpected answer (HTTP ${res.status})`, body?.error);
  };
  try {
    const got = await call();
    if (!got.res.ok || !Array.isArray(got.body?.lanterns)) return explain(got);
    ok(`site answered: ${got.body.lanterns.length} lamp${got.body.lanterns.length === 1 ? "" : "s"} shared`);
    const sc = await fetch(url.replace(/lanterns$/, "scores"), { headers: { "x-family-code": code } });
    const scBody = await sc.json().catch(() => null);
    if (sc.ok && Array.isArray(scBody?.top)) ok(`game leaderboard answered: ${scBody.top.length} player${scBody.top.length === 1 ? "" : "s"}`);
    else bad(`game leaderboard did not answer (HTTP ${sc.status})`, "check that api/scores.js was deployed; see Vercel > Logs for 'score storage:'");
    if (post) {
      const put = await call({ method: "POST", body: JSON.stringify({ name: "Lamp check", wish: "Testing the shared lamps" }) });
      if (!put.res.ok) return put.res.status === 429 ? bad("too many lamps from this computer just now", "wait 10 minutes") : explain(put);
      const again = await call();
      const found = again.body?.lanterns?.some((l) => l.name === "Lamp check");
      found ? ok("test lamp saved and read back") : bad("test lamp was saved but not read back");
    }
  } catch (e) {
    bad("could not reach the site", String(e?.message || e));
  }
}

if (mode === "db") await checkDb();
else if (mode === "site") await checkSite();
else console.log("Use: npm run check:db   or   npm run check:site -- https://your-site.vercel.app [--post]");
if (!process.exitCode) console.log("All good.");
