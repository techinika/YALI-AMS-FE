// Database smoke test.
//
// Applies every migration and the seed to an in-memory PostgreSQL 18 (PGlite),
// then exercises the RLS policies and SECURITY DEFINER functions. Supabase-only
// pieces (auth/storage, Vault, cron and pg_net) are stubbed. pgvector and pgmq are real;
// the trigram index and citext extension are omitted.
//
// Run with `npm run db:test`.

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { pgmq } from "@electric-sql/pglite-pgmq";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const supabaseDir = path.resolve(here, "..", "supabase");

const bootstrap = `
create role anon; create role authenticated; create role service_role;
create schema if not exists auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  email_confirmed_at timestamptz,
  encrypted_password text,
  raw_app_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create or replace function auth.uid() returns uuid language sql stable as $fn$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub', '')::uuid
$fn$;
create schema if not exists storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean not null default false,
  created_at timestamptz not null default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text, owner uuid, created_at timestamptz not null default now()
);
create or replace function storage.foldername(text) returns text[] language sql immutable as $fn$
  select string_to_array(regexp_replace($1, '/+$', ''), '/')
$fn$;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
grant all on storage.objects to anon, authenticated;
grant all on storage.buckets to anon, authenticated;
create publication supabase_realtime;
create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated, service_role;
create extension vector with schema extensions;
create extension pgmq;
-- Record scheduler registrations and asynchronous HTTP requests in memory.
-- No external calls, production credentials or background processes in tests.
create schema cron;
create schema vault;
create schema net;
create table vault.decrypted_secrets(name text primary key,decrypted_secret text);
create table cron.job(jobname text primary key,schedule text,command text);
create function cron.schedule(text,text,text) returns bigint language sql as $fn$
  insert into cron.job values($1,$2,$3) on conflict(jobname) do update set schedule=$2,command=$3 returning 1::bigint
$fn$;
create table net.requests(id bigserial primary key,url text,headers jsonb,body jsonb);
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language sql as $fn$
  insert into net.requests(url,headers,body) values($1,$2,$3) returning id
$fn$;
set search_path=public,extensions;
`;

// PGlite has no extension control files, so extension statements and the
// indexes that depend on them are removed. Types are replaced with equivalents
// that keep the rest of the schema valid.
const adapt = (sql) =>
  sql
    .replace(/^\s*create\s+extension[^;]*;\s*$/gim, "")
    .replace(/\bcitext\b/g, "text")
    .replace(/create\s+index\s+if\s+not\s+exists\s+profiles_search_trgm_idx[^;]*;/gis, "")
    .replace(/\.\s*gin_trgm_ops/g, "");

const db = await PGlite.create({ extensions: { vector, pgmq } });
const testVector = JSON.stringify(Array(768).fill(0.1));
await db.exec(bootstrap);

