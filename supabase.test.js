import { createClient } from "@supabase/supabase-js";
import { createAdapter } from "./supabase/adapter.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

test("Supabase RPC • доступ, доставка и приватность в PostgreSQL", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
 create role authenticated nologin;
 create role anon nologin;
 create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$
   select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
 $$;`);
  await db.exec(
    readFileSync("supabase/migrations/20261220000100_bez_mail.sql", "utf8"),
  );
  const a = randomUUID(),
    b = randomUUID(),
    c = randomUUID();
  await db.query("insert into auth.users values ($1),($2),($3)", [a, b, c]);
  const call = async (actor, op, p = {}) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      actor,
    ]);
    return (
      await db.query("select public.bez_mail($1,$2::jsonb) as result", [
        op,
        JSON.stringify(p),
      ])
    ).rows[0].result;
  };
  await db.exec("set role anon");
  await assert.rejects(call(a, "state"), /permission denied/);
  await db.exec("set role authenticated");
  await assert.rejects(call("", "state"), /login_required/);
  assert.deepEqual(await call(a, "state"), { needsHandle: true });
  await call(a, "claim", { handle: "Alice" });
  await assert.rejects(call(b, "claim", { handle: "alice" }), /handle_taken/);
  await call(b, "claim", { handle: "bob" });
  // Run the real SDK against an in-process auth stub and the PostgreSQL RPC.
  const client = createClient(
    "https://local-test.supabase.co",
    "sb_publishable_local_test",
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: async (url, options) => {
          const path = new URL(url).pathname;
          if (path === "/auth/v1/token")
            return Response.json({
              access_token: "local-access",
              refresh_token: "local-refresh",
              expires_in: 3600,
              token_type: "bearer",
              user: {
                id: c,
                email: "eve@example.org",
                user_metadata: { mail_handle: "eve" },
              },
            });
          assert.equal(path, "/rest/v1/rpc/bez_mail");
          assert.equal(
            new Headers(options.headers).get("Authorization"),
            "Bearer local-access",
          );
          const { op, payload } = JSON.parse(options.body);
          try {
            return Response.json(await call(c, op, payload));
          } catch (e) {
            return Response.json(
              { message: e.message, code: e.code },
              { status: 400 },
            );
          }
        },
      },
    },
  );
  const api = createAdapter(client);
  await assert.rejects(api("state"), /Войди/);
  await api("login", { email: "eve@example.org", password: "local-example" });
  const profile = await api("state");
  assert.deepEqual(profile.me, {
    email: "eve@example.org",
    handle: "eve",
    random: false,
    direct: true,
  });
  await api("settings", { direct: "on", random: "on" });
  assert.equal((await api("state")).me.random, true);
  await api("settings", { direct: "on" });
  for (const table of [
    "profiles",
    "threads",
    "boxes",
    "letters",
    "blocks",
    "reports",
    "drafts",
  ]) {
    await assert.rejects(
      db.query("select * from bez_private." + table),
      /permission denied/,
    );
  }
  const note = { to: "@bob", subject: "hey", stamp: 1, body: "hello" };
  const draft = await call(a, "draft", note);
  assert.equal((await call(b, "state")).drafts.length, 0);
  await assert.rejects(
    call(b, "draft", { ...note, draft: draft.id }),
    /unavailable/,
  );
  await assert.rejects(
    call(a, "send", { ...note, random: true }),
    /no_recipient/,
  );
  const thread = await call(a, "send", {
    ...note,
    draft: draft.id,
    author_id: c,
  });
  assert.equal((await call(a, "state")).drafts.length, 0);
  await assert.rejects(api("read", thread), /недоступен/);
  const inbox = await call(b, "state");
  assert.equal(inbox.mail[0].unread, true);
  assert.doesNotMatch(
    JSON.stringify(inbox),
    new RegExp("alice|" + a + "|" + b),
  );
  for (const op of ["read", "reply", "star", "hide", "report", "block"]) {
    await assert.rejects(
      call(c, op, { ...thread, body: "xyz", owner_id: b }),
      /unavailable/,
    );
  }
  assert.equal((await call(b, "read", thread)).letters[0].mine, false);
  await call(b, "reply", { ...thread, body: "hi" });
  const response = await call(a, "read", thread);
  assert.deepEqual(
    response.letters.map((x) => x.mine),
    [true, false],
  );
  assert.doesNotMatch(JSON.stringify(response), new RegExp("bob|" + b));
  await call(a, "star", thread);
  await call(a, "hide", { ...thread, hidden: true });
  assert.equal((await call(a, "state")).mail.length, 0);
  await call(a, "hide", { ...thread, hidden: false });
  assert.ok((await call(a, "state")).mail[0].star);
  await call(b, "settings", { random: "on" });
  await assert.rejects(call(a, "send", note), /no_recipient/);
  await call(a, "send", { ...note, random: true });
  assert.equal((await call(b, "state")).mail.length, 2);
  await call(b, "report", thread);
  await call(b, "block", thread);
  await assert.rejects(
    call(a, "reply", { ...thread, body: "x" }),
    /unavailable/,
  );
  await assert.rejects(
    call(a, "send", { ...note, random: true }),
    /no_recipient/,
  );
  await call(b, "unblock", (await call(b, "state")).blocks[0]);
  for (let i = 0; i < 10; i++)
    await call(a, "reply", { ...thread, body: "test" });
  await assert.rejects(
    call(a, "reply", { ...thread, body: "x" }),
    /rate_limited/,
  );
});
