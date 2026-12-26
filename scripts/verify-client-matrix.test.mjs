import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { CLIENTS, STEPS, runMatrix } from './verify-client-matrix.mjs'

test('完整协议矩阵生成 JSON/Markdown，并如实标注客户端未实测', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'elecanvs-client-matrix-test-'))
  const jsonPath = path.join(root, 'CLIENT_MATRIX.json')
  const markdownPath = path.join(root, 'CLIENT_MATRIX.md')
  try {
    await writeFile(
      markdownPath,
      '# 测试报告\n\n<!-- CLIENT_MATRIX_RESULTS_START -->\n旧内容\n<!-- CLIENT_MATRIX_RESULTS_END -->\n',
      'utf8',
    )
    const report = await runMatrix({ jsonPath, markdownPath })
    assert.equal(report.summary.verdict, 'PASS')
    assert.equal(report.summary.passedSteps, 14)
    assert.equal(report.summary.totalSteps, 14)
    assert.equal(report.summary.protocolTransportsPassed, 2)
    assert.equal(report.summary.clientGuisTested, 0)
    assert.equal(report.verification.clientGuiTested, false)
    assert.equal(report.clients.length, 5)
    assert.deepEqual(
      report.clients.map((client) => client.id),
      CLIENTS.map((client) => client.id),
    )
    for (const transport of report.transports) {
      assert.equal(transport.status, 'passed')
      assert.deepEqual(
        transport.steps.map((step) => step.id),
        STEPS,
      )
      assert.ok(transport.steps.every((step) => step.status === 'passed' && step.evidence))
    }

    const saved = JSON.parse(await readFile(jsonPath, 'utf8'))
    assert.equal(saved.summary.verdict, 'PASS')
    assert.equal(saved.transports.length, 2)
    assert.ok(saved.transports.find((transport) => transport.id === 'http').auth.includes('401'))
    assert.doesNotMatch(
      JSON.stringify(saved),
      /authorization|"[a-f0-9]{64}"/i,
      '报告不得泄露 Bearer token',
    )

    const markdown = await readFile(markdownPath, 'utf8')
    assert.match(markdown, /2 种传输 × 7 步/)
    assert.match(markdown, /5 客户端 × 7 步/)
    assert.equal((markdown.match(/协议 ✓ \/ GUI —/g) ?? []).length, 35)
    assert.doesNotMatch(markdown, /旧内容/)
    assert.match(markdown, /<!-- CLIENT_MATRIX_RESULTS_START -->/)
    assert.match(markdown, /<!-- CLIENT_MATRIX_RESULTS_END -->/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
