/* The family link (…/?family=CODE) unlocks the shared lamps and the family leaderboard.
   The code is remembered in this browser after the first visit. Without it, or when the
   server cannot be reached, every call quietly returns null and the page carries on. */
const FAMILY_KEY = "xmas-family";
const NAME_KEY = "xmas-name";

const read = (k) => {
  try {
    return localStorage.getItem(k) || "";
  } catch {
    return "";
  }
};
const write = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private mode: fine, it just is not remembered */
  }
};

export function familyCode() {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("family");
    if (fromUrl) {
      write(FAMILY_KEY, fromUrl.slice(0, 64));
      return fromUrl.slice(0, 64);
    }
  } catch {
    /* no URL access: fall through */
  }
  return read(FAMILY_KEY);
}

// the name typed last time (wish form or leaderboard), shared by both
export const savedName = () => read(NAME_KEY);
export const saveName = (n) => write(NAME_KEY, n);

// GET or POST a family endpoint; resolves to the JSON answer, or null
export async function familyApi(path, body) {
  const code = familyCode();
  if (!code) return null;
  try {
    const res = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: { "x-family-code": code, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return data?.error ? { error: data.error, status: res.status } : null;
    return data;
  } catch {
    return null;
  }
}
