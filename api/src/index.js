const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const SESSION_DAYS = 30;
const encoder = new TextEncoder();

function response(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...headers } });
}
function cors(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = (env.ALLOWED_ORIGIN || "").split(",").map(v => v.trim()).filter(Boolean);
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (origin && allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function jsonError(message, status = 400) { return response({ error: message }, status); }
async function body(request) {
  try { return await request.json(); } catch { return null; }
}
function randomToken(bytes = 32) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function passwordHash(password, salt = randomToken(16)) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(salt), iterations: 210000 }, key, 256);
  return { salt, hash: btoa(String.fromCharCode(...new Uint8Array(bits))) };
}
async function verifyPassword(password, salt, expected) {
  const result = await passwordHash(password, salt);
  return result.hash === expected;
}
function validEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function validText(value, max = 160) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}
async function createSession(db, userId) {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await db.prepare("INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), userId, await sha256(token), expires, new Date().toISOString()).run();
  return token;
}
async function currentUser(request, db) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return null;
  const hash = await sha256(token);
  const row = await db.prepare("SELECT users.id, users.email, users.display_name FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?")
    .bind(hash, new Date().toISOString()).first();
  return row ? { ...row, tokenHash: hash } : null;
}
async function requireUser(request, env) {
  const user = await currentUser(request, env.DB);
  return user;
}
function cleanRow(row) {
  if (!row) return row;
  const { user_id, ...safe } = row;
  return safe;
}
async function listOwned(db, table, userId) {
  const result = await db.prepare("SELECT * FROM " + table + " WHERE user_id = ? ORDER BY created_at DESC").bind(userId).all();
  return (result.results || []).map(cleanRow);
}
async function handle(request, env) {
  if (!env.DB) return jsonError("Database binding DB is not configured.", 503);
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;

  if (method === "GET" && path === "/api/health") {
    try { await env.DB.prepare("SELECT 1").first(); return response({ ok: true, service: "UniMate API" }); }
    catch { return jsonError("Database is not ready. Apply the D1 migration first.", 503); }
  }

  if (method === "POST" && path === "/api/auth/register") {
    const input = await body(request);
    if (!input || !validEmail(input.email) || typeof input.password !== "string" || input.password.length < 10 || input.password.length > 128 || !validText(input.display_name, 70)) {
      return jsonError("نام، ایمیل معتبر و گذرواژه حداقل ۱۰ کاراکتری لازم است.");
    }
    const email = input.email.trim().toLowerCase();
    const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    if (existing) return jsonError("این ایمیل قبلاً ثبت شده است.", 409);
    const { salt, hash } = await passwordHash(input.password);
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO users (id, email, display_name, password_salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, email, input.display_name.trim(), salt, hash, new Date().toISOString()).run();
    const token = await createSession(env.DB, id);
    return response({ token, user: { id, email, display_name: input.display_name.trim() } }, 201);
  }

  if (method === "POST" && path === "/api/auth/login") {
    const input = await body(request);
    if (!input || !validEmail(input.email) || typeof input.password !== "string") return jsonError("ایمیل یا گذرواژه نامعتبر است.", 401);
    const user = await env.DB.prepare("SELECT id, email, display_name, password_salt, password_hash FROM users WHERE email = ?")
      .bind(input.email.trim().toLowerCase()).first();
    if (!user || !(await verifyPassword(input.password, user.password_salt, user.password_hash))) return jsonError("ایمیل یا گذرواژه نامعتبر است.", 401);
    const token = await createSession(env.DB, user.id);
    return response({ token, user: { id: user.id, email: user.email, display_name: user.display_name } });
  }

  const user = await requireUser(request, env);
  if (method === "POST" && path === "/api/auth/logout") {
    if (user) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(user.tokenHash).run();
    return response({ ok: true });
  }
  if (method === "GET" && path === "/api/me") {
    return user ? response({ user: { id: user.id, email: user.email, display_name: user.display_name } }) : jsonError("برای ادامه وارد حساب شو.", 401);
  }
  if (!user) return jsonError("برای ادامه وارد حساب شو.", 401);

  const collections = {
    tasks: { table: "tasks", fields: ["title", "course", "due_date", "is_done"] },
    classes: { table: "classes", fields: ["name", "teacher", "day", "start_time", "end_time", "room"] },
    exams: { table: "exams", fields: ["title", "course", "exam_date", "exam_time"] }
  };
  for (const [route, config] of Object.entries(collections)) {
    const base = "/api/" + route;
    if (method === "GET" && path === base) return response({ items: await listOwned(env.DB, config.table, user.id) });
    if (method === "POST" && path === base) {
      const input = await body(request);
      if (!input || !validText(input[config.fields[0]], 180)) return jsonError("عنوان یا نام معتبر وارد کن.");
      const values = config.fields.map(field => {
        const value = input[field];
        if (field === "is_done") return value === true ? 1 : 0;
        return typeof value === "string" && value.length <= 180 ? value.trim() : "";
      });
      const id = crypto.randomUUID(), now = new Date().toISOString();
      await env.DB.prepare("INSERT INTO " + config.table + " (id, user_id, " + config.fields.join(", ") + ", created_at, updated_at) VALUES (" + Array(config.fields.length + 4).fill("?").join(", ") + ")")
        .bind(id, user.id, ...values, now, now).run();
      return response({ item: { id, ...Object.fromEntries(config.fields.map((f, i) => [f, values[i]])), created_at: now, updated_at: now } }, 201);
    }
    const match = path.match(new RegExp("^" + base + "/([a-f0-9-]{36})$"));
    if (match && method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM " + config.table + " WHERE id = ? AND user_id = ?").bind(match[1], user.id).run();
      return response({ deleted: (result.meta?.changes || 0) > 0 });
    }
    if (match && method === "PATCH") {
      const input = await body(request);
      if (!input || !Object.keys(input).some(k => config.fields.includes(k))) return jsonError("هیچ فیلد معتبری برای ویرایش ارسال نشده است.");
      const keys = Object.keys(input).filter(k => config.fields.includes(k));
      const values = keys.map(k => k === "is_done" ? (input[k] === true ? 1 : 0) : String(input[k] ?? "").trim().slice(0, 180));
      const sql = "UPDATE " + config.table + " SET " + keys.map(k => k + " = ?").join(", ") + ", updated_at = ? WHERE id = ? AND user_id = ?";
      await env.DB.prepare(sql).bind(...values, new Date().toISOString(), match[1], user.id).run();
      const item = await env.DB.prepare("SELECT * FROM " + config.table + " WHERE id = ? AND user_id = ?").bind(match[1], user.id).first();
      return item ? response({ item: cleanRow(item) }) : jsonError("مورد پیدا نشد.", 404);
    }
  }
  return jsonError("مسیر موردنظر پیدا نشد.", 404);
}
export default {
  async fetch(request, env) {
    const headers = cors(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    try {
      const result = await handle(request, env);
      const merged = new Headers(result.headers);
      for (const [key, value] of Object.entries(headers)) merged.set(key, value);
      merged.set("X-Content-Type-Options", "nosniff");
      merged.set("Cache-Control", "no-store");
      return new Response(result.body, { status: result.status, headers: merged });
    } catch (error) {
      return response({ error: "خطای داخلی سرور رخ داد." }, 500, headers);
    }
  }
};