#!/usr/bin/env node

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const marketplacePlugin = join(root, 'plugins/scrittura-italiana')
const directoryPlugin = join(root, 'plugins/scrittura-italiana-directory')
const skill = join('skills', 'scrittura-italiana')
const skillDocument = join(skill, 'SKILL.md')
const voiceGuide = join(skill, 'references', 'voce-autore.md')
const voiceScript = join('scripts', 'confronta-voce.mjs')
const manifest = join('.claude-plugin', 'plugin.json')
const references = readdirSync(join(root, 'references'), { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
  .map(entry => join('references', entry.name))
const skillFiles = ['SKILL.md', ...references]
const common = new Map(skillFiles.map(path => [join(skill, path), readFileSync(join(root, path))]))
const license = readFileSync(join(root, 'LICENSE'), 'utf8')
common.set('LICENSE', Buffer.from(`${license.trimEnd()}\n`))

const marketplaceFiles = new Map(common)
const voiceTool = readFileSync(join(root, voiceScript))
// La guida usa il percorso relativo sia alla skill sia alla radice del plugin.
marketplaceFiles.set(join(skill, voiceScript), voiceTool)
marketplaceFiles.set(voiceScript, voiceTool)

const directoryFiles = new Map(common)
const directoryManifest = JSON.parse(readFileSync(join(marketplacePlugin, manifest), 'utf8'))
// Una sola versione per entrambe le varianti: quella del manifest del marketplace,
// che check-versions.mjs tiene allineata al frontmatter di SKILL.md.
directoryManifest.privacyPolicyUrl = `${directoryManifest.repository}/blob/main/PRIVACY.md`
directoryManifest.supportUrl = `${directoryManifest.repository}/issues`
directoryManifest.documentationUrl = directoryManifest.homepage
directoryFiles.set(manifest, Buffer.from(`${JSON.stringify(directoryManifest, null, 2)}\n`))
const instructions = common.get(skillDocument).toString('utf8')
  .replace(/^allowed-tools:.*\n/m, '')
  .replace(/^compatibility:.*\n/m, '')
  .replace('Questo SKILL.md contiene', 'Questa guida contiene')
  .replace('Wikipedia:Signs of AI writing]', '«Signs of AI writing», voce di Wikipedia]')
  .replace(/Osservazioni e misure seguono `references\/voce-autore\.md`; lo strumento\n  di conteggio è facoltativo e si esegue solo su richiesta\./,
    'Per il confronto, segui la scheda in `references/voce-autore.md`.')
  .replace('confronto facoltativo delle misure di una riscrittura', 'confronto tra campioni e riscrittura')
directoryFiles.set(skillDocument, Buffer.from(instructions))

const voiceText = common.get(voiceGuide).toString('utf8')
const measurementHeading = '\n## 4. Confronto facoltativo delle misure\n'
const measurementStart = voiceText.indexOf(measurementHeading)
if (measurementStart === -1) {
  throw new Error('Aggiorna la variante Directory dopo la modifica alla guida della voce')
}
const nextSection = voiceText.indexOf('\n## ', measurementStart + measurementHeading.length)
const comparison = `
## 4. Confrontare i campioni e la riscrittura

Scegli passaggi con funzione e registro comparabili. Per ogni differenza rilevante,
riporta un esempio dal campione e uno dalla riscrittura. Verifica se la differenza
risponde al brief o rischia di attenuare un tratto documentato della voce.
`
directoryFiles.set(voiceGuide, Buffer.from(voiceText.slice(0, measurementStart) + comparison
  + (nextSection === -1 ? '' : voiceText.slice(nextSection))))

// Nella variante Directory i collegamenti alle fonti sono nel README.
const citationLink = /\[([^\]\n]+)\]\(https:\/\/(?:accademiadellacrusca\.it|en\.wikipedia\.org)\/[^\s)]+\)/g
const punctuationGuide = join(skill, 'references', 'punteggiatura.md')
const referenceNames = references.map(path => path.slice('references/'.length, -'.md'.length))
const referenceName = new RegExp(`\\b(${referenceNames.join('|')})\\.md\\b`, 'g')
for (const path of skillFiles.map(file => join(skill, file))) {
  const editorialText = directoryFiles.get(path).toString('utf8')
    .replace(citationLink, '$1')
    .replace('**Contrazione** (restano iniziale e finale): punto interno/finale — `ill.mo`, `f.lli`, `ca.`',
      '**Contrazione:** conserva l’inizio e la parte finale della parola. La posizione del punto segue la convenzione redazionale.')
    .replace(/`([^`\n]+)`/g, (span, example) => {
      if (/^[\w/-]+\.md$/.test(example)) return span
      if (path !== punctuationGuide && !example.endsWith('!')) return span
      return `*${example.trim().replaceAll('*', '\\*')}*`
    })
  directoryFiles.set(path, Buffer.from(directoryWording(editorialText)))
}

// Lo scanner della Directory legge «nome.md» come un indirizzo web (.md è un dominio):
// la variante cita i riferimenti per nome, senza estensione, ed evita «URL» e «web».
function directoryWording(text) {
  return text
    .replace('## Instradamento — il contratto di lettura minima\n\n',
      '## Instradamento — il contratto di lettura minima\n\n'
      + 'I riferimenti sono file Markdown nella cartella `references`; qui sono citati per\n'
      + 'nome, senza estensione.\n\n')
    .replace(/(\b(?:di|in|e) )?`?SKILL\.md`?/g, (_, before = '') => ({
      'di ': 'della guida principale',
      'in ': 'nella guida principale',
      'e ': 'e la guida principale',
    })[before] ?? 'guida principale')
    .replace(referenceName, '$1')
    .replace('percorsi, URL e dati', 'percorsi, indirizzi e dati')
    .replace(/\bweb\/social\/chat\b/g, 'siti/social/chat')
    .replace(/\(web, social,/g, '(siti, social,')
    .replace('— web, social,', '— siti, social,')
    .replace('comuni nel web,', 'comuni sui siti,')
    .replace('Copy/web:', 'Copy e testi per i siti:')
}

syncPlugin(marketplacePlugin, marketplaceFiles, [manifest])
syncPlugin(directoryPlugin, directoryFiles, ['README.md', join('.claude-plugin', 'icon.png')])

function syncPlugin(plugin, sources, maintainedFiles) {
  if (process.argv.includes('--write')) {
    rmSync(join(plugin, skill), { recursive: true, force: true })
    for (const [path, content] of sources) {
      const target = join(plugin, path)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, content)
    }
  }

  const entries = existsSync(plugin) ? readdirSync(plugin, { recursive: true, withFileTypes: true }) : []
  const stale = new Set([...sources.keys(), ...maintainedFiles])
  for (const entry of entries) {
    if (entry.isDirectory()) continue
    const file = join(entry.parentPath, entry.name)
    const path = relative(plugin, file)
    if (entry.isFile() && (maintainedFiles.includes(path) || sources.get(path)?.equals(readFileSync(file)))) {
      stale.delete(path)
    } else {
      stale.add(path)
    }
  }

  const label = relative(root, plugin)
  if (stale.size) {
    console.error(`${label}: verifica ${[...stale].sort().join(', ')}`)
    console.error('Esegui node scripts/sync-plugin.mjs --write per rigenerare le copie')
    process.exitCode = 1
  } else {
    console.log(`${label}: ${sources.size + maintainedFiles.length} file verificati`)
  }
}
