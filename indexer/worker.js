import { parse } from 'yaml'

export function eligible(key, prefix) {
  return (
    key.startsWith(prefix) &&
    key.endsWith('.md') &&
    !key
      .slice(prefix.length)
      .split('/')
      .some((s) => !s || /^[._]/.test(s) || s === 'Templates')
  )
}

const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)

function date(v) {
  if (!text(v) || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))?$/.test(v))
    return null
  const day = v.slice(0, 10)
  if (
    !Number.isFinite(Date.parse(day)) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    return null
  return v === day ? day : new Date(v).toISOString()
}

export async function row(key, raw, old, object) {
  const data = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const header = /^---\n([\s\S]*?)^---[ \t]*(?:\n|$)/m.exec(data)
  const hasYaml = data.startsWith('---\n')
  if (hasYaml && !header) throw Error('Incomplete YAML')
  const y = hasYaml ? (parse(header[1], { maxAliasCount: 0 }) ?? {}) : {}
  if (typeof y !== 'object' || Array.isArray(y)) throw Error('Expected mapping')
  const body = hasYaml ? data.slice(header[0].length) : data
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body))
  const hash = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
  const imported =
    'artifact_created_at' in y ||
    'imported' in y ||
    'source_created' in y ||
    y.status === 'imported' ||
    y.resume_date_source === 'unknown' ||
    'video_upload_date' in y
  const created =
    'artifact_created_at' in y
      ? date(y.artifact_created_at)
      : (date(y.source_created) ??
        date(y.resume_created_at) ??
        date(y.source_pdf_created_at) ??
        (imported ? null : date(y.created)))
  let updated =
    date(y.source_modified) ??
    date(y.source_last_edited) ??
    date(y.source_pdf_modified_at) ??
    (imported ? null : date(y.updated))
  if (old) {
    if (old.content_hash === hash) updated = old.updated_at
    else {
      const modified = Number(object.customMetadata?.mtime) * 1000
      const upload = object.uploaded.getTime()
      const valid =
        modified > 0 &&
        modified <= upload &&
        (!old.updated_at || modified > Date.parse(old.updated_at))
      updated = new Date(valid ? modified : upload).toISOString()
    }
  }
  if (updated && created && updated.slice(0, 10) < created.slice(0, 10)) updated = null
  const tags = Array.isArray(y.tags) ? y.tags.filter(text) : []
  return {
    r2_key: key,
    title: key.split('/').pop().slice(0, -3),
    type: text(y.type),
    organization: text(y.organization),
    position: text(y.position),
    created_at: created,
    updated_at: updated,
    metadata: JSON.stringify(tags.length ? { tags } : {}),
    content_hash: hash,
  }
}

const upsert = `INSERT INTO entries
  (r2_key,title,type,organization,position,created_at,updated_at,metadata,content_hash)
  VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(r2_key) DO UPDATE SET
  title=excluded.title,type=excluded.type,organization=excluded.organization,
  position=excluded.position,created_at=excluded.created_at,updated_at=excluded.updated_at,
  metadata=excluded.metadata,content_hash=excluded.content_hash`

// The queue has one consumer at a time. Read current state even for stale delete events.
export async function sync(env, key) {
  if (!eligible(key, env.PREFIX)) return
  const object = await env.NOTES.get(key)
  if (!object) {
    await env.DB.prepare('DELETE FROM entries WHERE r2_key=?').bind(key).run()
    return
  }
  const old = await env.DB.prepare('SELECT * FROM entries WHERE r2_key=?').bind(key).first()
  const entry = await row(key, await object.text(), old, object)
  // A move can arrive as separate create and delete events. Only carry a date
  // across a unique match if the previous object is gone and creation agrees.
  if (!old && entry.created_at) {
    const { results } = await env.DB.prepare(
      'SELECT r2_key, updated_at FROM entries WHERE content_hash=? AND created_at=? LIMIT 2',
    )
      .bind(entry.content_hash, entry.created_at)
      .all()
    if (results.length === 1 && !(await env.NOTES.head(results[0].r2_key))) {
      entry.updated_at = results[0].updated_at
    }
  }
  if (!old || Object.keys(entry).some((k) => old[k] !== entry[k])) {
    await env.DB.prepare(upsert)
      .bind(...Object.values(entry))
      .run()
  }
  if ((await env.NOTES.head(key))?.version !== object.version) throw Error('Version changed')
}

// Use the same path for backfill, repair and live changes. Check absent keys against
// R2 directly, never infer deletion from an incomplete page of a listing.
export async function consume(env, msg) {
  if (msg.action === 'scan') {
    const list = await env.NOTES.list({ prefix: env.PREFIX, cursor: msg.cursor, limit: 100 })
    const batch = list.objects
      .filter((o) => eligible(o.key, env.PREFIX))
      .map((o) => ({ body: { object: { key: o.key } } }))
    if (batch.length) await env.EVENTS.sendBatch(batch)
    await env.EVENTS.send(
      list.truncated ? { action: 'scan', cursor: list.cursor } : { action: 'check', after: '' },
    )
  } else if (msg.action === 'check') {
    const { results } = await env.DB.prepare(
      'SELECT r2_key FROM entries WHERE r2_key>? ORDER BY r2_key LIMIT 40',
    )
      .bind(msg.after)
      .all()
    for (const { r2_key } of results) {
      if (eligible(r2_key, env.PREFIX) && !(await env.NOTES.head(r2_key))) await sync(env, r2_key)
    }
    if (results.length === 40)
      await env.EVENTS.send({ action: 'check', after: results.at(-1).r2_key })
  } else if (['DeleteObject', 'LifecycleDeletion'].includes(msg.action)) {
    // Give the corresponding create event time to arrive before dropping the row.
    await env.EVENTS.send({ object: { key: msg.object.key } }, { delaySeconds: 30 })
  } else {
    await sync(env, msg.object.key)
  }
}

export default {
  async scheduled(_event, env) {
    await env.EVENTS.send({ action: 'scan' })
  },
  async queue(batch, env) {
    for (const message of batch.messages) {
      try {
        await consume(env, message.body)
        message.ack()
      } catch {
        console.error('Index operation failed', message.id)
        message.retry({ delaySeconds: 30 })
      }
    }
  },
}
