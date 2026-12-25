import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import { createTerminalTools } from './dsh.js'

const cleanup: string[] = []

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function makeWorkspace(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'elecanvs-terminal-session-'))
  cleanup.push(dir)
  await writeFile(join(dir, 'doc.elecanvs.json'), JSON.stringify(SAMPLE_10KV_SECONDARY), 'utf8')
  return dir
}

describe('terminal-plugin per-session workspace root', () => {
  it('routes concurrent writes to each session workspace', async () => {
    const workspaceA = await makeWorkspace()
    const workspaceB = await makeWorkspace()
    const fallback = await makeWorkspace()
    const sessionA = { id: 'session-a', header: { cwd: workspaceA } }
    const sessionB = { id: 'session-b', header: { cwd: workspaceB } }
    const tools = createTerminalTools({ rootDir: fallback }, { requireSession: true })
    const create = tools.find((tool) => tool.name === 'terminal_create')!
    const [previewA, previewB] = await Promise.all([
      create.execute(
        { path: 'doc.elecanvs.json', tag: 'XTA', unitCount: 4, write: false },
        { agent: { session: sessionA } },
      ),
      create.execute(
        { path: 'doc.elecanvs.json', tag: 'XTB', unitCount: 4, write: false },
        { agent: { session: sessionB } },
      ),
    ])
    const [resultA, resultB] = await Promise.all([
      create.execute(
        {
          path: 'doc.elecanvs.json',
          tag: 'XTA',
          unitCount: 4,
          write: true,
          expectedHash: (previewA as { hash: string }).hash,
        },
        { agent: { session: sessionA } },
      ),
      create.execute(
        {
          path: 'doc.elecanvs.json',
          tag: 'XTB',
          unitCount: 4,
          write: true,
          expectedHash: (previewB as { hash: string }).hash,
        },
        { agent: { session: sessionB } },
      ),
    ])

    expect((resultA as { written: boolean }).written).toBe(true)
    expect((resultB as { written: boolean }).written).toBe(true)
    const rawA = await readFile(join(workspaceA, 'doc.elecanvs.json'), 'utf8')
    const rawB = await readFile(join(workspaceB, 'doc.elecanvs.json'), 'utf8')
    const rawFallback = await readFile(join(fallback, 'doc.elecanvs.json'), 'utf8')
    expect(rawA).toContain('"XTA"')
    expect(rawA).not.toContain('"XTB"')
    expect(rawB).toContain('"XTB"')
    expect(rawB).not.toContain('"XTA"')
    expect(rawFallback).not.toContain('"XTA"')
    expect(rawFallback).not.toContain('"XTB"')
  })

  it('fails closed when the session or its header.cwd is missing', async () => {
    const workspace = await makeWorkspace()
    const summary = createTerminalTools({ rootDir: workspace }, { requireSession: true }).find(
      (tool) => tool.name === 'terminal_list',
    )!
    await expect(summary.execute({ path: 'doc.elecanvs.json' })).rejects.toThrow(
      /WORKING_DIRECTORY_UNAVAILABLE/,
    )

    const noCwd = createTerminalTools({ rootDir: workspace }, { requireSession: true }).find(
      (tool) => tool.name === 'terminal_list',
    )!
    await expect(
      noCwd.execute({ path: 'doc.elecanvs.json' }, { agent: { session: { id: 's', header: {} } } }),
    ).rejects.toThrow(/工作区路径无效或缺失/)
  })
})
