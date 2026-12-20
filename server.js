import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import {
  randomBytes,
  randomUUID,
  createHash,
  timingSafeEqual,
  scrypt,
} from "node:crypto";
import { promisify } from "node:util";
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const derive = promisify(scrypt);
const dir = process.env.DATA_DIR || "data";
mkdirSync(dir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(join(dir, "post.sqlite"));
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, handle TEXT UNIQUE,email TEXT UNIQUE, salt TEXT, hash BLOB, random INTEGER DEFAULT 0, direct INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid INTEGER REFERENCES users, expires INTEGER);
CREATE TABLE IF NOT EXISTS threads(id TEXT PRIMARY KEY, a INTEGER REFERENCES users, b INTEGER REFERENCES users, subject TEXT, stamp INTEGER);
CREATE TABLE IF NOT EXISTS letters(seq INTEGER PRIMARY KEY, thread TEXT REFERENCES threads, author INTEGER REFERENCES users, body TEXT, time INTEGER);
CREATE INDEX IF NOT EXISTS by_thread ON letters(thread,seq);
CREATE TABLE IF NOT EXISTS boxes(uid INTEGER REFERENCES users, thread TEXT REFERENCES threads, star INTEGER DEFAULT 0, unread INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0, PRIMARY KEY(uid,thread));
CREATE TABLE IF NOT EXISTS blocks(id TEXT PRIMARY KEY, uid INTEGER REFERENCES users, other INTEGER REFERENCES users, UNIQUE(uid,other));
CREATE TABLE IF NOT EXISTS reports(uid INTEGER REFERENCES users, thread TEXT REFERENCES threads, time INTEGER, PRIMARY KEY(uid,thread));
CREATE TABLE IF NOT EXISTS drafts(uid INTEGER REFERENCES users,id TEXT, content TEXT,time INTEGER, PRIMARY KEY(uid,id));
`);
const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);
function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    fn();
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function check(ok, message = "Проверь поля", status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
const digest = (s) => createHash("sha256").update(s).digest("hex");
function str(s, max, min = 0) {
  check(typeof s === "string" && s.trim().length >= min && s.length <= max);
  return s.trim();
}
const limits = new Map();
function rate(key, max) {
  const now = Date.now();
  let entry = limits.get(key);
  if (!entry || entry.until <= now)
    limits.set(key, (entry = { n: 0, until: now + 60000 }));
  check(++entry.n <= max, "Слишком часто. Подожди минуту", 429);
}
setInterval(() => {
  for (const [k, v] of limits) if (v.until < Date.now()) limits.delete(k);
  run("DELETE FROM sessions WHERE expires<=?", Date.now());
}, 60000).unref();
const ttl = 30 * 86400;
const files = {
  "/index.html": "text/html",
  "/app.js": "text/javascript",
  "/style.css": "text/css",
  "/assets.js": "text/javascript",
  "/fonts.css": "text/css",
  "/art.js": "text/javascript",
  "/demo.js": "text/javascript",
  "/logo.svg": "image/svg+xml",
};
const assets = new Map(
  Object.keys(files).map((path) => [
    path,
    readFileSync(new URL("./public" + path, import.meta.url)),
  ]),
);
const server = createServer(async (req, res) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  const path = req.url.split("?")[0];
  if (req.method === "GET") {
    const file = path === "/" ? "/index.html" : path;
    if (!assets.has(file)) {
      res.writeHead(404);
      return res.end();
    }
    res.setHeader("Content-Type", files[file] + "; charset=utf-8");
    return res.end(assets.get(file));
  }
  res.setHeader("Content-Type", "application/json");
  const send = (o = {}) => res.end(JSON.stringify(o));
  try {
    check(
      req.method === "POST" &&
        path.startsWith("/api/") &&
        req.headers["content-type"] === "application/json" &&
        req.headers["x-post"] === "1",
      "Неверный запрос",
      403,
    );
    if (req.headers.origin)
      check(
        req.headers.origin ===
          (process.env.ORIGIN || "http://" + req.headers.host),
        "Проверь адрес сайта",
        403,
      );
    let input = "",
      size = 0;
    req.setEncoding("utf8");
    for await (const chunk of req) {
      size += chunk.length;
      check(size <= 32000);
      input += chunk;
    }
    const p = JSON.parse(input);
    check(p && typeof p === "object");
    const action = path.slice(5);
    const token = digest(
      req.headers.cookie?.match(/(?:^|; *)post=([a-f0-9]{64})(?:;|$)/)?.[1] ||
        "",
    );
    const cookie = (s, age) =>
      res.setHeader(
        "Set-Cookie",
        "post=" +
          s +
          "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
          age +
          (process.env.ORIGIN?.startsWith("https:") ? "; Secure" : ""),
      );
    if (["login", "register"].includes(action)) {
      rate("auth" + req.socket.remoteAddress, 30);
      const email = str(p.email, 254, 5).toLowerCase();
      check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Проверь почту");
      check(
        typeof p.password === "string" &&
          p.password.length >= 10 &&
          p.password.length <= 200,
        "Пароль от 10 до 200 символов",
      );
      const user = one("SELECT * FROM users WHERE email=?", email);
      const salt =
        action === "login" && user
          ? user.salt
          : randomBytes(16).toString("hex");
      const hash = await derive(p.password, salt, 64);
      let uid;
      if (action === "register") {
        const handle = str(p.handle, 24).toLowerCase();
        check(
          /^[a-z0-9_]{3,24}$/.test(handle),
          "Адрес от 3 до 24 символов, латиница, цифры или _",
        );
        check(
          !one("SELECT id FROM users WHERE email=? OR handle=?", email, handle),
          "Почта или адрес уже заняты",
        );
        uid = run(
          "INSERT INTO users(handle,email,salt,hash) VALUES (?,?,?,?)",
          handle,
          email,
          salt,
          hash,
        ).lastInsertRowid;
      } else {
        check(
          user && timingSafeEqual(hash, user.hash),
          "Неверная почта или пароль",
          401,
        );
        uid = user.id;
      }
      const sid = randomBytes(32).toString("hex");
      run("DELETE FROM sessions WHERE token=?", token);
      run(
        "INSERT INTO sessions VALUES (?,?,?)",
        digest(sid),
        uid,
        Date.now() + ttl * 1000,
      );
      cookie(sid, ttl);
      return send();
    }
    const me = one(
      "SELECT id,handle,email,random,direct FROM users JOIN sessions ON id=uid WHERE token=? AND expires>?",
      token,
      Date.now(),
    );
    check(me, "Войди в почту", 401);
    const uid = me.id;
    if (action === "logout") {
      run("DELETE FROM sessions WHERE token=?", token);
      cookie("", 0);
      return send();
    }
    if (action === "state") {
      const mail = all(
        `SELECT t.id,t.subject,t.stamp,b.star,b.unread,l.time,l.body,l.author=? AS mine,
 EXISTS(SELECT 1 FROM letters x WHERE x.thread=t.id AND x.author=?) AS sent,
 EXISTS(SELECT 1 FROM letters x WHERE x.thread=t.id AND x.author<>?) AS inbox
 FROM boxes b JOIN threads t ON b.thread=t.id JOIN letters l ON l.seq=(SELECT max(seq) FROM letters WHERE thread=t.id)
 WHERE b.uid=? AND b.hidden=0 ORDER BY l.seq DESC`,
        uid,
        uid,
        uid,
        uid,
      );
      const drafts = all(
        "SELECT * FROM drafts WHERE uid=? ORDER BY time DESC",
        uid,
      ).map((d) => ({
        ...JSON.parse(d.content),
        id: d.id,
        time: d.time,
        draft: true,
      }));
      const blocks = all("SELECT id FROM blocks WHERE uid=?", uid);
      delete me.id;
      return send({ me, mail, drafts, blocks });
    }
    if (action === "settings") {
      run(
        "UPDATE users SET direct=?,random=? WHERE id=?",
        +!!p.direct,
        +!!p.random,
        uid,
      );
      return send();
    }
    if (action === "unblock") {
      run("DELETE FROM blocks WHERE uid=? AND id=?", uid, str(p.id, 36));
      return send();
    }
    if (action === "discard") {
      run("DELETE FROM drafts WHERE uid=? AND id=?", uid, str(p.id, 36));
      return send();
    }
    const exclusion =
      "NOT EXISTS (SELECT 1 FROM blocks WHERE (uid=? AND other=u.id) OR (other=? AND uid=u.id))";
    let id, other;
    if (action === "send" || action === "draft") {
      const subject = str(p.subject, 100),
        body = str(p.body, 4000),
        to = str(p.to, 32).replace(/^@/, "").toLowerCase(),
        random = !!p.random,
        stamp = p.stamp;
      check(Number.isInteger(stamp) && stamp >= 0 && stamp < 6);
      const draft = str(p.draft || "", 36);
      if (action === "draft") {
        const key = draft || randomUUID();
        run(
          "INSERT OR REPLACE INTO drafts VALUES(?,?,?,?)",
          uid,
          key,
          JSON.stringify({ subject, body, to, random, stamp }),
          Date.now(),
        );
        return send({ id: key });
      }
      rate("mail" + uid, 12);
      check(body, "Напиши письмо");
      const target = random
        ? one(
            "SELECT id FROM users u WHERE u.id<>? AND random=1 AND " +
              exclusion +
              " ORDER BY random() LIMIT 1",
            uid,
            uid,
            uid,
          )
        : one(
            "SELECT id FROM users u WHERE handle=? AND direct=1 AND u.id<>? AND " +
              exclusion,
            to,
            uid,
            uid,
            uid,
          );
      check(
        target,
        random ? "Пока нет доступных получателей" : "Этот адрес недоступен",
      );
      id = randomUUID();
      other = target.id;
      transaction(() => {
        run(
          "INSERT INTO threads VALUES (?,?,?,?,?)",
          id,
          uid,
          other,
          subject || "Без темы",
          stamp,
        );
        run(
          "INSERT INTO boxes(uid,thread) VALUES (?,?),(?,?)",
          uid,
          id,
          other,
          id,
        );
        deliver(body);
        run("DELETE FROM drafts WHERE uid=? AND id=?", uid, draft);
      });
      return send({ id });
    }
    function deliver(body) {
      run(
        "INSERT INTO letters(thread,author,body,time) VALUES(?,?,?,?)",
        id,
        uid,
        body,
        Date.now(),
      );
      run("UPDATE boxes SET hidden=0,unread=(uid<>?) WHERE thread=?", uid, id);
    }
    id = str(p.id, 36);
    const thread = one(
      "SELECT t.* FROM threads t JOIN boxes b ON b.thread=t.id WHERE t.id=? AND b.uid=?",
      id,
      uid,
    );
    check(thread, "Письмо недоступно", 404);
    other = thread.a === uid ? thread.b : thread.a;
    switch (action) {
      case "read":
        run("UPDATE boxes SET unread=0 WHERE uid=? AND thread=?", uid, id);
        return send({
          letters: all(
            "SELECT author=? AS mine,body,time FROM letters WHERE thread=? ORDER BY seq",
            uid,
            id,
          ),
        });
      case "reply":
        rate("mail" + uid, 12);
        check(
          one(
            "SELECT id FROM users u WHERE id=? AND " + exclusion,
            other,
            uid,
            uid,
          ),
          "Диалог недоступен",
        );
        transaction(() => deliver(str(p.body, 4000, 1)));
        break;
      case "star":
        run("UPDATE boxes SET star=1-star WHERE uid=? AND thread=?", uid, id);
        break;
      case "hide":
        run(
          "UPDATE boxes SET hidden=? WHERE uid=? AND thread=?",
          +!!p.hidden,
          uid,
          id,
        );
        break;
      case "report":
        run("INSERT OR IGNORE INTO reports VALUES(?,?,?)", uid, id, Date.now());
        break;
      case "block":
        run(
          "INSERT OR IGNORE INTO blocks VALUES(?,?,?)",
          randomUUID(),
          uid,
          other,
        );
        break;
      default:
        check(false, "Нет такого действия", 404);
    }
    send();
  } catch (e) {
    res.statusCode = e.status || (e instanceof SyntaxError ? 400 : 500);
    if (res.statusCode === 500) console.error(e.code || e.name);
    send({ error: e.status ? e.message : "Не удалось обработать запрос" });
  }
});
server.listen(
  Number(process.env.PORT || 3000),
  process.env.HOST || "127.0.0.1",
  () => console.log("Почта запущена, порт " + server.address().port),
);
