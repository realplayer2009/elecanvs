import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import { createElecanvsTools } from './index.js'

const cleanup: string[] = []

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function makeWorkspace(title: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'elecanvs-session-root-'))
  cleanup.push(dir)
  const doc = { ...SAMPLE_10KV_SECONDARY, title }
  await writeFile(join(dir, 'doc.elecanvs.json'), JSON.stringify(doc), 'utf8')
  return dir
}

describe('dsh-plugin per-session workspace root', () => {
  it('routes concurrent read calls to each session workspace instead of config.rootDir', async () => {
    const workspaceA = await makeWorkspace('Workspace A')
    const workspaceB = await makeWorkspace('Workspace B')
    const fallback = await makeWorkspace('Fallback root')
    // DSH 0.3.0-rc.5's native contract: the session carries its own workspace.
    const sessionA = { id: 'session-a', header: { cwd: workspaceA } }
    const sessionB = { id: 'session-b', header: { cwd: workspaceB } }
    const tools = createElecanvsTools({ rootDir: fallback }, { requireSession: true })
    const summary = tools.find((tool) => tool.name === 'elecanvs_summary')!

    const [resultA, resultB] = await Promise.all([
      summary.execute({ path: 'doc.elecanvs.json' }, { agent: { session: sessionA } }),
      summary.execute({ path: 'doc.elecanvs.json' }, { agent: { session: sessionB } }),
    ])
    expect((resultA as { title: string }).title).toBe('Workspace A')
    expect((resultB as { title: string }).title).toBe('Workspace B')
  })

  it('writes through the gateway of the session workspace only', async () => {
    const workspace = await makeWorkspace('Write target')
    const fallback = await makeWorkspace('Fallback root')
    const session = { id: 'session-write', header: { cwd: workspace } }
    const tools = createElecanvsTools({ rootDir: fallback }, { requireSession: true })
    const patch = tools.find((tool) => tool.name === 'elecanvs_apply_patch')!
    const preview = (await patch.execute(
      {
        path: 'doc.elecanvs.json',
        ops: [{ op: 'rename_wire_label', id: 'w1', label: '101-SESSION' }],
        write: false,
      },
      { agent: { session } },
    )) as { hash: string }
    const result = (await patch.execute(
      {
        path: 'doc.elecanvs.json',
        ops: [{ op: 'rename_wire_label', id: 'w1', label: '101-SESSION' }],
        write: true,
        expectedHash: preview.hash,
      },
      { agent: { session } },
    )) as { written: boolean }

    expect(result.written).toBe(true)
    expect(await readFile(join(workspace, 'doc.elecanvs.json'), 'utf8')).toContain('101-SESSION')
    expect(await readFile(join(fallback, 'doc.elecanvs.json'), 'utf8')).not.toContain('101-SESSION')
  })

  it('fails closed without a session, without a session cwd, and on a legacy remote host', async () => {
    const workspace = await makeWorkspace('Workspace')
    const session = { id: 'session-remote' }
    const base = createElecanvsTools({ rootDir: workspace }, { requireSession: true })
    const summary = base.find((tool) => tool.name === 'elecanvs_summary')!
    await expect(summary.execute({ path: 'doc.elecanvs.json' })).rejects.toThrow(
      /WORKING_DIRECTORY_UNAVAILABLE/,
    )

    const remote = createElecanvsTools(
      { rootDir: workspace },
      {
        workingDirectory: {
          get: () => workspace,
          host: () => ({ id: 'remote-ssh', cwd: '/srv/elecanvs' }),
        },
        requireSession: true,
      },
    ).find((tool) => tool.name === 'elecanvs_summary')!
    await expect(
      remote.execute({ path: 'doc.elecanvs.json' }, { agent: { session } }),
    ).rejects.toThrow(/远程执行主机/)

    const noCwd = createElecanvsTools({ rootDir: workspace }, { requireSession: true }).find(
      (tool) => tool.name === 'elecanvs_summary',
    )!
    await expect(
      noCwd.execute(
        { path: 'doc.elecanvs.json' },
        { agent: { session: { id: 'session-no-cwd', header: {} } } },
      ),
    ).rejects.toThrow(/工作区路径无效或缺失/)
  })
})