let failures = 0;
const migrationSql = file => adapt(readFileSync(path.join(supabaseDir, "migrations", file), "utf8"));
for (const file of readdirSync(path.join(supabaseDir, "migrations")).filter((f) => f.endsWith(".sql")).sort()) {
  try {
    if (file === "20261222000001_matching.sql") {
      // Reproduce SQL Editor recovery when the earlier AI objects are absent
      // but communications and delivery already succeeded. Roll back the
      // fixture before exercising the normal migration order below.
      await db.transaction(async tx => {
        await tx.exec(`
          drop function public.check_ai_rate_limit(text,text,int,int);
          drop table public.ai_rate_limits;
          drop function public.match_groups_by_embedding(vector,int);
          drop function public.match_profiles_by_embedding(vector,uuid,int);
          drop function public.upsert_my_profile_embedding(vector);
          alter table public.conversations drop column embedding;
          insert into auth.users(id,email,email_confirmed_at) values(gen_random_uuid(),'upgrade@example.org',now());
        `);
        await tx.exec(migrationSql('20261222000002_communications.sql'));
        await tx.exec(migrationSql('20261222000003_delivery.sql'));
        // Also exercise db push --include-all against an installation where
        // the two older search upgrades are missing from migration history.
        await tx.exec('savepoint replay_search_upgrades');
        await tx.exec(migrationSql('20261208000001_ai_matchmaking_upgrades.sql'));
        await tx.exec(migrationSql('20261209000001_ai_matchmaking_search_upgrades.sql'));
        await tx.exec(migrationSql(file));
        await tx.exec(migrationSql('20261222000004_supabase_queues.sql'));
        const { rows: [upgrade] } = await tx.query(`select
          (select count(*)::int from public.match_documents) documents,
          (select count(*)::int from public.email_queue) emails,
          (select count(*)::int from public.profiles where content_updated_at=updated_at) preserved`);
        if (upgrade.documents !== 1 || upgrade.emails !== 0 || upgrade.preserved !== 1) throw Error('Out-of-order migration recovery failed');
        await tx.exec('rollback to savepoint replay_search_upgrades');
        await tx.exec(migrationSql(file));
        await tx.exec(migrationSql('20261222000004_supabase_queues.sql'));
        const { rows: [result] } = await tx.query(`select
          (select allowed from public.check_ai_rate_limit('test','legacy',1,60000)) as allowed,
          (select count(*)::int from public.match_documents) as documents,
          (select count(*)::int from public.email_queue) as emails`);
        if (!result.allowed || result.documents !== 1 || result.emails !== 0) throw Error('Matching recovery failed');
        await tx.rollback();
      });
      console.log('PASS matching and queue recovery without legacy AI objects');
    }
    await db.exec(migrationSql(file));
    console.log(`OK   ${file}`);
  } catch (error) {
    failures++;
    console.log(`FAIL ${file} :: ${String(error.message).split("\n")[0]}`);
  }
}
try {
  await db.exec(readFileSync(path.join(supabaseDir, "seed.sql"), "utf8"));
  console.log("OK   seed.sql");
} catch (error) {
  failures++;
  console.log(`FAIL seed.sql :: ${String(error.message).split("\n")[0]}`);
}

const alice = randomUUID();
const bob = randomUUID();
const carol = randomUUID();
await db.exec(`
  insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
    ('${alice}', 'alice@example.com', '{"first_name":"Alice","last_name":"A"}', now()),
    ('${bob}', 'bob@example.com', '{"first_name":"Bob","last_name":"B"}', now()),
    ('${carol}', 'carol@example.com', '{"first_name":"Carol","last_name":"C"}', now());
  update public.profiles set role = 'admin', phone = '123456789', phone_visible = true where id = '${alice}';
  update public.profiles set phone = '987654321', phone_visible = false where id = '${bob}';
`);

async function asUser(userId, fn) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims', $1, true)", [`{"sub":"${userId}"}`]);
    return fn(tx);
  });
}

let passed = 0;

async function check(name, fn, expectedError) {
  try {
    const result = await fn();
    if (expectedError) throw new Error(`expected an error containing "${expectedError}"`);
    passed++;
    console.log(`PASS ${name}`);
    return result;
  } catch (error) {
    const message = String(error.message ?? error).split("\n")[0];
    if (expectedError && message.toLowerCase().includes(expectedError.toLowerCase())) {
      passed++;
      console.log(`PASS ${name} (${message})`);
      return undefined;
    }
    failures++;
    console.log(`FAIL ${name} :: ${message}`);
    return undefined;
  }
}

await check(
  "non-admins cannot read another profile's phone",
  () => asUser(bob, (tx) => tx.query("select phone from public.profiles where id = $1", [alice])),
  "permission denied",
);

await check("owners can read their own contact", async () => {
  const { rows } = await asUser(bob, (tx) => tx.query("select * from public.get_profile_contact($1)", [bob]));
  if (rows[0]?.phone !== "987654321") throw new Error(`unexpected contact: ${JSON.stringify(rows)}`);
});

await check("opted-in contacts are visible, opted-out ones are not", async () => {
  const visible = await asUser(bob, (tx) => tx.query("select * from public.get_profile_contact($1)", [alice]));
  if (visible.rows[0]?.phone !== "123456789") throw new Error("opted-in phone not visible");
  const hidden = await asUser(carol, (tx) => tx.query("select * from public.get_profile_contact($1)", [bob]));
  if (hidden.rows[0]?.phone != null) throw new Error("opted-out phone leaked");
});

await check(
  "admin_export_members rejects non-admins",
  () => asUser(bob, (tx) => tx.query("select * from public.admin_export_members()")),
  "admin only",
);

