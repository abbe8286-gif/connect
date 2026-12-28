// Applies every migration to an in-memory Postgres (PGlite) with a stand-in for Supabase's
// auth schema, then checks ownership isolation and data rules from plan section 5.1.
// Run: npm run test:db
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const migrationsDir = join(import.meta.dirname, '..', 'migrations')
const migration = readdirSync(migrationsDir)
  .filter((file) => file.endsWith('.sql'))
  .sort()
  .map((file) => readFileSync(join(migrationsDir, file), 'utf8'))
  .join('\n')
const db = new PGlite()
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
let failures = 0

function check(name, ok, detail = '') {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

async function expectError(name, sql, pattern) {
  try {
    await db.exec(sql)
    check(name, false, 'no error raised')
  } catch (error) {
    check(name, pattern.test(error.message), error.message)
  }
}

async function as(user, fn, aal = 'aal1') {
  await db.exec(`set role authenticated;
    select set_config('request.jwt.claim.sub', '${user}', false);
    select set_config('request.jwt.claims', '${JSON.stringify({ sub: user, aal })}', false);`)
  try {
    return await fn()
  } finally {
    await db.exec('reset role;')
  }
}

const one = async (sql) => (await db.query(sql)).rows[0]
const rows = async (sql) => (await db.query(sql)).rows

// Minimal stand-in for the Supabase auth schema and roles.
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null);
  grant usage on schema public, auth to authenticated, anon;
  grant execute on function auth.uid(), auth.jwt() to authenticated, anon;

  -- Minimal stand-in for Supabase Storage (buckets, objects with RLS, foldername()).
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean not null default false,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
    name text not null, owner uuid default auth.uid());
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to authenticated, anon;
  grant select, insert, update, delete on storage.objects to authenticated;
`)
await db.exec(migration)
await db.exec(`
  grant select, insert, update, delete on all tables in schema public to authenticated;
  insert into auth.users (id, email) values ('${A}', 'a@test'), ('${B}', 'b@test');
