import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmod, lstat, mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'

export interface TokenFile {
  version: 1
  currentToken: string
  previousToken?: string
  previousTokenValidUntil?: string
}

export interface TokenSet {
  tokens: string[]
  previousTokenValidUntil?: string
}

function validToken(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !/\s/.test(value)
}

async function assertRegularFile(file: string): Promise<void> {
  try {
    const info = await lstat(file)
    if (!info.isFile() || info.isSymbolicLink())
      throw new Error(`token 文件不是普通文件或为符号链接: ${file}`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

export async function readTokenFile(file: string): Promise<TokenFile> {
  await assertRegularFile(file)
  const text = await readFile(file, 'utf8')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    // A plain token file remains compatible with simple local deployments.
    const token = text.trim()
    if (!validToken(token)) throw new Error(`token 文件为空或格式无效: ${file}`)
    return { version: 1, currentToken: token }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`token 文件必须是对象: ${file}`)
  }
  const record = value as Partial<TokenFile>
  if (record.version !== 1 || !validToken(record.currentToken)) {
    throw new Error(`token 文件需要 version: 1 与非空 currentToken: ${file}`)
  }
  if (record.previousToken !== undefined) {
    if (!validToken(record.previousToken)) throw new Error(`previousToken 无效: ${file}`)
    if (
      record.previousTokenValidUntil === undefined ||
      !Number.isFinite(Date.parse(record.previousTokenValidUntil))
    ) {
      throw new Error(`previousToken 需要有效的 previousTokenValidUntil: ${file}`)
    }
    if (record.previousToken === record.currentToken) {
      throw new Error(`新旧 token 不能相同: ${file}`)
    }
  }
  if (record.previousToken === undefined && record.previousTokenValidUntil !== undefined) {
    throw new Error(`previousTokenValidUntil 需要 previousToken: ${file}`)
  }
  return record as TokenFile
}

export async function loadTokenSet(file: string, now = new Date()): Promise<TokenSet> {
  const record = await readTokenFile(file)
  if (
    record.previousToken &&
    record.previousTokenValidUntil &&
    Date.parse(record.previousTokenValidUntil) > now.getTime()
  ) {
    return {
      tokens: [record.currentToken, record.previousToken],
      previousTokenValidUntil: record.previousTokenValidUntil,
    }
  }
  return { tokens: [record.currentToken] }
}

export function tokenMatches(header: string | undefined, tokens: string[]): boolean {
  if (!header?.startsWith('Bearer ') || tokens.length === 0) return false
  const supplied = Buffer.from(header.slice(7))
  return tokens.some((token) => {
    if (token.length === 0) return false
    const expected = Buffer.from(token)
    return supplied.length === expected.length && timingSafeEqual(supplied, expected)
  })
}

/** Rotate through a same-directory temporary file + fsync + rename; the old file survives failures. */
export async function rotateTokenFile(
  file: string,
  options: { graceSeconds?: number; now?: Date } = {},
): Promise<TokenFile> {
  const graceSeconds = options.graceSeconds ?? 0
  if (!Number.isInteger(graceSeconds) || graceSeconds < 0 || graceSeconds > 2_592_000) {
    throw new Error('宽限期必须是 0–2592000 秒的整数')
  }
  const now = options.now ?? new Date()
  const target = path.resolve(file)
  await assertRegularFile(target)
  let previous: TokenFile | undefined
  try {
    previous = await readTokenFile(target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 })
  const currentToken = randomBytes(32).toString('base64url')
  const next: TokenFile = { version: 1, currentToken }
  if (previous && graceSeconds > 0) {
    next.previousToken = previous.currentToken
    next.previousTokenValidUntil = new Date(now.getTime() + graceSeconds * 1000).toISOString()
  }
  const temporary = path.join(
    path.dirname(target),
    `.${path.basename(target)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`,
  )
  const handle = await open(temporary, 'wx', 0o600)
  try {
    await handle.writeFile(`${JSON.stringify(next, null, 2)}\n`, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  try {
    await chmod(temporary, 0o600)
    await rename(temporary, target)
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined)
  }
  return next
}
