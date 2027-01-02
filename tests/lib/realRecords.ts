import { execFileSync } from 'node:child_process'
import { GM } from './cloud'
import type { CloudRow, PagedCloud, Sent } from './pagedCloud'

/**
 * The pretend cloud of tests/lib/pagedCloud.ts with a real throwaway Postgres and the real send_records behind it:
 * only when supabase/tests/app_on_sql.sh says where that is (SEND_RECORDS_SQL, `folder:port`). Each cloud is a fresh
 * copy of its database "app". What a real server still has and this hasn't: PostgREST, the gateway and the sign-in.
 */
const where = process.env.SEND_RECORDS_SQL ?? ''
export const onRealSql = !!where

function psql(db: string, text: string, who = 'postgres') {
  const at = where.lastIndexOf(':')
  return execFileSync('psql', ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-h', where.slice(0, at), '-p', where.slice(at + 1), '-U', who, '-d', db], { input: text, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}
const json = (x: unknown) => `$Jx$${JSON.stringify(x)}$Jx$::jsonb`
/** As the signed-in GM, the way PostgREST runs it. */
const asGm = (text: string) => `begin;\nselect set_config('request.jwt.claim.sub', '${GM.id}', true) \\g /dev/null\nset local role authenticated;\nset local timezone = 'UTC';\n${text}\ncommit;`

let made = 0
export function realCloud(): PagedCloud {
  const db = `app_${process.pid}_${++made}`
  psql('postgres', `create database ${db} template app owner postgres;`, 'supabase_admin')
  const sql = (text: string, who?: string) => psql(db, text, who)
  let W = ''
  /** An ordinary save. */
  const save = (sent: Sent[]) =>
    `insert into public.records (world_id, table_name, id, data, deleted) select '${W}', s.table_name, s.id, nullif(s.data, 'null'), coalesce(s.deleted, false) from jsonb_to_recordset(${json(sent)}) s(table_name text, id text, data jsonb, deleted boolean) on conflict (table_name, id) do update set world_id = excluded.world_id, data = excluded.data, deleted = excluded.deleted;`
  return {
    rows: new Map(),
    together: false,
    refuse: undefined,
    data: (table, id) => {
      const out = sql(`select data from public.records where table_name = '${table}' and id = '${id}';`)
      return out ? (JSON.parse(out) as CloudRow['data']) : undefined
    },
    take(sent, at) {
      const world = sent.find((r) => r.table_name === 'worlds')
      if (world) {
        W = world.id
        sql(`insert into public.cloud_worlds (id, owner, name) values ('${W}', '${GM.id}', 'x') on conflict do nothing;`, 'supabase_admin')
      }
      if (!at) return void sql(asGm(save(sent)))
      // As if it had been saved back then: without the trigger that writes the time.
      sql(`set session_replication_role = replica;\n${save(sent)}\nupdate public.records set updated_at = '${new Date(at).toISOString()}' where id in (select jsonb_array_elements_text(${json(sent.map((r) => r.id))}));`, 'supabase_admin')
    },
    send: (sent) => JSON.parse(sql(asGm(`select public.send_records('${W}', ${json(sent)});`))),
    answer(q) {
      const since = q.get('updated_at')?.replace(/^gte\./, '')
      const ids = q.get('id')?.startsWith('in.') ? q.get('id')!.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, '')) : undefined
      const only = [`world_id = '${W}'`]
      if (since) only.push(`updated_at >= '${since}'`)
      if (ids) only.push(`id in (${ids.map((s) => `'${s}'`).join(', ')})`)
      if (q.get('table_name')) only.push(`table_name = '${q.get('table_name')!.slice(3)}'`)
      // (the second page of a long list isn't made: no test that runs on this has more than 500 rows)
      return JSON.parse(sql(asGm(`select coalesce(json_agg(r), '[]') from (select table_name, id, data, deleted, updated_at from public.records where ${only.join(' and ')} order by updated_at, table_name, id limit 500) r;`))) as CloudRow[]
    },
  }
}
