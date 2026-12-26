#!/usr/bin/env node
/** Print the honest model E2E matrix from eval/model-matrix.json. */

import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CONFIG_PATH = join(REPO_DIR, 'eval', 'model-matrix.json')

function escapeCell(value) {
  return String(value ?? '—')
    .replaceAll('|', '\\|')
    .replaceAll('\n', ' ')
}

function markdown(config) {
  const rows = config.models.map((model) => {
    const run = model.lastRun
    return [
      model.id,
      model.provider,
      `\`${model.profile}\``,
      `\`${model.writeCommand}\``,
      `${run.status}${run.date ? `（${run.date}）` : ''}`,
      run.evidence ? `[证据](${run.evidence})；${run.note}` : run.note,
    ]
      .map(escapeCell)
      .join(' | ')
  })
  return [
    '| 模型 | 接入方式 | DSH Profile | 写路径命令 | 上次结果 | 说明 / 证据 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((row) => `| ${row} |`),
  ].join('\n')
}

async function main() {
  const args = process.argv.slice(2)
  if (args.some((arg) => arg === '--help' || arg === '-h')) {
    console.log('用法: node scripts/model-matrix.mjs [--json] [--check]')
    return
  }
  const unknown = args.filter((arg) => arg !== '--json' && arg !== '--check')
  if (unknown.length) throw new Error(`未知参数: ${unknown.join(', ')}`)
  const config = JSON.parse(await readFile(CONFIG_PATH, 'utf8'))
  if (
    config.schemaVersion !== 1 ||
    !Array.isArray(config.models) ||
    config.models.length < 2 ||
    config.models.length > 3 ||
    new Set(config.models.map((model) => model.id)).size !== config.models.length
  ) {
    throw new Error('模型矩阵配置无效：需要 2–3 个唯一模型，schemaVersion=1')
  }
  for (const model of config.models) {
    if (!model.profile || !model.writeCommand?.includes(`--profile ${model.profile}`)) {
      throw new Error(`模型 ${model.id} 缺少 profile 或对应的写路径命令`)
    }
    if (!['PASS', 'FAIL', '未执行'].includes(model.lastRun?.status)) {
      throw new Error(`模型 ${model.id} 的上次结果状态无效`)
    }
    if (model.lastRun.status !== '未执行' && !model.lastRun.evidence) {
      throw new Error(`模型 ${model.id} 声称已执行但缺少证据路径`)
    }
  }
  if (args.includes('--json')) console.log(JSON.stringify(config, null, 2))
  else console.log(markdown(config))
}

main().catch((error) => {
  console.error(`FAIL 模型矩阵: ${error.message}`)
  process.exitCode = 1
})