await check("admin_export_members returns contacts and full profile columns for admins", async () => {
  await db.query(
    "update public.profiles set linkedin = 'https://linkedin.com/in/alice', twitter = 'https://x.com/alice', avatar_path = 'https://example.com/alice.png' where id = $1",
    [alice]
  );
  const { rows } = await asUser(alice, (tx) => tx.query("select * from public.admin_export_members()"));
  if (rows.length !== 3) throw new Error(`expected 3 rows, got ${rows.length}`);
  const aliceRow = rows.find((row) => row.id === alice);
  if (aliceRow?.phone !== "123456789") throw new Error("admin export lost contact");
  if (aliceRow?.linkedin !== "https://linkedin.com/in/alice") throw new Error("admin export lost linkedin");
  if (aliceRow?.twitter !== "https://x.com/alice") throw new Error("admin export lost twitter");
  if (aliceRow?.avatar_path !== "https://example.com/alice.png") throw new Error("admin export lost avatar_path");
  if (aliceRow?.role !== "admin") throw new Error("admin export lost role");
});

await check("dashboard_stats counts globally", async () => {
  const { rows } = await asUser(bob, (tx) => tx.query("select * from public.dashboard_stats()"));
  if (Number(rows[0]?.users) !== 3) throw new Error(`unexpected stats: ${JSON.stringify(rows[0])}`);
});

let directConversation;
await check("direct conversations are shared by both members", async () => {
  const created = await asUser(alice, (tx) =>
    tx.query("select public.get_or_create_direct_conversation($1) as id", [bob]),
  );
  directConversation = created.rows[0].id;
  await asUser(alice, (tx) =>
    tx.query("insert into public.messages (conversation_id, sender_id, content) values ($1, $2, $3)", [
      directConversation,
      alice,
      "hello bob",
    ]),
  );
  const { rows } = await asUser(bob, (tx) =>
    tx.query("select count(*)::int as n from public.messages where conversation_id = $1", [directConversation]),
  );
  if (rows[0].n !== 1) throw new Error("recipient cannot read the message");
});

await check("non-members cannot read private messages", async () => {
  const { rows } = await asUser(carol, (tx) =>
    tx.query("select count(*)::int as n from public.messages where conversation_id = $1", [directConversation]),
  );
  if (rows[0].n !== 0) throw new Error("non-member read a private message");
});

let groupId;
await check("group creation invites pending members", async () => {
  const created = await asUser(alice, (tx) =>
    tx.query("select public.create_group_conversation($1, $2, $3, $4) as id", ["Test group", null, [], [bob]]),
  );
  groupId = created.rows[0].id;
  const { rows } = await asUser(bob, (tx) =>
    tx.query("select type, name from public.list_my_conversations() where id = $1", [groupId]),
  );
  if (rows.length !== 1) throw new Error("invitee cannot see the group");
});

await check("pending members cannot read group messages", async () => {
  const { rows } = await asUser(bob, (tx) =>
    tx.query("select count(*)::int as n from public.messages where conversation_id = $1", [groupId]),
  );
  if (rows[0].n !== 0) throw new Error("pending member read group messages");
});

await check("activity trend returns one row per day", async () => {
  const { rows } = await asUser(bob, (tx) => tx.query("select * from public.dashboard_activity_trend(7)"));
  if (rows.length !== 7) throw new Error(`expected 7 rows, got ${rows.length}`);
});

await check("top members are ranked by message count", async () => {
  const { rows } = await asUser(carol, (tx) => tx.query("select * from public.dashboard_top_members(3)"));
  if (rows[0]?.id !== alice || Number(rows[0].message_count) !== 1) {
    throw new Error(`unexpected ranking: ${JSON.stringify(rows)}`);
  }
});

await check("activity logs stay admin-only", async () => {
  const { rows } = await asUser(bob, (tx) => tx.query("select count(*)::int as n from public.activity_logs"));
  if (rows[0].n !== 0) throw new Error("non-admin read activity logs");
});

await check("client-supplied role metadata cannot create an admin", async () => {
  const mallory = randomUUID();
  await db.exec(`
    insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
    values ('${mallory}', 'mallory@example.com', '{"role":"admin","first_name":"Mallory","last_name":"M"}', now());
  `);
  const { rows } = await db.query("select role from public.profiles where id = $1", [mallory]);
  await db.exec(`delete from auth.users where id = '${mallory}'`);
  if (rows[0]?.role !== "user") throw new Error(`role escalated to ${rows[0]?.role}`);
});

