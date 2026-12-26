import { afterAll, describe, expect, it } from 'vitest'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// End-to-end checks of the documented CLI entry point. They spawn the built
// dist/cli.js, so they only run when the package has been built (root
// `pnpm run verify` builds before testing).
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(packageRoot, '..', '..')
const cli = path.join(packageRoot, 'dist', 'cli.js')
const hasDist = existsSync(cli)

type RunResult = { code: number | null; stdout: string; stderr: string }

function run(args: string[], root: string): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args, '--root', root], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += String(chunk)))
    child.stderr.on('data', (chunk) => (stderr += String(chunk)))
    child.once('error', reject)
    child.once('close', (code) => resolve({ code, stdout, stderr }))
  })
}

describe.skipIf(!hasDist)('CLI entry point', () => {
  let root = ''
  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true })
  })

  it('creates, summarises, traces, exports and patches a document', async () => {
    root = await mkdtemp(path.join(tmpdir(), 'elecanvs-mcp-cli-'))

    const templates = await run(['cli', 'templates'], root)
    expect(templates.code).toBe(0)
    expect(JSON.parse(templates.stdout).templates.length).toBeGreaterThanOrEqual(7)

    const created = await run(
      ['cli', 'create', 'a.elecanvs.json', '--template', 'robot-cell'],
      root,
    )
    expect(created.code, created.stderr).toBe(0)
    expect(JSON.parse(created.stdout).written).toBe(true)

    const summary = await run(['cli', 'summary', 'a.elecanvs.json'], root)
    expect(summary.code).toBe(0)
    const parsed = JSON.parse(summary.stdout)
    expect(parsed.deviceCount).toBeGreaterThan(0)
    expect(typeof parsed.hash).toBe('string')

    const validate = await run(['cli', 'validate', 'a.elecanvs.json'], root)
    expect(JSON.parse(validate.stdout).valid).toBe(true)

    const erc = await run(['cli', 'erc', 'a.elecanvs.json'], root)
    expect(erc.code).toBe(0)
    expect(JSON.parse(erc.stdout)).toHaveProperty('total')

    const symbols = await run(['cli', 'symbols', '断路器', '--limit', '3'], root)
    expect(JSON.parse(symbols.stdout).hits.length).toBeGreaterThan(0)

    const listed = await run(['cli', 'list'], root)
    expect(JSON.parse(listed.stdout).documents.map((d: { path: string }) => d.path)).toContain(
      'a.elecanvs.json',
    )

    const opsPath = path.join(root, 'ops.json')
    await writeFile(opsPath, '[]', 'utf8')
    const patch = await run(['cli', 'patch', 'a.elecanvs.json', '--ops', opsPath], root)
    expect(patch.code, patch.stderr).toBe(0)
    expect(JSON.parse(patch.stdout)).toMatchObject({ applied: 0, written: false })

    const exported = await run(['cli', 'export', 'a.elecanvs.json', 'bom'], root)
    expect(exported.code, exported.stderr).toBe(0)
    expect(JSON.parse(exported.stdout).format).toBe('bom')

    const missing = await run(['cli', 'summary', 'missing.elecanvs.json'], root)
    expect(missing.code).toBe(1)

    const unknown = await run(['cli', 'not-a-command'], root)
    expect(unknown.code).toBe(2)
  })

  it('inspects terminal strips and previews a shorting group', async () => {
    root = await mkdtemp(path.join(tmpdir(), 'elecanvs-mcp-cli-'))
    await copyFile(
      path.join(repoRoot, 'examples', 'cabinet-wiring.elecanvs.json'),
      path.join(root, 'cabinet.elecanvs.json'),
    )

    const listed = await run(['cli', 'terminal', 'list', 'cabinet.elecanvs.json'], root)
    expect(listed.code, listed.stderr).toBe(0)
    expect(JSON.parse(listed.stdout).strips.length).toBeGreaterThan(0)

    const inspected = await run(['cli', 'terminal', 'inspect', 'cabinet.elecanvs.json', 'X1'], root)
    expect(inspected.code, inspected.stderr).toBe(0)

    const checked = await run(['cli', 'terminal', 'check', 'cabinet.elecanvs.json'], root)
    expect(checked.code, checked.stderr).toBe(0)

    const preview = await run(
      ['cli', 'terminal', 'shorting', 'cabinet.elecanvs.json', 'X1', '--text', '1-2'],
      root,
    )
    expect(preview.code, preview.stderr).toBe(0)
    expect(JSON.parse(preview.stdout)).toMatchObject({ ok: true, written: false })

    const explained = await run(['cli', 'explain', 'cabinet.elecanvs.json', 'X1'], root)
    expect(explained.code, explained.stderr).toBe(0)
    expect(typeof JSON.parse(explained.stdout).text).toBe('string')

    const traced = await run(['cli', 'trace', 'cabinet.elecanvs.json', '--from', 'X1'], root)
    expect(traced.code, traced.stderr).toBe(0)
    expect(JSON.parse(traced.stdout)).toHaveProperty('found', true)
  })

  it('runs all six terminal write CLIs with preview and write modes', async () => {
    root = await mkdtemp(path.join(tmpdir(), 'elecanvs-mcp-cli-'))
    await copyFile(
      path.join(repoRoot, 'examples', 'cabinet-wiring.elecanvs.json'),
      path.join(root, 'cabinet.elecanvs.json'),
    )
    const created = await run(
      [
        'cli',
        'terminal',
        'create',
        'cabinet.elecanvs.json',
        '--tag',
        'X9',
        '--count',
        '3',
        '--write',
      ],
      root,
    )
    expect(created.code, created.stderr).toBe(0)
    expect(JSON.parse(created.stdout)).toMatchObject({
      ok: true,
      written: true,
      tag: 'X9',
      strip: { totalUnits: 3 },
    })

    const configured = await run(
      ['cli', 'terminal', 'configure', 'cabinet.elecanvs.json', 'X9', '--pitch', '80', '--write'],
      root,
    )
    expect(configured.code, configured.stderr).toBe(0)
    expect(JSON.parse(configured.stdout)).toMatchObject({ ok: true, written: true })

    const appendPreview = await run(
      ['cli', 'terminal', 'append', 'cabinet.elecanvs.json', 'X9', '--count', '2'],
      root,
    )
    expect(appendPreview.code, appendPreview.stderr).toBe(0)
    expect(JSON.parse(appendPreview.stdout)).toMatchObject({
      ok: true,
      written: false,
      totalUnits: 5,
    })

    const renumbered = await run(
      ['cli', 'terminal', 'auto-renumber', 'cabinet.elecanvs.json', 'X9', '--write'],
      root,
    )
    expect(renumbered.code, renumbered.stderr).toBe(0)
    expect(JSON.parse(renumbered.stdout)).toMatchObject({ ok: true, written: true })

    const inspected = await run(['cli', 'terminal', 'inspect', 'cabinet.elecanvs.json', 'X9'], root)
    const units = JSON.parse(inspected.stdout).units as Array<{ externalPortIds: string[] }>
    const bridged = await run(
      [
        'cli',
        'terminal',
        'bridge',
        'cabinet.elecanvs.json',
        'X9',
        units[0].externalPortIds[0],
        units[1].externalPortIds[0],
        '--write',
      ],
      root,
    )
    expect(bridged.code, bridged.stderr).toBe(0)
    expect(JSON.parse(bridged.stdout)).toMatchObject({ ok: true, written: true, bridgeCount: 1 })

    const exportPreview = await run(
      ['cli', 'terminal', 'export', 'cabinet.elecanvs.json', 'X9', 'csv', '--out', 'X9.csv'],
      root,
    )
    expect(exportPreview.code, exportPreview.stderr).toBe(0)
    expect(JSON.parse(exportPreview.stdout)).toMatchObject({ ok: true, written: false })
    expect(existsSync(path.join(root, 'X9.csv'))).toBe(false)
    const exported = await run(
      [
        'cli',
        'terminal',
        'export',
        'cabinet.elecanvs.json',
        'X9',
        'csv',
        '--out',
        'X9.csv',
        '--write',
      ],
      root,
    )
    expect(exported.code, exported.stderr).toBe(0)
    expect(JSON.parse(exported.stdout)).toMatchObject({ ok: true, written: true })
    expect(existsSync(path.join(root, 'X9.csv'))).toBe(true)

    const missing = await run(
      ['cli', 'terminal', 'append', 'cabinet.elecanvs.json', 'NOPE', '--write'],
      root,
    )
    expect(missing.code).toBe(1)
    expect(JSON.parse(missing.stderr).code).toBe('STRIP_NOT_FOUND')
  })
})
