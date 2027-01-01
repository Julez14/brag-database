// Offline, read-only preview of the configured vault. Never print note contents.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { row, eligible } from './worker.js'

const root = process.argv[2]
if (!root) throw Error('Usage: node audit.js PATH [PREFIX]')
const prefix = process.argv[3] || 'vault/'
let eligibleCount = 0,
  missingCreated = 0,
  missingUpdated = 0,
  errors = 0
async function walk(dir) {
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    if (/^[._]/.test(entry.name) || entry.name === 'Templates') continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) await walk(path)
    if (!entry.isFile() || !eligible(prefix + path, prefix)) continue
    eligibleCount++
    try {
      const item = await row(prefix + path, await readFile(join(root, path), 'utf8'))
      if (!item.created_at) missingCreated++
      if (!item.updated_at) missingUpdated++
    } catch {
      errors++
    }
  }
}
await walk('')
console.log({ eligibleCount, missingCreated, missingUpdated, errors })
if (errors) process.exitCode = 1
