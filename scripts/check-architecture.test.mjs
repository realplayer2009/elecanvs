import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { checkArchitecture } from './check-architecture.mjs'

function fixture(extra = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'elecanvs-arch-'))
  const write = (relative, content) => {
    const file = path.join(root, relative)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  write('package.json', JSON.stringify({ name: 'fixture', private: true }))
  write(
    'packages/editor/package.json',
    JSON.stringify({ name: '@elecanvs/editor', dependencies: {} }),
  )
  for (const [relative, content] of Object.entries(extra)) write(relative, content)
  return root
}

function withFixture(extra, run) {
  const root = fixture(extra)
  try {
    return run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('clean minimal fixture passes', () => {
  withFixture({}, (root) => {
    assert.deepEqual(checkArchitecture(root), [])
  })
})

test('Node builtin in browser package is reported, terminal-plugin dsh entry is allowed', () => {
  withFixture(
    {
      'packages/ir/src/a.ts': "import { readFileSync } from 'node:fs'\n",
      'packages/terminal-plugin/src/dsh.ts': "import { readFileSync } from 'node:fs'\n",
    },
    (root) => {
      const issues = checkArchitecture(root)
      assert.equal(issues.length, 1)
      assert.match(issues[0], /packages\/ir\/src\/a\.ts.*Node builtin/)
    },
  )
})

test('forbidden dependency is reported', () => {
  withFixture(
    {
      'packages/symbols/package.json': JSON.stringify({
        name: '@elecanvs/symbols',
        dependencies: { '@tldraw/tldraw': '1.0.0' },
      }),
    },
    (root) => {
      const issues = checkArchitecture(root)
      assert.equal(issues.length, 1)
      assert.match(issues[0], /forbidden dependency "@tldraw\/tldraw"/)
    },
  )
})

test('editor importing Node-only DSH entry is reported', () => {
  withFixture(
    {
      'packages/editor/src/a.ts': "import { x } from '@elecanvs/terminal-plugin/dsh'\n",
    },
    (root) => {
      const issues = checkArchitecture(root)
      assert.ok(issues.some((issue) => /editor imports Node-only module/.test(issue)))
    },
  )
})

test('browser-safe package importing upward is reported', () => {
  withFixture(
    {
      'packages/importers/src/a.ts': "import { x } from '@elecanvs/dsh-utils'\n",
    },
    (root) => {
      const issues = checkArchitecture(root)
      assert.equal(issues.length, 1)
      assert.match(issues[0], /browser-safe package imports upward/)
    },
  )
})

test('undeclared workspace import is reported', () => {
  withFixture(
    {
      'packages/ir/package.json': JSON.stringify({ name: '@elecanvs/ir', dependencies: {} }),
      'packages/ir/src/a.ts': "import { x } from '@elecanvs/symbols'\n",
    },
    (root) => {
      const issues = checkArchitecture(root)
      assert.ok(
        issues.some((issue) => /undeclared workspace dependency "@elecanvs\/symbols"/.test(issue)),
      )
    },
  )
})

test('workspace dependency cycle is reported', () => {
  withFixture(
    {
      'packages/ir/package.json': JSON.stringify({
        name: '@elecanvs/ir',
        dependencies: { '@elecanvs/symbols': 'workspace:*' },
      }),
      'packages/symbols/package.json': JSON.stringify({
        name: '@elecanvs/symbols',
        dependencies: { '@elecanvs/ir': 'workspace:*' },
      }),
    },
    (root) => {
      const issues = checkArchitecture(root)
      assert.ok(issues.some((issue) => /workspace dependency cycle/.test(issue)))
    },
  )
})

test('terminal-plugin browser tsconfig must not include Node types', () => {
  withFixture(
    {
      'packages/terminal-plugin/package.json': JSON.stringify({
        name: '@elecanvs/terminal-plugin',
        dependencies: {},
      }),
      'packages/terminal-plugin/tsconfig.browser.json': JSON.stringify({
        compilerOptions: { types: ['node'] },
        include: ['src/index.ts'],
      }),
    },
    (root) => {
      const issues = checkArchitecture(root)
      assert.ok(issues.some((issue) => /compilerOptions\.types must be \[\]/.test(issue)))
    },
  )
})

test('God component line budget is enforced', () => {
  withFixture(
    {
      'packages/editor/src/App.tsx': `${'// filler\n'.repeat(3401)}`,
    },
    (root) => {
      const issues = checkArchitecture(root)
      assert.ok(issues.some((issue) => /App\.tsx: 3402 lines exceeds line budget 3400/.test(issue)))
    },
  )
})
