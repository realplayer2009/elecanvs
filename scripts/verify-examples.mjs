#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const EXAMPLES = resolve(ROOT, 'examples/real-world')
const MIN_EXAMPLES = 3
const MAX_EXAMPLES = 5

function display(path) {
  return relative(ROOT, path)
}

/** Validate only the curated, de-identified example library (never fixture examples). */
export async function verifyRealWorldExamples({ ir, root = ROOT } = {}) {
  const failures = []
  const directory = resolve(root, 'examples/real-world')
  if (!existsSync(directory)) {
    return { files: 0, devices: 0, wires: 0, failures: ['Missing examples/real-world directory'] }
  }
  const files = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.elecanvs.json'))
    .map((entry) => resolve(directory, entry.name))
    .sort()
  if (files.length < MIN_EXAMPLES || files.length > MAX_EXAMPLES) {
    failures.push(
      `Expected ${MIN_EXAMPLES}–${MAX_EXAMPLES} real-world examples, found ${files.length}`,
    )
  }
  let api = ir
  if (!api) {
    const entry = resolve(root, 'packages/ir/dist/index.js')
    if (!existsSync(entry)) {
      return {
        files: files.length,
        devices: 0,
        wires: 0,
        failures: [
          ...failures,
          'IR build output is missing; run: pnpm --filter @elecanvs/ir build',
        ],
      }
    }
    api = await import(pathToFileURL(entry).href)
  }
  let devices = 0
  let wires = 0
  for (const path of files) {
    const name = display(path)
    let document
    try {
      document = JSON.parse(readFileSync(path, 'utf8'))
    } catch (error) {
      failures.push(`${name}: invalid JSON: ${error.message}`)
      continue
    }
    const result = api.validateDocument(document)
    if (!result.valid) {
      failures.push(`${name}: validateDocument failed: ${JSON.stringify(result.issues)}`)
      continue
    }
    const schema = api.validateDocumentSchema(document)
    if (!schema.valid) {
      failures.push(`${name}: validateDocumentSchema failed: ${JSON.stringify(schema.issues)}`)
      continue
    }
    if (!document.metadata?.description?.includes('脱敏')) {
      failures.push(`${name}: metadata.description must identify the de-identified provenance`)
    }
    if (
      !document.devices?.every((device) => device.meta?.sourceType === 'deidentified-fictional')
    ) {
      failures.push(`${name}: every device needs meta.sourceType="deidentified-fictional"`)
    }
    if (!document.devices?.length || !document.wires?.length) {
      failures.push(`${name}: examples must contain devices and wires`)
    }
    const serialized = JSON.stringify(document)
    // Contact details and private addresses do not belong in a public example library.
    if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(serialized)) {
      failures.push(`${name}: contains an email address`)
    }
    if (/(?<![\d.])(?:\+?86[- ]?)?1[3-9]\d{9}(?![\d.])/.test(serialized)) {
      failures.push(`${name}: contains a possible mainland China mobile number`)
    }
    devices += document.devices.length
    wires += document.wires.length
  }
  return { files: files.length, devices, wires, failures }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await verifyRealWorldExamples()
  console.log('📦 elecanvs real-world example verification\n')
  for (const failure of result.failures) console.log(`❌ ${failure}`)
  console.log(
    `\n   Files: ${result.files} | Devices: ${result.devices} | Wires: ${result.wires} | Failures: ${result.failures.length}`,
  )
  if (result.failures.length > 0) process.exitCode = 1
  else console.log('\n✅ All de-identified real-world examples are schema-valid.')
}