await check(
  "authenticated users cannot call check_ai_rate_limit",
  () => asUser(alice, (tx) => tx.query("select * from public.check_ai_rate_limit('ai_bio', 'user:test', 5, 60000)")),
  "permission denied",
);

await check("service_role check_ai_rate_limit enforces sliding window", async () => {
  await db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    const r1 = await tx.query("select * from public.check_ai_rate_limit('test_scope', 'user:alice', 2, 60000)");
    const r2 = await tx.query("select * from public.check_ai_rate_limit('test_scope', 'user:alice', 2, 60000)");
    const r3 = await tx.query("select * from public.check_ai_rate_limit('test_scope', 'user:alice', 2, 60000)");
    if (!r1.rows[0]?.allowed || !r2.rows[0]?.allowed) throw new Error("initial requests should be allowed");
    if (r3.rows[0]?.allowed !== false || Number(r3.rows[0]?.retry_after_sec) < 1) {
      throw new Error(`3rd request should be throttled: ${JSON.stringify(r3.rows[0])}`);
    }
  });
});

await check("stale profile embeddings clear automatically when bio changes", async () => {
  await db.query("update public.profiles set embedding = $2 where id = $1", [alice, testVector]);
  await db.query("update public.profiles set bio = 'Updated climate entrepreneur bio' where id = $1", [alice]);
  const { rows } = await db.query("select embedding, search_text from public.profiles where id = $1", [alice]);
  if (rows[0]?.embedding !== null) throw new Error("expected embedding to clear when indexed bio changed");
  if (!String(rows[0]?.search_text ?? "").includes("Updated climate entrepreneur bio")) {
    throw new Error("expected search_text to include updated bio");
  }
});

await check(
  "non-admins cannot read another member's profile activity timeline",
  () => asUser(bob, (tx) => tx.query("select * from public.list_profile_activity($1, 20, 0)", [alice])),
  "access denied",
);

await check("members see automatic profile and organization changes in their timeline", async () => {
  await asUser(bob, async (tx) => {
    await tx.query("update public.profiles set bio = 'Building clean water systems' where id = $1", [bob]);
    const orgRes = await tx.query(
      "insert into public.organizations (name, added_by) values ($1, $2) returning id",
      ["Kigali Water Works", bob],
    );
    const orgId = orgRes.rows[0].id;
    await tx.query(
      "insert into public.user_organizations (user_id, organization_id, relation, position) values ($1, $2, $3, $4)",
      [bob, orgId, "founded", "Director"],
    );
    await tx.query("delete from public.user_organizations where user_id = $1 and organization_id = $2", [bob, orgId]);
  });

  const { rows } = await asUser(bob, (tx) =>
    tx.query("select model, action, details from public.list_profile_activity($1, 20, 0)", [bob]),
  );
  const actions = rows.map((r) => r.action);
  if (!actions.includes("profile_updated")) throw new Error(`missing profile_updated: ${JSON.stringify(actions)}`);
  if (!actions.includes("organization_linked")) throw new Error(`missing organization_linked: ${JSON.stringify(actions)}`);
  if (!actions.includes("organization_removed")) throw new Error(`missing organization_removed: ${JSON.stringify(actions)}`);
});

await check("members can view another member's linked organizations but cannot modify them", async () => {
  let sharedOrgId;
  await asUser(bob, async (tx) => {
    const orgRes = await tx.query(
      "insert into public.organizations (name, added_by) values ($1, $2) returning id",
      ["Rwanda Innovation Hub", bob],
    );
    sharedOrgId = orgRes.rows[0].id;
    await tx.query(
      "insert into public.user_organizations (user_id, organization_id, relation, position) values ($1, $2, $3, $4)",
      [bob, sharedOrgId, "employed", "Engineer"],
    );
  });

  const readable = await asUser(carol, (tx) =>
    tx.query("select relation, position from public.user_organizations where user_id = $1 and organization_id = $2", [bob, sharedOrgId]),
  );
  if (readable.rows.length !== 1 || readable.rows[0].relation !== "employed") {
    throw new Error(`expected carol to read bob's organization link, got: ${JSON.stringify(readable.rows)}`);
  }

  let writeBlocked = false;
  try {
    await asUser(carol, (tx) =>
      tx.query(
        "insert into public.user_organizations (user_id, organization_id, relation) values ($1, $2, $3)",
        [bob, sharedOrgId, "founded"],
      ),
    );
  } catch {
    writeBlocked = true;
  }
  if (!writeBlocked) throw new Error("non-owner carol was allowed to insert user_organizations for bob");
});

