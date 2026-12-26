import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  buildSignCommands,
  formatCommand,
  main,
  parseCliArgs,
  resolveCredentials,
  shellQuote,
} from './sign-desktop.mjs'

const script = fileURLToPath(new URL('./sign-desktop.mjs', import.meta.url))

function macCredentials(overrides = {}) {
  return resolveCredentials({
    platform: 'mac',
    keychainProfile: 'elecanvs-notary',
    ...overrides,
  })
}

test('macOS app signing is inside-out and notarizes then staples', () => {
  const artifact = '/tmp/Elecanvs.app'
  const plan = buildSignCommands({
    artifact,
    platform: 'mac',
    identity: 'Developer ID Application: Example (TEAM123)',
    credentials: macCredentials(),
    bundledNode: true,
  })
  assert.equal(plan.platform, 'macos')
  assert.equal(plan.commands.length, 6)
  assert.deepEqual(plan.commands[0], [
    'codesign',
    '--force',
    '--timestamp',
    '--options',
    'runtime',
    '--sign',
    'Developer ID Application: Example (TEAM123)',
    join(artifact, 'Contents', 'MacOS', 'Elecanvs'),
  ])
  assert.equal(
    plan.commands[1].at(-1),
    join(artifact, 'Contents', 'Resources', 'app', 'runtime', 'node'),
  )
  assert.equal(plan.commands[2].at(-1), artifact)
  assert.deepEqual(plan.commands[3].slice(0, 3), ['xcrun', 'notarytool', 'submit'])
  assert.equal(plan.commands[3][3], artifact)
  assert.deepEqual(plan.commands[4], ['xcrun', 'stapler', 'staple', artifact])
  assert.deepEqual(plan.commands[5], ['xcrun', 'stapler', 'validate', artifact])
  const nonBundled = buildSignCommands({
    artifact,
    platform: 'mac',
    identity: 'Developer ID Application: Example (TEAM123)',
    credentials: macCredentials(),
  })
  assert.equal(nonBundled.commands.length, 5)
  assert.ok(nonBundled.commands.every((command) => !command.at(-1).endsWith('/runtime/node')))
})

test('macOS zip signing unpacks, signs, submits and repacks the stapled app', () => {
  const plan = buildSignCommands({
    artifact: '/tmp/Elecanvs.zip',
    platform: 'mac',
    identity: 'Developer ID Application: Example (TEAM123)',
    credentials: macCredentials(),
    tempDir: '/tmp/signing-work',
    bundledNode: true,
  })
  assert.equal(plan.commands.length, 9)
  assert.deepEqual(plan.commands[0], [
    'ditto',
    '-x',
    '-k',
    '/tmp/Elecanvs.zip',
    '/tmp/signing-work/unpacked',
  ])
  assert.equal(
    plan.commands[1].at(-1),
    '/tmp/signing-work/unpacked/Elecanvs.app/Contents/MacOS/Elecanvs',
  )
  assert.equal(
    plan.commands[2].at(-1),
    '/tmp/signing-work/unpacked/Elecanvs.app/Contents/Resources/app/runtime/node',
  )
  assert.equal(plan.commands[3].at(-1), '/tmp/signing-work/unpacked/Elecanvs.app')
  assert.deepEqual(plan.commands[4], [
    'ditto',
    '-c',
    '-k',
    '--keepParent',
    '/tmp/signing-work/unpacked/Elecanvs.app',
    '/tmp/signing-work/notarization.zip',
  ])
  assert.equal(plan.commands[5][3], '/tmp/signing-work/notarization.zip')
  assert.deepEqual(plan.commands[6], [
    'xcrun',
    'stapler',
    'staple',
    '/tmp/signing-work/unpacked/Elecanvs.app',
  ])
  assert.deepEqual(plan.commands[7], ['zip', '-X', '-r', '/tmp/signing-work/signed.zip', '.'])
  assert.deepEqual(plan.commands[8], [
    'mv',
    '-f',
    '/tmp/signing-work/signed.zip',
    '/tmp/Elecanvs.zip',
  ])
})

test('signing fails clearly without identities or platform credentials', () => {
  assert.throws(
    () => resolveCredentials({ platform: 'mac' }),
    /APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID/,
  )
  assert.throws(
    () => resolveCredentials({ platform: 'win' }),
    /Windows signing credentials missing/,
  )
  assert.throws(
    () => resolveCredentials({ platform: 'win', windowsCertFile: '/tmp/cert.pfx', execute: true }),
    /PFX signing requires WIN_CERT_PASSWORD/,
  )
  assert.throws(
    () =>
      buildSignCommands({
        artifact: '/tmp/Elecanvs.app',
        platform: 'mac',
        credentials: macCredentials(),
      }),
    /macOS signing identity missing/,
  )
  assert.throws(
    () =>
      buildSignCommands({
        artifact: '/tmp/Elecanvs.zip',
        platform: 'win',
        credentials: { mode: 'certificate-store', windowsThumbprint: 'ABC' },
      }),
    /requires an \.exe artifact/,
  )
})

test('Windows signtool supports certificate thumbprints and redacts PFX passwords', () => {
  const byThumbprint = buildSignCommands({
    artifact: '/tmp/Elecanvs.exe',
    platform: 'win',
    credentials: { mode: 'certificate-store', windowsThumbprint: 'ABC123' },
  })
  assert.deepEqual(byThumbprint.commands[0].slice(0, 2), ['signtool', 'sign'])
  assert.ok(byThumbprint.commands[0].includes('/sha1'))
  assert.ok(byThumbprint.commands[0].includes('ABC123'))
  const byFile = buildSignCommands({
    artifact: '/tmp/Elecanvs.exe',
    platform: 'win',
    credentials: {
      mode: 'pfx',
      windowsCertFile: '/tmp/cert.pfx',
      windowsPassword: 'secret-password',
    },
  })
  const printed = formatCommand(byFile.commands[0], { redact: byFile.redact })
  assert.match(printed, /\/f \/tmp\/cert\.pfx/)
  assert.match(printed, /\/p '<redacted>'/)
  assert.doesNotMatch(printed, /secret-password/)
  assert.equal(shellQuote('plain-value'), 'plain-value')
  assert.equal(shellQuote("a'b"), "'a'\\''b'")
})

test('signing CLI defaults to dry-run and rejects conflicting execution flags', async () => {
  const args = parseCliArgs(['--artifact', '/tmp/Elecanvs.app', '--platform', 'mac'])
  assert.equal(args.execute, false)
  assert.equal(args.bundleNode, false)
  assert.throws(() => parseCliArgs(['--execute', '--dry-run']), /mutually exclusive/)
  assert.equal(await main(['--help']), 0)
  const missing = spawnSync(process.execPath, [script, '--json'], { encoding: 'utf8' })
  assert.equal(missing.status, 1)
})
