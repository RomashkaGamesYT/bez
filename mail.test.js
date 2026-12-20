import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test(
  "Доставка, анонимность, настройки и права доступа",
  { timeout: 15000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "bez-"));
    const child = spawn(process.execPath, ["server.js"], {
      env: {
        ...process.env,
        HOST: "127.0.0.1",
        PORT: "0",
        DATA_DIR: dir,
        ORIGIN: "",
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    t.after(async () => {
      if (child.exitCode === null) {
        child.kill();
        await once(child, "exit");
      }
      rmSync(dir, { recursive: true, force: true });
    });
    const port = Number(
      String((await once(child.stdout, "data"))[0])
        .trim()
        .split(" ")
        .at(-1),
    );
    const root = "http://127.0.0.1:" + port;
    assert.equal((await fetch(root)).status, 200);
    assert.equal((await fetch(root + "/data/post.sqlite")).status, 404);
    function client() {
      let cookie = "";
      return async (action, p = {}, status = 200) => {
        const res = await fetch(root + "/api/" + action, {
          method: "POST",
          headers: {
            cookie,
            "X-Post": "1",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(p),
        });
        if (res.headers.has("set-cookie"))
          cookie = res.headers.get("set-cookie").split(";")[0];
        const data = await res.json();
        assert.equal(res.status, status, action + " " + data.error);
        return data;
      };
    }
    const a = client(),
      b = client(),
      c = client();
    const account = (handle) => ({
      handle,
      email: handle + "@example.com",
      password: "1234password5678",
    });
    await a("state", {}, 401);
    await a("register", account("alice"));
    await b("register", account("bobby"));
    await c("register", account("third"));
    const mail = { to: "bobby", subject: "Hello", body: "Hi!", stamp: 1 };
    const draft = await a("draft", mail);
    assert.equal((await b("state")).drafts.length, 0);
    const thread = await a("send", { ...mail, draft: draft.id });
    assert.equal((await a("state")).drafts.length, 0);
    const box = await b("state");
    assert.equal(box.mail[0].unread, 1);
    assert.doesNotMatch(JSON.stringify(box), /alice/);
    for (const act of ["read", "reply", "hide", "block", "star", "report"])
      await c(act, thread, 404);
    const received = await b("read", thread);
    assert.deepEqual(Object.keys(received.letters[0]).sort(), [
      "body",
      "mine",
      "time",
    ]);
    await b("reply", { ...thread, body: "hey" });
    assert.doesNotMatch(JSON.stringify(await a("state")), /bobby/);
    assert.equal((await a("read", thread)).letters[1].body, "hey");
    await a("star", thread);
    await a("hide", { ...thread, hidden: true });
    assert.equal((await a("state")).mail.length, 0);
    await a("hide", { ...thread, hidden: false });
    assert.equal((await a("state")).mail[0].star, 1);
    await a("send", { ...mail, random: true }, 400);
    await b("settings", { direct: false, random: true });
    await a("send", mail, 400);
    await a("send", { ...mail, random: true });
    assert.equal((await b("state")).mail.length, 2);
    await b("report", thread);
    await b("block", thread);
    await a("reply", { ...thread, body: "test" }, 400);
    await b("unblock", (await b("state")).blocks[0]);
    await a("reply", { ...thread, body: "test" });
    await a("logout");
    await a("state", {}, 401);
    await a("login", account("alice"));
    assert.equal((await a("state")).mail.length, 2);
  },
);
