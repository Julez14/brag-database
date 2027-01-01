import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import worker, { eligible, row, consume } from './worker.js'

const key = 'vault/Test note.md'
const note = (props, body = 'text') => '---\ncreated: 2024-01-01\n' + props + '\n---\n' + body
test('dates, exclusions and bad inputs', async () => {
  for (const name of ['Templates/a.md', '.obsidian/file.md', '_scratch.md', 'note.png'])
    assert(!eligible('vault/' + name, 'vault/'))
  assert(!eligible('outside/n.md', 'vault/'))
  const a = await row(
    key,
    note(
      'imported: 2024-01-02\nsource_created: 2023-06-01T01:00:00+02:00\nsource_modified: 2023-07-01\nupdated: 2025-01-01',
    ),
  )
  assert.equal(a.created_at, '2023-05-31T23:00:00.000Z')
  assert.equal(a.updated_at, '2023-07-01')
  for (const yaml of [
    'artifact_created_at: null',
    'imported: 2026-01-01',
    'artifact_created_at: 2025-02-29',
    'resume_date_source: unknown',
  ])
    assert.equal((await row(key, note(yaml))).created_at, null)
  assert.equal((await row(key, 'plain')).created_at, null)
  await assert.rejects(row(key, note('bad: [')))
})
test('real SQLite migration, scan, duplicate, edit, rename, stale events, reconciliation', async () => {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync('migrations/0001_entries.sql', 'utf8'))
  const objects = new Map(),
    queue = []
  const env = {
    PREFIX: 'vault/',
    DB: {
      prepare(sql) {
        const s = db.prepare(sql)
        return {
          bind: (...args) => ({
            run: () => s.run(...args),
            first: () => s.get(...args),
            all: () => ({ results: s.all(...args) }),
          }),
        }
      },
    },
    NOTES: {
      get: (k) => objects.get(k),
      head: (k) => objects.get(k),
      list: () => ({ objects: [...objects.keys()].map((key) => ({ key })) }),
    },
    EVENTS: { send: (m) => queue.push(m), sendBatch: (b) => queue.push(...b.map((x) => x.body)) },
  }
  const put = (k, data) =>
    objects.set(k, {
      text: () => data,
      uploaded: new Date('2026-11-15'),
      version: crypto.randomUUID(),
    })
  const scan = async () => {
    queue.push({ action: 'scan' })
    while (queue.length) await consume(env, queue.shift())
  }
  const first = () => db.prepare('SELECT * FROM entries').get()
  put(key, note('type: application'))
  await scan()
  assert.equal(first().created_at, '2024-01-01')
  put(key, note('updated: 2025-01-02\ntags: [test]').replaceAll('\n', '\r\n'))
  await consume(env, { object: { key }, action: 'DeleteObject' })
  await consume(env, queue.shift())
  assert.equal(first().updated_at, null)
  assert.equal(first().metadata, '{"tags":["test"]}')
  put(key, note('type: application', 'edit'))
  await scan()
  await scan()
  assert.equal(first().updated_at, '2026-11-15T00:00:00.000Z')
  objects.set('vault/New.md', objects.get(key))
  objects.delete(key)
  await scan()
  assert.equal(first().title, 'New')
  assert.equal(first().updated_at, '2026-11-15T00:00:00.000Z')
  objects.clear()
  await scan()
  assert.equal(first(), undefined)
  let retried = false
  await worker.queue(
    {
      messages: [
        {
          body: {},
          retry() {
            retried = true
          },
        },
      ],
    },
    env,
  )
  assert(retried)
})

test('date ranges include the first day and exclude unknowns and next year', async () => {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync('migrations/0001_entries.sql', 'utf8'))
  for (const [index, date] of [
    '2025-01-01',
    '2025-12-31T23:59:59Z',
    '2026-01-01',
    null,
  ].entries()) {
    const item = await row('vault/' + index + '.md', note('artifact_created_at: ' + date))
    db.prepare('INSERT INTO entries VALUES(?,?,?,?,?,?,?,?,?)').run(...Object.values(item))
  }
  const result = db
    .prepare('SELECT title FROM entries WHERE created_at>=? AND created_at<? ORDER BY created_at')
    .all('2025-01-01', '2026-01-01')
  assert.deepEqual(
    result.map((x) => x.title),
    ['0', '1'],
  )
})
