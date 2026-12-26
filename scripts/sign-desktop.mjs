#!/usr/bin/env node
/**
 * Construct and optionally execute macOS codesign/notarytool and Windows
 * signtool commands. Dry-run is the default; execution requires --execute and
 * real credentials/tools. The script never downloads signing credentials.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const MAC_APP = 'Elecanvs.app'

export function shellQuote(value) {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value)) return value
  return `'${value.replaceAll("'", "'\\''")}'`
}

export function formatCommand(args, { redact = [] } = {}) {
  return args
    .map((arg) => {
      const secret = redact.some((item) => item.value === arg)
      return shellQuote(secret ? '<redacted>' : String(arg))
    })
    .join(' ')
}

function missing(values, names) {
  return names.filter((name) => !values[name]?.trim())
}

export function resolveCredentials({
  platform,
  execute = false,
  keychainProfile,
  appleId,
  applePassword,
  teamId,
  windowsThumbprint,
  windowsCertFile,
  windowsPassword,
} = {}) {
  if (platform === 'mac') {
    const keychain = keychainProfile?.trim()
    const missingProfile = missing({ appleId, applePassword, teamId }, [
      'appleId',
      'applePassword',
      'teamId',
    ])
    if (!keychain && missingProfile.length > 0) {
      throw new Error(
        `macOS notarization credentials missing: ${missingProfile.join(', ')}. Set APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID, or pass --keychain-profile PROFILE.`,
      )
    }
    return keychain
      ? { mode: 'keychain-profile', keychainProfile: keychain }
      : { mode: 'apple-id', appleId, applePassword, teamId }
  }
  const thumbprint = windowsThumbprint?.trim()
  const certFile = windowsCertFile?.trim()
  if (!thumbprint && !certFile) {
    throw new Error(
      'Windows signing credentials missing: pass --win-thumbprint SHA1 or --win-cert-file PFX (WIN_CERT_PASSWORD is used for PFX).',
    )
  }
  if (certFile && execute && !windowsPassword) {
    throw new Error('PFX signing requires WIN_CERT_PASSWORD (or --win-password for dry-run only).')
  }
  return thumbprint
    ? { mode: 'certificate-store', windowsThumbprint: thumbprint }
    : { mode: 'pfx', windowsCertFile: certFile, windowsPassword }
}

export function buildSignCommands({
  artifact,
  platform,
  identity,
  execute = false,
  bundledNode = false,
  tempDir = '/tmp/elecanvs-sign',
  credentials = {},
}) {
  if (!artifact) throw new Error('--artifact is required')
  if (!['mac', 'win'].includes(platform)) throw new Error(`unknown signing platform: ${platform}`)
  if (platform === 'mac' && !identity) {
    throw new Error('macOS signing identity missing: pass --mac-identity or set MAC_SIGN_IDENTITY.')
  }
  const suffix = extname(artifact).toLowerCase()
  if (platform === 'win') {
    if (suffix !== '.exe')
      throw new Error(
        'Windows signing requires an .exe artifact (desktop zip/dmg signing is not supported).',
      )
    const args = [
      'signtool',
      'sign',
      '/fd',
      'SHA256',
      '/tr',
      'http://timestamp.digicert.com',
      '/td',
      'SHA256',
    ]
    const redact = []
    if (credentials.mode === 'certificate-store') args.push('/sha1', credentials.windowsThumbprint)
    else {
      args.push('/f', credentials.windowsCertFile)
      if (credentials.windowsPassword) {
        args.push('/p', credentials.windowsPassword)
        redact.push({ value: credentials.windowsPassword })
      }
    }
    args.push(artifact)
    return { commands: [args], redact, platform: 'windows' }
  }

  if (!['.app', '.zip', '.dmg'].includes(suffix)) {
    throw new Error('macOS signing requires an .app, .zip, or .dmg artifact.')
  }
  const credentialsResult = resolveCredentials({ platform: 'mac', execute, ...credentials })
  const sign = (path) => [
    'codesign',
    '--force',
    '--timestamp',
    '--options',
    'runtime',
    '--sign',
    identity,
    path,
  ]
  const submitArgs = ['xcrun', 'notarytool', 'submit', '', '--wait', '--json']
  if (credentialsResult.mode === 'keychain-profile') {
    submitArgs.push('--keychain-profile', credentialsResult.keychainProfile)
  } else {
    submitArgs.push(
      '--apple-id',
      credentialsResult.appleId,
      '--password',
      credentialsResult.applePassword,
      '--team-id',
      credentialsResult.teamId,
    )
  }
  const redact = credentialsResult.applePassword ? [{ value: credentialsResult.applePassword }] : []

  if (suffix === '.app') {
    const commands = [sign(join(artifact, 'Contents', 'MacOS', 'Elecanvs'))]
    const runtimeNode = join(artifact, 'Contents', 'Resources', 'app', 'runtime', 'node')
    if (bundledNode) commands.push(sign(runtimeNode))
    commands.push(sign(artifact))
    const submit = [...submitArgs]
    submit[3] = artifact
    commands.push(
      submit,
      ['xcrun', 'stapler', 'staple', artifact],
      ['xcrun', 'stapler', 'validate', artifact],
    )
    return { commands, redact, platform: 'macos' }
  }
  if (suffix === '.dmg') {
    const submit = [...submitArgs]
    submit[3] = artifact
    return {
      commands: [
        sign(artifact),
        submit,
        ['xcrun', 'stapler', 'staple', artifact],
        ['xcrun', 'stapler', 'validate', artifact],
      ],
      redact,
      platform: 'macos',
    }
  }

  const unpackedRoot = join(tempDir, 'unpacked')
  const unpackedApp = join(unpackedRoot, MAC_APP)
  const intermediateZip = join(tempDir, 'notarization.zip')
  const finalZip = join(tempDir, 'signed.zip')
  const commands = [
    ['ditto', '-x', '-k', artifact, unpackedRoot],
    sign(join(unpackedApp, 'Contents', 'MacOS', 'Elecanvs')),
    sign(unpackedApp),
    ['ditto', '-c', '-k', '--keepParent', unpackedApp, intermediateZip],
    [...submitArgs.slice(0, 3), intermediateZip, ...submitArgs.slice(4)],
    ['xcrun', 'stapler', 'staple', unpackedApp],
    ['zip', '-X', '-r', finalZip, '.'],
    ['mv', '-f', finalZip, artifact],
  ]
  if (bundledNode)
    commands.splice(
      2,
      0,
      sign(join(unpackedApp, 'Contents', 'Resources', 'app', 'runtime', 'node')),
    )
  return { commands, redact, platform: 'macos' }
}

export function parseCliArgs(argv) {
  const args = {
    artifact: undefined,
    platform: undefined,
    identity: process.env.MAC_SIGN_IDENTITY,
    keychainProfile: undefined,
    appleId: process.env.APPLE_ID,
    applePassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
    teamId: process.env.APPLE_TEAM_ID,
    windowsThumbprint: process.env.WIN_CERT_THUMBPRINT,
    windowsCertFile: process.env.WIN_CERT_FILE,
    windowsPassword: process.env.WIN_CERT_PASSWORD,
    execute: false,
    bundleNode: false,
    dryRun: false,
    help: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const next = () => {
      const value = argv[++index]
      if (!value || value.startsWith('--')) throw new Error(`missing value for ${arg}`)
      return value
    }
    if (arg === '--help' || arg === '-h') args.help = true
    else if (arg === '--artifact') args.artifact = resolve(next())
    else if (arg === '--platform') args.platform = next()
    else if (arg === '--mac-identity') args.identity = next()
    else if (arg === '--keychain-profile') args.keychainProfile = next()
    else if (arg === '--apple-id') args.appleId = next()
    else if (arg === '--apple-password') args.applePassword = next()
    else if (arg === '--team-id') args.teamId = next()
    else if (arg === '--win-thumbprint') args.windowsThumbprint = next()
    else if (arg === '--win-cert-file') args.windowsCertFile = resolve(next())
    else if (arg === '--win-password') args.windowsPassword = next()
    else if (arg === '--execute') args.execute = true
    else if (arg === '--bundle-node') args.bundleNode = true
    else if (arg === '--dry-run') args.dryRun = true
    else throw new Error(`unknown argument: ${arg}`)
  }
  if (args.execute && args.dryRun) throw new Error('--execute and --dry-run are mutually exclusive')
  return args
}

export async function main(argv = process.argv.slice(2)) {
  let args
  try {
    args = parseCliArgs(argv)
  } catch (error) {
    console.error(`[elecanvs-sign] ${error.message}`)
    return 1
  }
  if (args.help) {
    console.log(
      'Usage: node scripts/sign-desktop.mjs --artifact PATH --platform mac|win [--bundle-node] [--mac-identity ID] [--keychain-profile NAME] [--win-thumbprint SHA1|--win-cert-file PFX] [--execute|--dry-run]',
    )
    return 0
  }
  let tempDir
  try {
    if (!args.artifact || !args.platform) throw new Error('--artifact and --platform are required')
    if (args.platform === 'win' && args.artifact.toLowerCase().endsWith('.zip')) {
      throw new Error(
        'Windows desktop zip signing is not supported: extract and sign the Windows executable/installer with your release toolchain instead.',
      )
    }
    if (args.execute) tempDir = await mkdtemp(join(tmpdir(), 'elecanvs-sign-'))
    const credentials = resolveCredentials({
      platform: args.platform,
      execute: args.execute,
      ...args,
    })
    const bundledNode =
      args.bundleNode ||
      (args.platform === 'mac' &&
        extname(args.artifact).toLowerCase() === '.app' &&
        existsSync(join(args.artifact, 'Contents', 'Resources', 'app', 'runtime', 'node')))
    const plan = buildSignCommands({
      artifact: args.artifact,
      platform: args.platform,
      identity: args.identity,
      execute: args.execute,
      bundledNode,
      tempDir: tempDir ?? '/tmp/elecanvs-sign',
      credentials,
    })
    console.log(`[elecanvs-sign] ${plan.platform} plan (${args.execute ? 'execute' : 'dry-run'}):`)
    for (const command of plan.commands)
      console.log(`  ${formatCommand(command, { redact: plan.redact })}`)
    if (!args.execute) {
      console.log('[elecanvs-sign] dry-run only; no signing or notarization was performed.')
      return 0
    }
    for (const command of plan.commands) {
      const result = spawnSync(command[0], command.slice(1), {
        stdio: 'inherit',
        env: process.env,
        cwd: command[0] === 'zip' ? join(tempDir, 'unpacked') : undefined,
      })
      if (result.error) throw result.error
      if (result.status !== 0)
        throw new Error(`${command[0]} failed with exit code ${result.status ?? 'unknown'}`)
    }
    console.log(`[elecanvs-sign] completed; signed artifact: ${args.artifact}`)
    return 0
  } catch (error) {
    console.error(`[elecanvs-sign] ${error.message}`)
    return 1
  } finally {
    if (tempDir) await rm(tempDir, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