await check("direct conversation overview resolves the peer profile name for both users", async () => {
  const { rows } = await asUser(bob, (tx) =>
    tx.query("select id, type, peer from public.list_my_conversations() where id = $1", [directConversation]),
  );
  if (rows.length !== 1 || rows[0].peer?.id !== alice || rows[0].peer?.first_name !== "Alice") {
    throw new Error(`expected Alice as direct conversation peer, got: ${JSON.stringify(rows)}`);
  }
});

await check(
  "non-admins are rejected from data-health, distribution, and queue summary RPCs",
  async () => {
    for (const fn of [
      "select * from public.admin_profile_data_health()",
      "select * from public.admin_cohort_distribution()",
      "select * from public.admin_track_distribution()",
      "select * from public.admin_sector_distribution()",
      "select * from public.admin_incomplete_members(null, null, null, 20)",
      "select * from public.admin_email_queue_summary()",
    ]) {
      let rejected = false;
      try {
        await asUser(bob, (tx) => tx.query(fn));
      } catch (err) {
        if (String(err.message ?? err).toLowerCase().includes("admin only")) rejected = true;
      }
      if (!rejected) throw new Error(`expected admin only rejection for ${fn}`);
    }
  },
);

await check("non-admins cannot read email_queue or broadcast_campaigns directly", async () => {
  await db.query(
    `insert into public.broadcast_campaigns (title, message, recipient_count, queued_email_count, created_by)
     values ('Smoke Campaign', 'Hello members', 1, 1, $1)`,
    [alice],
  );
  await db.query(
    `insert into public.email_queue (recipient_id, recipient_email, recipient_name, category, subject, body, status)
     values ($1, 'bob@example.com', 'Bob', 'announcement', 'Subj', 'Body', 'pending')`,
    [bob],
  );
  const qRows = await asUser(bob, (tx) => tx.query("select count(*)::int as n from public.email_queue"));
  const cRows = await asUser(bob, (tx) => tx.query("select count(*)::int as n from public.broadcast_campaigns"));
  if (qRows.rows[0].n !== 0 || cRows.rows[0].n !== 0) {
    throw new Error(`non-admin read queue/campaigns: ${qRows.rows[0].n}/${cRows.rows[0].n}`);
  }
});

await check("admin data-health and distribution RPCs compute completeness accurately", async () => {
  // Make Alice 100% complete (already has bio and org link needed? let's set location, track, cohort, org + sector)
  await db.query(
    `update public.profiles
     set bio = 'Experienced civic leader',
         country_id = 'RW',
         district_id = 'Kigali-1',
         sector_id = 'Kigali-1-10',
         cohort_id = 12,
         track_id = 'be'
     where id = $1`,
    [alice],
  );
  const orgRes = await db.query(
    `insert into public.organizations (name, added_by) values ('Alice Civic Lab', $1) returning id`,
    [alice],
  );
  await db.query(
    `insert into public.user_organizations (user_id, organization_id, relation, position) values ($1, $2, 'founded', 'Founder')`,
    [alice, orgRes.rows[0].id],
  );
  await db.query(
    `insert into public.user_organization_working_sectors (user_id, organization_id, working_sector_id) values ($1, $2, 'climate')`,
    [alice, orgRes.rows[0].id],
  );

  const health = await asUser(alice, (tx) => tx.query("select * from public.admin_profile_data_health()"));
  const row = health.rows[0];
  if (Number(row?.total_members) !== 3 || Number(row?.fully_complete_count) !== 1) {
    throw new Error(`unexpected health metrics: ${JSON.stringify(row)}`);
  }

  const cohorts = await asUser(alice, (tx) => tx.query("select * from public.admin_cohort_distribution()"));
  const c12 = cohorts.rows.find((r) => Number(r.cohort_id) === 12);
  if (!c12 || Number(c12.complete_count) !== 1) {
    throw new Error(`unexpected cohort distribution: ${JSON.stringify(cohorts.rows)}`);
  }

  const sectors = await asUser(alice, (tx) => tx.query("select * from public.admin_sector_distribution()"));
  const climate = sectors.rows.find((r) => r.sector_id === "climate");
  if (!climate || Number(climate.member_count) !== 1) {
    throw new Error(`unexpected sector distribution: ${JSON.stringify(sectors.rows)}`);
  }

  const incomplete = await asUser(alice, (tx) =>
    tx.query("select id, completeness_pct from public.admin_incomplete_members('track', null, null, 20)"),
  );
  if (!incomplete.rows.some((r) => r.id === carol)) {
    throw new Error(`expected carol in incomplete members missing track: ${JSON.stringify(incomplete.rows)}`);
  }
});

