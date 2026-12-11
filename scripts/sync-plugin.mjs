#!/usr/bin/env node

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const plugin = join(root, 'plugins/scrittura-italiana')
const skill = join('skills', 'scrittura-italiana')
const voiceScript = join('scripts', 'confronta-voce.mjs')
const references = readdirSync(join(root, 'references'), { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
  .map(entry => join('references', entry.name))
const skillFiles = ['SKILL.md', voiceScript, ...references]
const copies = skillFiles.map(path => [join(skill, path), path])
// La guida della skill usa anche il percorso relativo a CLAUDE_PLUGIN_ROOT.
copies.push([voiceScript, voiceScript])
const sources = new Map(copies.map(([target, source]) => [target, readFileSync(join(root, source))]))
const license = readFileSync(join(root, 'LICENSE'), 'utf8')
sources.set('LICENSE', Buffer.from(`${license.trimEnd()}\n`))

if (process.argv.includes('--write')) {
  rmSync(join(plugin, skill), { recursive: true, force: true })
  for (const [path, content] of sources) {
    const target = join(plugin, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
}

const entries = existsSync(plugin) ? readdirSync(plugin, { recursive: true, withFileTypes: true }) : []
const stale = new Set(sources.keys())
const manifest = join('.claude-plugin', 'plugin.json')
stale.add(manifest)
for (const entry of entries) {
  if (entry.isDirectory()) continue
  const file = join(entry.parentPath, entry.name)
  const path = relative(plugin, file)
  if (entry.isFile() && (path === manifest || sources.get(path)?.equals(readFileSync(file)))) {
    stale.delete(path)
  } else {
    stale.add(path)
  }
}

if (stale.size) {
  console.error(`File del plugin da sincronizzare: ${[...stale].sort().join(', ')}`)
  console.error('Esegui node scripts/sync-plugin.mjs --write')
  process.exitCode = 1
} else {
  console.log(`Plugin sincronizzato (${sources.size} file distribuiti più il manifest)`)
}
