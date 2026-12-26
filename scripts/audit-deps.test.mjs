import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  auditLicenses,
  isApprovedLicense,
  isApprovedLicenseExpression,
  normalizeLicense,
  runPnpmAudit,
  summarizeAudit,
} from './audit-deps.mjs'

test('approves the documented permissive and weak-copyleft OSI licenses', () => {
  for (const license of [
    'MIT',
    'ISC',
    'Apache-2.0',
    'BSD-2-Clause',
    'BSD-3-Clause',
    'EPL-2.0',
    '0BSD',
    'MPL-2.0',
  ]) {
    assert.equal(isApprovedLicenseExpression(license), true, license)
  }
})

test('evaluates SPDX OR, AND, WITH and parentheses', () => {
  assert.equal(isApprovedLicenseExpression('MIT OR Apache-2.0'), true)
  assert.equal(isApprovedLicenseExpression('GPL-3.0-only OR MIT'), true)
  assert.equal(isApprovedLicenseExpression('MIT AND Apache-2.0'), true)
  assert.equal(isApprovedLicenseExpression('(MIT OR GPL-3.0-only) AND ISC'), true)
  assert.equal(isApprovedLicenseExpression('MIT AND GPL-3.0-only'), false)
  assert.equal(isApprovedLicenseExpression('MIT WITH LLVM-exception'), true)
  assert.equal(isApprovedLicenseExpression('(MIT OR ISC'), false)
  assert.equal(isApprovedLicenseExpression('MIT OR'), false)
  assert.equal(isApprovedLicenseExpression('MIT AND'), false)
  assert.equal(isApprovedLicenseExpression('MIT OR (ISC AND)'), false)
  assert.equal(isApprovedLicenseExpression('()'), false)
  assert.equal(isApprovedLicenseExpression(''), false)
})

test('normalizes package metadata license forms conservatively', () => {
  assert.equal(normalizeLicense({ type: 'MIT', url: 'https://example.invalid' }), 'MIT')
  assert.equal(normalizeLicense(['MIT', 'Apache-2.0']), '(MIT AND Apache-2.0)')
  assert.equal(isApprovedLicense({ type: 'MIT' }), true)
  assert.equal(isApprovedLicense('UNLICENSED'), false)
  assert.equal(isApprovedLicense('GPL-3.0-only'), false)
  assert.equal(isApprovedLicense(undefined), false)
})

test('summarizes pnpm audit advisories and metadata', () => {
  assert.deepEqual(
    summarizeAudit({
      advisories: [{ severity: 'high' }, { severity: 'moderate' }],
    }),
    {
      advisoryCount: 2,
      counts: { high: 1, moderate: 1 },
    },
  )
  assert.deepEqual(
    summarizeAudit({
      advisories: {},
      metadata: { vulnerabilities: { info: 1, low: 2, high: 1, critical: 0 } },
    }),
    {
      advisoryCount: 4,
      counts: { info: 1, low: 2, high: 1 },
    },
  )
})

test('tolerates a missing pnpm executable without throwing', () => {
  const result = runPnpmAudit(process.cwd(), {
    timeoutMs: 10,
    env: { ...process.env, PATH: '' },
  })
  assert.equal(result.status, 'unavailable')
  assert.equal(result.advisoryCount, 0)
  assert.match(result.reason, /not found|no JSON/i)
})

test('audits direct dependencies, skips workspace packages, and reports missing licenses', async () => {
  const root = await mkdtemp(join(tmpdir(), 'elecanvs-audit-deps-'))
  try {
    await mkdir(join(root, 'packages', 'demo'), { recursive: true })
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({
        name: 'fixture-root',
        private: true,
        devDependencies: { tool: '1.0.0' },
      }),
    )
    await writeFile(
      join(root, 'packages', 'demo', 'package.json'),
      JSON.stringify({
        name: '@elecanvs/demo',
        dependencies: {
          '@elecanvs/ir': 'workspace:*',
          good: '1.0.0',
          bad: '1.0.0',
          absent: '1.0.0',
        },
      }),
    )
    for (const [name, license] of [
      ['tool', 'MIT'],
      ['good', 'Apache-2.0'],
      ['bad', 'GPL-3.0-only'],
    ]) {
      const dir = join(root, 'node_modules', name)
      await mkdir(dir, { recursive: true })
      await writeFile(
        join(dir, 'package.json'),
        JSON.stringify({ name, version: '1.0.0', license }),
      )
    }

    const report = await auditLicenses(root)
    assert.equal(report.summary.manifestCount, 2)
    assert.equal(report.summary.declarationCount, 4)
    assert.equal(report.summary.approvedDeclarationCount, 2)
    assert.equal(report.summary.issueCount, 2)
    assert.equal(
      report.declarations.some(({ name }) => name === '@elecanvs/ir'),
      false,
    )
    assert.deepEqual(
      new Set(report.issues.map(({ status }) => status)),
      new Set(['not-approved', 'not-installed']),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