`)
check('migration applies', true)

const defaults = await one(`select (select count(*) from stages where owner_id='${A}')::int as stages,
  (select count(*) from expense_categories where owner_id='${A}')::int as cats,
  (select base_currency from profiles where id='${A}') as cur`)
check('new user gets profile, 10 stages, 7 categories', defaults.stages === 10 && defaults.cats === 7 && defaults.cur === 'SEK', JSON.stringify(defaults))

const stageA = (await one(`select id from stages where owner_id='${A}' and position=1`)).id
const stageA2 = (await one(`select id from stages where owner_id='${A}' and position=2`)).id
const stageB = (await one(`select id from stages where owner_id='${B}' and position=1`)).id
const catA = (await one(`select id from expense_categories where owner_id='${A}' and position=1`)).id

await as(A, async () => {
  const c = await one(`insert into connections (display_name, stage_id) values ('Robin', '${stageA}') returning id, owner_id`)
  check('owner_id defaults to auth.uid()', c.owner_id === A)
  const events = await rows(`select * from stage_events where connection_id='${c.id}'`)
  check('insert writes initial stage event', events.length === 1 && events[0].from_stage_id === null)

  await db.exec(`select change_connection_stage('${c.id}', '${stageA2}', 'Replied')`)
  const latest = await one(`select from_stage_id, to_stage_id, reason from stage_events where connection_id='${c.id}' order by changed_at desc, from_stage_id nulls last limit 1`)
  check('change_connection_stage records reason', latest.reason === 'Replied' && latest.from_stage_id === stageA && latest.to_stage_id === stageA2, JSON.stringify(latest))

  await db.exec(`update connections set stage_id='${stageA}' where id='${c.id}'`)
  const count = (await one(`select count(*)::int n from stage_events where connection_id='${c.id}'`)).n
  check('direct stage update is also logged', count === 3)
  const plainReason = await one(`select reason from stage_events where connection_id='${c.id}' and from_stage_id='${stageA2}'`)
  check('reason does not leak into later changes', plainReason.reason === null)

  const updated = await db.query(`update stage_events set reason='edited' where connection_id='${c.id}'`)
  check('stage history is append-only for the owner', updated.affectedRows === 0)

  await expectError('cannot reference another owner\'s stage', `insert into connections (display_name, stage_id) values ('X', '${stageB}')`, /foreign key/)
  await expectError('cannot insert rows for another owner', `insert into connections (owner_id, display_name, stage_id) values ('${B}', 'X', '${stageB}')`, /row-level security/)

  const c2 = (await one(`insert into connections (display_name, stage_id) values ('Sam', '${stageA}') returning id`)).id
  const d1 = (await one(`insert into dates (connection_id, starts_at, status) values ('${c.id}', now(), 'completed') returning id`)).id
  const e = await one(`insert into expenses (connection_id, date_id, category_id, amount, currency, exchange_rate) values ('${c.id}', '${d1}', '${catA}', 25, 'EUR', 11.5) returning base_amount`)
  check('base_amount is generated from the recorded rate', Number(e.base_amount) === 287.5, String(e.base_amount))
  await expectError('expense date must belong to the expense connection', `insert into expenses (connection_id, date_id, category_id, amount, currency) values ('${c2}', '${d1}', '${catA}', 10, 'SEK')`, /foreign key/)
  await expectError('date-linked expense needs a connection', `insert into expenses (date_id, category_id, amount, currency) values ('${d1}', '${catA}', 10, 'SEK')`, /check constraint/)
  await expectError('amount must be positive', `insert into expenses (category_id, amount, currency) values ('${catA}', 0, 'SEK')`, /check constraint/)
  await expectError('cannot write base_amount directly', `insert into expenses (category_id, amount, currency, base_amount) values ('${catA}', 5, 'SEK', 999)`, /non-DEFAULT|generated/)

  await db.exec(`insert into budgets (month, limit_amount, currency) values ('2026-12-01', 2000, 'SEK')`)
  await expectError('one overall budget per month', `insert into budgets (month, limit_amount, currency) values ('2026-12-01', 100, 'SEK')`, /duplicate key/)
  await db.exec(`insert into budgets (month, limit_amount, currency, connection_id) values ('2026-12-01', 500, 'SEK', '${c.id}')`)
  await expectError('budget month must be the 1st', `insert into budgets (month, limit_amount, currency) values ('2026-11-15', 100, 'SEK')`, /check constraint/)

  await db.exec(`delete from connections where id='${c.id}'`)
  const after = await one(`select
      (select count(*) from dates where connection_id='${c.id}')::int dates,
      (select count(*) from stage_events where connection_id='${c.id}')::int events,
      (select count(*) from budgets where connection_id='${c.id}')::int budgets,
      (select count(*) from budgets)::int all_budgets,
      (select count(*) from expenses)::int expenses,
      (select count(*) from expenses where connection_id is null and date_id is null and base_amount = 287.5)::int unlinked`)
  check('deleting a connection cascades dates, history, its budgets; keeps expenses unlinked',
    after.dates === 0 && after.events === 0 && after.budgets === 0 && after.all_budgets === 1 && after.expenses === 1 && after.unlinked === 1,
    JSON.stringify(after))

  const d2 = (await one(`insert into dates (connection_id, starts_at) values ('${c2}', now()) returning id`)).id
  await db.exec(`insert into expenses (connection_id, date_id, category_id, amount, currency) values ('${c2}', '${d2}', '${catA}', 50, 'SEK')`)
  await db.exec(`delete from dates where id='${d2}'`)
  const kept = await one(`select connection_id, date_id from expenses where amount = 50`)
  check('deleting a date keeps the expense on the connection', kept.connection_id === c2 && kept.date_id === null)
})

await as(B, async () => {
  const visible = await one(`select (select count(*) from connections)::int c, (select count(*) from expenses)::int e,
    (select count(*) from stages)::int s, (select count(*) from profiles)::int p`)
  check('other user sees none of A\'s rows', visible.c === 0 && visible.e === 0 && visible.s === 10 && visible.p === 1, JSON.stringify(visible))
  const u = await db.query(`update connections set display_name='hacked'`)
  const d = await db.query(`delete from expenses`)
  check('other user cannot update or delete A\'s rows', u.affectedRows === 0 && d.affectedRows === 0)
  await expectError('change_connection_stage cannot touch A\'s connection', `select change_connection_stage((select id from connections limit 1), '${stageB}', null)`, /null value|not found/i)
})

// --- 0002: activities, tasks, saved reports ---
let otherConnection
await as(A, async () => {
  const c = (await one(`insert into connections (display_name, stage_id) values ('Kim', '${stageA}') returning id`)).id
  otherConnection = (await one(`insert into connections (display_name, stage_id) values ('Noa', '${stageA}') returning id`)).id
  const d = (await one(`insert into dates (connection_id, starts_at, status) values ('${c}', now() - interval '1 day', 'completed') returning id`)).id
  await db.exec(`insert into activities (connection_id, type, notes, date_id) values ('${c}', 'message', 'Said hi', '${d}')`)
  await expectError('activity date must belong to the same connection', `insert into activities (connection_id, type, date_id) values ('${otherConnection}', 'call', '${d}')`, /foreign key/)
  await expectError('activity type is restricted to the allowlist', `insert into activities (connection_id, type) values ('${c}', 'tracking')`, /check constraint/)
  await db.exec(`insert into tasks (title, connection_id, date_id, due_at) values ('Follow up', '${c}', '${d}', now() + interval '1 day')`)
  await db.exec(`insert into tasks (title) values ('General task')`)
  await expectError('task linked to a date needs a connection', `insert into tasks (title, date_id) values ('x', '${d}')`, /check constraint/)
  await db.exec(`insert into saved_reports (name, config) values ('Spend', '{"dataset":"expenses"}')`)
  await expectError('saved report config must be a JSON object', `insert into saved_reports (name, config) values ('Bad', '[1]')`, /check constraint/)

  await db.exec(`delete from dates where id='${d}'`)
  const unlinked = await one(`select (select date_id from activities where connection_id='${c}') a, (select date_id from tasks where title='Follow up') t`)
  check('deleting a date unlinks its activities and tasks', unlinked.a === null && unlinked.t === null)
  await db.exec(`delete from connections where id='${c}'`)
  const gone = await one(`select (select count(*) from activities where connection_id='${c}')::int a,
    (select count(*) from tasks where connection_id='${c}')::int t, (select count(*) from tasks)::int all_tasks`)
  check('deleting a connection removes its activities and tasks, keeps general tasks', gone.a === 0 && gone.t === 0 && gone.all_tasks === 1, JSON.stringify(gone))

  await db.exec(`insert into activities (connection_id, type, occurred_at) values ('${otherConnection}', 'call', now() - interval '2 days')`)
  await db.exec(`insert into tasks (title, connection_id, priority) values ('Ask about weekend', '${otherConnection}', 'high')`)
  const d3 = (await one(`insert into dates (connection_id, starts_at, status) values ('${otherConnection}', now() - interval '3 days', 'completed') returning id`)).id
  await db.exec(`insert into expenses (connection_id, date_id, category_id, amount, currency, exchange_rate) values ('${otherConnection}', '${d3}', '${catA}', 12.34, 'EUR', 10.5)`)
  await db.exec(`select change_connection_stage('${otherConnection}', '${stageA2}', 'Restore test')`)
})

await as(B, async () => {
  const seen = await one(`select (select count(*) from activities)::int a, (select count(*) from tasks)::int t, (select count(*) from saved_reports)::int r`)
  check("other user sees none of A's activities, tasks or reports", seen.a === 0 && seen.t === 0 && seen.r === 0, JSON.stringify(seen))
  await expectError("other user cannot attach an activity to A's connection", `insert into activities (connection_id, type) values ('${otherConnection}', 'call')`, /foreign key/)
  const t = await db.query(`update tasks set title='x'`)
  check("other user cannot modify A's tasks", t.affectedRows === 0)
})

// --- Tags and tag assignments ---
let tagA
await as(A, async () => {
  tagA = (await one(`insert into tags (name, category, color) values ('Outdoors', 'Interests', '#16a34a') returning id, owner_id`))
  check('tag owner_id defaults to auth.uid()', tagA.owner_id === A)
  tagA = tagA.id
  await db.exec(`insert into tags (name, archived_at) values ('Old tag', now())`)
  await expectError('tag names are unique per owner, ignoring case and spaces', `insert into tags (name) values ('  outdoors ')`, /duplicate key/)
  await expectError('tag colour must be a hex colour', `insert into tags (name, color) values ('Bad', 'red')`, /check constraint/)
  await expectError('tag name cannot be blank', `insert into tags (name) values ('   ')`, /check constraint/)
  await db.exec(`insert into connection_tags (connection_id, tag_id) values ('${otherConnection}', '${tagA}')`)
  await expectError('a tag is assigned to a connection only once', `insert into connection_tags (connection_id, tag_id) values ('${otherConnection}', '${tagA}')`, /duplicate key/)

  const temp = (await one(`insert into connections (display_name, stage_id) values ('Temp', '${stageA}') returning id`)).id
  const tempTag = (await one(`insert into tags (name) values ('Temp tag') returning id`)).id
  await db.exec(`insert into connection_tags (connection_id, tag_id) values ('${temp}', '${tagA}'), ('${otherConnection}', '${tempTag}')`)
  await db.exec(`delete from connections where id='${temp}'; delete from tags where id='${tempTag}'`)
  const left = await rows(`select connection_id, tag_id from connection_tags`)
  check('deleting a connection or a tag removes its assignments', left.length === 1 && left[0].connection_id === otherConnection && left[0].tag_id === tagA, JSON.stringify(left))
})

await as(B, async () => {
  const seen = await one(`select (select count(*) from tags)::int t, (select count(*) from connection_tags)::int a`)
  check("other user sees none of A's tags or assignments", seen.t === 0 && seen.a === 0, JSON.stringify(seen))
  check('tag names only need to be unique within one account', (await db.query(`insert into tags (name) values ('Outdoors')`)).affectedRows === 1)
  const tagB = (await one(`select id from tags where name = 'Outdoors'`)).id
  const connB = (await one(`insert into connections (display_name, stage_id) values ('Alex', '${stageB}') returning id`)).id
  await expectError("other user cannot put A's tag on their connection", `insert into connection_tags (connection_id, tag_id) values ('${connB}', '${tagA}')`, /foreign key/)
  await expectError("other user cannot put their tag on A's connection", `insert into connection_tags (connection_id, tag_id) values ('${otherConnection}', '${tagB}')`, /foreign key/)
  await expectError('other user cannot write assignments as A', `insert into connection_tags (owner_id, connection_id, tag_id) values ('${A}', '${otherConnection}', '${tagA}')`, /row-level security/)
  const changed = await db.query(`update tags set name = 'hacked' where id = '${tagA}'`)
  const removed = await db.query(`delete from connection_tags`)
  check("other user cannot modify A's tags or assignments", changed.affectedRows === 0 && removed.affectedRows === 0)
  await db.exec(`delete from connections where id='${connB}'; delete from tags where id='${tagB}'`)
})
await as(A, async () => {
  check("A's tag is unchanged by the other user", (await one(`select name from tags where id='${tagA}'`)).name === 'Outdoors')
})

// --- Backup restore round trip (A's backup restored into B's account) ---
const TABLES = {
  stages: 'stages', categories: 'expense_categories', connections: 'connections', stageEvents: 'stage_events', dates: 'dates',
  expenses: 'expenses', budgets: 'budgets', activities: 'activities', tasks: 'tasks', savedReports: 'saved_reports',
  tags: 'tags', connectionTags: 'connection_tags',
}
async function snapshot() {
  const out = { profile: await one('select base_currency, timezone, sources, date_outcomes from profiles') }
  for (const [key, table] of Object.entries(TABLES)) out[key] = await rows(`select * from ${table}`)
  return out
}
const summary = () => one(`select (select count(*) from connections)::int c, (select count(*) from stage_events)::int ev,
  (select count(*) from dates)::int d, (select count(*) from expenses)::int e, (select coalesce(sum(base_amount), 0)::text from expenses) total,
  (select count(*) from budgets)::int b, (select count(*) from activities)::int a, (select count(*) from tasks)::int t,
  (select count(*) from stages)::int s, (select count(*) from expense_categories)::int cat, (select count(*) from saved_reports)::int r,
  (select count(*) from tags)::int tg, (select count(*) from tags where archived_at is not null)::int tga,
  (select string_agg(t.name || '@' || c.display_name, ',' order by t.name) from connection_tags ct
    join tags t on t.id = ct.tag_id join connections c on c.id = ct.connection_id) ct`)
const restore = (payload, mode) => db.query('select restore_backup($1::jsonb, $2) as r', [JSON.stringify(payload), mode])

const backup = await as(A, async () => ({ data: await snapshot(), summary: await summary() }))
const idMap = new Map()
const remapped = JSON.parse(
  JSON.stringify(backup.data).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => {
    if (id === A) return id
    if (!idMap.has(id)) idMap.set(id, crypto.randomUUID())
    return idMap.get(id)
  }),
)

await as(B, async () => {
  await restore(remapped, 'replace')
  const restored = await summary()
  check('replace restore reproduces records, history and totals in another account',
    JSON.stringify(restored) === JSON.stringify(backup.summary), `${JSON.stringify(restored)} vs ${JSON.stringify(backup.summary)}`)
  await restore(remapped, 'replace')
  check('replace restore is repeatable without duplicates', JSON.stringify(await summary()) === JSON.stringify(backup.summary))
  const merged = (await restore(remapped, 'merge')).rows[0].r
  check('merge restore skips records that already exist', Object.values(merged).every((n) => n === 0), JSON.stringify(merged))
  await expectError(
    "restore cannot link to another owner's records",
    `select restore_backup('${JSON.stringify({ connections: [{ id: crypto.randomUUID(), display_name: 'X', first_contact_on: '2026-01-01', stage_id: stageA }] })}'::jsonb, 'merge')`,
    /foreign key/,
  )
  check('a failed restore changes nothing', JSON.stringify(await summary()) === JSON.stringify(backup.summary))

  const existingTag = await one(`select id, name from tags where archived_at is null`)
  const target = (await one(`select id from connections where id not in (select connection_id from connection_tags) limit 1`)).id
  const sameName = { id: crypto.randomUUID(), name: existingTag.name.toUpperCase(), color: '#000000' }
  const merged2 = (await restore({ tags: [sameName], connectionTags: [{ id: crypto.randomUUID(), connection_id: target, tag_id: sameName.id }] }, 'merge')).rows[0].r
  const onTarget = await rows(`select tag_id from connection_tags where connection_id = '${target}'`)
  check('merge restore reuses a same-named tag instead of duplicating it',
    merged2.tags === 0 && merged2.connectionTags === 1 && onTarget.length === 1 && onTarget[0].tag_id === existingTag.id, JSON.stringify({ merged2, onTarget }))
  await db.exec(`delete from connection_tags where connection_id = '${target}'`)
})
await as(A, async () => {
  check("restoring into B leaves A's data untouched", JSON.stringify(await summary()) === JSON.stringify(backup.summary))
})

// --- MFA enforcement (0003) ---
await db.exec(`insert into auth.mfa_factors (user_id, status) values ('${A}', 'verified')`)
await as(A, async () => {
  const seen = (await one('select count(*)::int n from connections')).n
  check('with MFA enrolled, an aal1 session sees no data', seen === 0)
  await expectError('with MFA enrolled, an aal1 session cannot write', `insert into tasks (title) values ('x')`, /row-level security/)
  const tagged = await one(`select (select count(*) from tags)::int t, (select count(*) from connection_tags)::int a`)
  check('with MFA enrolled, an aal1 session sees no tags or assignments', tagged.t === 0 && tagged.a === 0, JSON.stringify(tagged))
  await expectError('with MFA enrolled, an aal1 session cannot create tags', `insert into tags (name) values ('x')`, /row-level security/)
}, 'aal1')
await as(A, async () => {
  const seen = (await one('select count(*)::int n from connections')).n
  check('with MFA enrolled, an aal2 session has full access', seen === backup.summary.c, String(seen))
}, 'aal2')
await as(B, async () => {
  check('accounts without MFA keep working at aal1', (await one('select count(*)::int n from connections')).n === backup.summary.c)
}, 'aal1')
await db.exec(`delete from auth.mfa_factors`)

// --- Connection photos (private bucket, per-owner folders) ---
const bucket = await one(`select public, allowed_mime_types, file_size_limit from storage.buckets where id = 'connection-photos'`)
check('photo bucket is private and accepts only small JPEGs', bucket?.public === false && bucket.allowed_mime_types.join() === 'image/jpeg' && Number(bucket.file_size_limit) <= 1048576, JSON.stringify(bucket))
await as(A, async () => {
  const c = (await one(`select id from connections limit 1`)).id
  await db.exec(`insert into storage.objects (bucket_id, name) values ('connection-photos', '${A}/${c}/a.jpg')`)
  check('owner can upload into their own photo folder', (await one(`select count(*)::int n from storage.objects`)).n === 1)
  await expectError("owner cannot upload into another account's folder",
    `insert into storage.objects (bucket_id, name) values ('connection-photos', '${B}/${c}/x.jpg')`, /row-level security/)
  await db.exec(`update connections set photo_path = '${A}/${c}/a.jpg' where id = '${c}'`)
  check('connection can reference a photo in its own folder', (await one(`select photo_path from connections where id = '${c}'`)).photo_path === `${A}/${c}/a.jpg`)
  await expectError("connection cannot reference another account's photo path",
    `update connections set photo_path = '${B}/${c}/x.jpg' where id = '${c}'`, /connections_photo_path_own_folder/)
})
await as(B, async () => {
  check("another account cannot see the owner's photos", (await one(`select count(*)::int n from storage.objects`)).n === 0)
  const deleted = await rows(`delete from storage.objects returning id`)
  check("another account cannot delete the owner's photos", deleted.length === 0)
})
await db.exec(`insert into auth.mfa_factors (user_id, status) values ('${A}', 'verified')`)
await as(A, async () => {
  check('with MFA enrolled, an aal1 session cannot read photos', (await one(`select count(*)::int n from storage.objects`)).n === 0)
}, 'aal1')
await as(A, async () => {
  check('with MFA enrolled, an aal2 session reads photos', (await one(`select count(*)::int n from storage.objects`)).n === 1)
}, 'aal2')
await db.exec(`delete from auth.mfa_factors`)

await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false);`)
const anonVisible = await rows(`select id from connections`).catch((e) => e.message)
const anonTags = await rows(`select id from tags`).catch((e) => e.message)
await db.exec('reset role;')
check('anonymous role reads nothing', Array.isArray(anonVisible) ? anonVisible.length === 0 : /permission denied/.test(anonVisible), String(anonVisible))
check('anonymous role has no access to tags', /permission denied/.test(String(anonTags)), String(anonTags))

console.log(failures === 0 ? '\nAll database checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