await check("members can update email opt-ins and reminder cron respects preferences + batch claim", async () => {
  await asUser(carol, (tx) =>
    tx.query(
      "update public.profiles set email_reminders_enabled = false, email_announcements_enabled = false where id = $1",
      [carol],
    ),
  );
  // Make bob and carol stale (> 6 months) and active
  await db.exec("alter table public.profiles disable trigger set_updated_at_profiles;");
  await db.query(
    "update public.profiles set content_updated_at = now() - interval '7 months', status = 'active' where id in ($1, $2)",
    [bob, carol],
  );
  await db.exec("alter table public.profiles enable trigger set_updated_at_profiles;");

  // Add a future scheduled email to verify claim_email_queue_batch skips future items
  await db.query(
    `insert into public.email_queue (recipient_id, recipient_email, recipient_name, category, subject, body, status, scheduled_for)
     values ($1, 'alice@example.com', 'Alice', 'announcement', 'Future', 'Later', 'pending', now() + interval '2 days')`,
    [alice],
  );

  let queuedCount = 0;
  await db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    const res = await tx.query("select public.generate_profile_update_notifications() as cnt");
    queuedCount = Number(res.rows[0]?.cnt ?? 0);
  });
  if (queuedCount < 2) {
    throw new Error(`expected at least 2 reminder notifications queued, got ${queuedCount}`);
  }

  const { rows: qAll } = await db.query(
    "select recipient_id, status from public.email_queue where category = 'profile_reminder'",
  );
  const bobQ = qAll.find((r) => r.recipient_id === bob);
  const carolQ = qAll.find((r) => r.recipient_id === carol);
  if (bobQ?.status !== "pending") throw new Error(`expected bob reminder email pending, got ${bobQ?.status}`);
  if (carolQ?.status !== "skipped") throw new Error(`expected carol opted-out email skipped, got ${carolQ?.status}`);

  await db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    const claimed = await tx.query("select * from public.claim_email_queue_batch(50)");
    if (claimed.rows.some((r) => r.subject === "Future")) {
      throw new Error("claim_email_queue_batch claimed a future-scheduled item");
    }
    if (!claimed.rows.some((r) => r.recipient_id === bob && r.category === "profile_reminder")) {
      throw new Error("claim_email_queue_batch did not claim bob's due reminder");
    }
  });
});

await check("silent imports, explicit invitation, activation and welcome are distinct events", async () => {
  const id = randomUUID();
  await db.query(`insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,encrypted_password) values($1,'new@example.org',now(),'{"ams_invited":true}','initial')`,[id]);
  const categories = async () => (await db.query('select category from email_queue where recipient_id=$1 order by category',[id])).rows.map(r=>r.category).join(',');
  if (await categories()) throw Error('silent import generated mail');
  await db.query('select queue_invitation($1)',[id]);
  await db.query('select queue_invitation($1)',[id]);
  await db.query('update auth.users set updated_at=now() where id=$1',[id]);
  if (await categories() !== 'invitation' || (await db.query('select status from profiles where id=$1',[id])).rows[0].status !== 'invited') throw Error('premature activation or duplicate');
  await db.query("update auth.users set encrypted_password='chosen' where id=$1",[id]);
  if (await categories() !== 'invitation,signup_welcome') throw Error('welcome not queued after password');
});

