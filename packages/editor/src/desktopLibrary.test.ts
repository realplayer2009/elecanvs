import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DesktopLibraryError,
  openDesktopLibraryProject,
  probeDesktopLibrary,
  refreshDesktopLibrary,
  saveDesktopLibraryProject,
} from './desktopLibrary'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('desktopLibrary', () => {
  it('probes the standalone server and filters malformed entries', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        ok: true,
        root: '/Users/ana/Documents/Elecanvs',
        projects: [
          {
            folder: '配电柜图纸',
            title: '配电柜图纸',
            documentId: 'doc-1',
            projectId: 'proj-1',
            deviceCount: 12,
            wireCount: 8,
            updatedAt: '2026-12-26T10:00:00.000Z',
          },
          { folder: 'missing-title' },
          'garbage',
        ],
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('__ELECANVS_DESKTOP_LIBRARY__', true)

    const info = await probeDesktopLibrary()
    expect(fetchMock).toHaveBeenCalledWith('/api/projects', {
      headers: { Accept: 'application/json' },
    })
    expect(info).toEqual({
      root: '/Users/ana/Documents/Elecanvs',
      projects: [
        {
          folder: '配电柜图纸',
          title: '配电柜图纸',
          documentId: 'doc-1',
          projectId: 'proj-1',
          deviceCount: 12,
          wireCount: 8,
          updatedAt: '2026-12-26T10:00:00.000Z',
        },
      ],
    })
  })

  it('does not call the API when the desktop marker is absent', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await probeDesktopLibrary()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('treats any non-library host as "not desktop"', async () => {
    vi.stubGlobal('__ELECANVS_DESKTOP_LIBRARY__', true)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<!doctype html>', { status: 200 })),
    )
    expect(await probeDesktopLibrary()).toBeNull()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ ok: false }, 404)))
    expect(await probeDesktopLibrary()).toBeNull()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ ok: true, root: '/x' })))
    expect(await probeDesktopLibrary()).toBeNull()

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    expect(await probeDesktopLibrary()).toBeNull()
  })

  it('refreshes the list and surfaces server error codes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          ok: true,
          root: 'C:\\Users\\ana\\Documents\\Elecanvs',
          projects: [{ folder: '图A', title: '图A', updatedAt: '' }],
        }),
      ),
    )
    const info = await refreshDesktopLibrary()
    expect(info.root).toBe('C:\\Users\\ana\\Documents\\Elecanvs')
    expect(info.projects).toHaveLength(1)
    expect(info.projects[0].folder).toBe('图A')

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ ok: false, error: 'FORBIDDEN', message: 'bad origin' }, 403),
        ),
    )
    await expect(refreshDesktopLibrary()).rejects.toMatchObject({
      name: 'DesktopLibraryError',
      code: 'FORBIDDEN',
      message: 'bad origin',
    })
  })

  it('opens a folder with a POST body and validates the source payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        ok: true,
        folder: '图A',
        source: {
          fileName: 'project.elecanvs',
          kind: 'project',
          text: '{"format":"elecanvs-project"}',
        },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const opened = await openDesktopLibraryProject('图A')
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder: '图A' }),
    })
    expect(opened.folder).toBe('图A')
    expect(opened.source.fileName).toBe('project.elecanvs')

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ ok: true, folder: '图A', source: { text: 'x' } })),
    )
    await expect(openDesktopLibraryProject('图A')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    })
  })

  it('saves into the library and reports created vs overwritten', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          folder: '图A',
          created: true,
          writtenPaths: ['project.elecanvs', 'document.json'],
          savedAt: '2026-12-26T10:01:00.000Z',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          folder: '图A',
          created: false,
          writtenPaths: ['project.elecanvs'],
        }),
      )
    vi.stubGlobal('fetch', fetchMock)

    const files = [{ path: 'project.elecanvs', mediaType: 'application/json', content: '{}' }]
    const identity = { documentId: 'doc-1', projectId: 'proj-1' }
    const created = await saveDesktopLibraryProject({ identity, files })
    expect(created).toMatchObject({ folder: '图A', created: true })
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST' })

    const overwritten = await saveDesktopLibraryProject({ folder: '图A', identity, files })
    expect(overwritten).toMatchObject({ folder: '图A', created: false })
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string)).toMatchObject({ folder: '图A' })
  })

  it('throws a DesktopLibraryError on identity conflicts', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { ok: false, error: 'IDENTITY_CONFLICT', message: '图纸已被其他文件占用' },
            409,
          ),
        ),
    )
    const error = await saveDesktopLibraryProject({
      folder: '图A',
      identity: { documentId: 'doc-2' },
      files: [],
    }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DesktopLibraryError)
    expect((error as DesktopLibraryError).code).toBe('IDENTITY_CONFLICT')
  })
})