await check("campaign creation is idempotent; future posts stay private and can be cancelled", async () => {
  const id=randomUUID();
  const payload={title:'Scheduled test',message:'Hello [name]',sendInApp:true,sendEmail:true,audience:{status:'active'},scheduledFor:new Date(Date.now()+3600000).toISOString()};
  for(let i=0;i<2;i++) await db.query('select schedule_campaign($1,$2,$3)',[alice,id,JSON.stringify(payload)]);
  if((await db.query('select 1 from notifications where title=$1',[payload.title])).rows.length) throw Error('premature publication');
  await asUser(alice,tx=>tx.query('select change_campaign($1,null)',[id]));
  if((await db.query("select 1 from email_queue where campaign_id=$1 and status='pending'",[id])).rows.length) throw Error('cancel failed');
  payload.title='Publish once'; delete payload.scheduledFor;
  const nowId=randomUUID();
  for(let i=0;i<2;i++) await db.query('select schedule_campaign($1,$2,$3)',[alice,nowId,JSON.stringify(payload)]);
  if((await db.query('select 1 from notifications where title=$1 and receiver_id=$2',[payload.title,alice])).rows.length!==1) throw Error('duplicate publication');
});

await check("queue recovers abandoned jobs, rechecks consent and preserves early webhook events",async()=>{
  const id=randomUUID(), provider=randomUUID();
  await db.query(`insert into email_queue(id,recipient_id,recipient_email,category,subject,body,status,updated_at,attempts)
    values($1,$2,'carol@example.com','announcement','Example','body','processing',now()-interval '6 minutes',1)`,[id,carol]);
  const item=(await db.query('select * from claim_email_queue_batch(1,$1,null)',[id])).rows[0];
  if(item?.attempts!==2) throw Error('stale job not recovered');
  const decision=(await db.query('select delivery_recipient($1,$2) as r',[id,item.lease])).rows[0].r;
  if(!decision.reason?.includes('Opted out')) throw Error('ignored opt-out');
  await db.query("select record_delivery($1,'delivered',now())",[provider]);
  await db.query("update email_queue set provider_id=$1,delivery_state='accepted' where id=$2",[provider,id]);
  await db.query("select record_delivery($1,'delivery_delayed',now()-interval '1 hour')",[provider]);
  if((await db.query('select delivery_state from email_queue where id=$1',[id])).rows[0].delivery_state!=='delivered') throw Error('event ordering failed');
});

await check("AI budget and provider usage are shared and admin-only",async()=>{
  const first=await db.query("select reserve_ai_call('bedrock','nova','text',1) ok");
  const second=await db.query("select reserve_ai_call('gemini','flash','text',1) ok");
  if(!first.rows[0].ok || second.rows[0].ok) throw Error('unbounded provider calls');
  await db.query("select report_ai_tokens('bedrock','nova','text',19,22)");
  const admin=await asUser(alice,tx=>tx.query('select input_tokens,output_tokens from ai_usage'));
  const member=await asUser(bob,tx=>tx.query('select * from ai_usage'));
  if(Number(admin.rows[0].input_tokens)!==19 || Number(admin.rows[0].output_tokens)!==22 || member.rows.length) throw Error('invalid usage report');
});

await check("AI indexing respects consent, revisions, model isolation and content timestamps", async()=>{
  const bob = randomUUID();
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'fixture@example.org',now())",[bob]);
  await db.query("update profiles set bio='Education private@example.com',ai_topics_enabled=true where id=$1",[bob]);
  const source=(await db.query('select revision,topics,content_updated_at from match_documents join profiles on id=entity where id=$1',[bob])).rows[0];
  if(source.topics!=='education') throw Error(`unexpected external data: ${source.topics}`);
  const claimed = await db.query("select * from claim_match_documents('bedrock')");
  if(!claimed.rows.some(row=>row.entity===bob && row.revision===source.revision)) throw Error('missing backfill job');
  await db.query("select save_match_vector($1,$2,'bedrock',$3)",[bob,source.revision,testVector]);
  const matches = async model => (await db.query("select * from rank_matches($1,array['absent'],$2,$4) where entity=$3",[alice,model,bob,testVector])).rows;
  if(!(await matches('bedrock')).length || (await matches('gemini')).length) throw Error('model space mismatch');
  await db.query('update profiles set ai_topics_enabled=false where id=$1',[bob]);
  await db.query("select save_match_vector($1,$2,'bedrock',$3)",[bob,source.revision,testVector]);
  if((await matches('bedrock')).length) throw Error('stale vector accepted');
  if(String((await db.query('select content_updated_at from profiles where id=$1',[bob])).rows[0].content_updated_at)!==String(source.content_updated_at)) throw Error('preference changed activity');
  if(!(await db.query("select entity from rank_matches($1,array['education'],null,null) where entity=$2",[alice,bob])).rows.length) throw Error('local fallback broken');
  const rid=(await db.query("select record_matches($1,'education','','summary','local',$2) id",[alice,JSON.stringify([{kind:'user',entity:bob,score:80,reason:'Education'}])])).rows[0].id;
  if(!(await db.query('select id from matchmaking_items where request_id=$1',[rid])).rows.length) throw Error('missing history');
});

await check("Supabase Queues hides claimed mail, delays retries, and acknowledges completion", async () => {
  const id = randomUUID();
  await db.query(`insert into email_queue(id,recipient_id,recipient_email,category,subject,body)
    values($1,$2,'alice@example.com','announcement','Example','Private text')`,[id,alice]);
  const messages = async () => (await db.query(`select message,vt>clock_timestamp() hidden from pgmq.q_ams_email where message->>'id'=$1`,[id])).rows;
  const [queued] = await messages();
  if (queued.hidden || Object.keys(queued.message).join() !== 'id') throw Error('unexpected queue payload');
  const batch = await db.query('select * from claim_email_queue_batch(50)');
  if (!batch.rows.some(r=>r.id===id) || !(await messages())[0].hidden) throw Error('missing visibility timeout');
  await db.query("update email_queue set status='pending',scheduled_for=now()+interval '2 minutes' where id=$1",[id]);
  const retry = await messages();
  if (retry.length!==1 || !retry[0].hidden) throw Error('retry not delayed or duplicated');
  await db.query("update email_queue set scheduled_for=now() where id=$1",[id]);
  await db.query('select * from claim_email_queue_batch(1,$1,null)',[id]);
  await db.query("update email_queue set status='sent' where id=$1",[id]);
  if ((await messages()).length) throw Error('completed message not acknowledged');
});

await check("embedding jobs contain only revision IDs and disappear on opt-out", async () => {
  const id = randomUUID();
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'queue@example.org',now())",[id]);
  await db.query("update profiles set ai_topics_enabled=true,bio='Education' where id=$1",[id]);
  const { rows: [doc] } = await db.query('select revision from match_documents where entity=$1',[id]);
  const jobs = async () => (await db.query(`select message from pgmq.q_ams_embeddings where message->>'revision'=$1`,[doc.revision])).rows;
  const [job] = await jobs();
  if (Object.keys(job.message).join()!=='revision') throw Error('unexpected embedding payload');
  await db.query('update profiles set ai_topics_enabled=false where id=$1',[id]);
  if ((await jobs()).length) throw Error('withdrawn job still queued');
});

await check("Cron schedules resolve Vault secrets only at execution and target Supabase workers", async () => {
  await db.exec(`insert into vault.decrypted_secrets values ('ams_project_url','https://test.supabase.co/'),('ams_anon_key','gateway'),('ams_cron_secret','fixture-secret');
    insert into email_queue(recipient_email,category,subject,body) values('test@example.org','announcement','Cron','Body');`);
  const { rows } = await db.query('select jobname,command from cron.job');
  if (rows.length!==5) throw Error('missing schedules');
  for (const job of rows) await db.exec(job.command);
  const calls = (await db.query('select * from net.requests')).rows;
  if (calls.length!==2 || !calls.some(r=>r.body.action==='dispatch-email-queue')) throw Error('missing worker requests');
  for (const name of ['admin-members','embedding-worker']) {
    const request = calls.find(r=>r.url===`https://test.supabase.co/functions/v1/${name}`);
    if (request?.headers['x-cron-secret']!=='fixture-secret' || request.headers.Authorization!=='Bearer gateway') throw Error('wrong worker authentication');
  }
});

console.log(`\n${passed} checks passed, ${failures} failure(s)`);
await db.close();
if (failures > 0) process.exitCode = 1;
