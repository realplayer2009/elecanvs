/**
 * Safe workspace path resolution with lexical containment and realpath symlink-escape protection.
 */

import { lstatSync, readlinkSync, realpathSync } from 'node:fs'
import { basename, dirname, resolve, sep } from 'node:path'
import { DshToolError } from './errors.js'

export type SafePathResult =
  | { ok: true; path: string }
  | { ok: false; code: 'PATH_OUTSIDE_ROOT' | 'INVALID_PATH'; message: string }

const MAX_SYMLINK_DEPTH = 32

function isInsideRoot(root: string, target: string): boolean {
  return target === root || target.startsWith(`${root}${sep}`)
}

function getErrCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code?: unknown }).code)
    : undefined
}

/**
 * Resolve the canonical realpath of a path that may not exist yet by walking up to the
 * nearest existing ancestor, resolving its realpath, and re-appending remaining segments.
 * Also follows dangling symlinks so a symlink pointing to a non-existent path outside
 * rootDir is still caught.
 */
function resolveCanonicalPath(inputPath: string, depth = 0): string {
  if (depth > MAX_SYMLINK_DEPTH) {
    throw new DshToolError({
      code: 'INVALID_PATH',
      message: `符号链接层级过深或存在循环: ${inputPath}`,
      path: inputPath,
    })
  }

  const absolute = resolve(inputPath)
  const tail: string[] = []
  let current = absolute

  while (true) {
    try {
      const real = realpathSync(current)
      return tail.length > 0 ? resolve(real, ...tail.reverse()) : real
    } catch (err) {
      const code = getErrCode(err)
      if (code === 'ELOOP') {
        throw new DshToolError({
          code: 'INVALID_PATH',
          message: `检测到循环符号链接: ${inputPath}`,
          path: inputPath,
          cause: err,
        })
      }
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        throw err
      }

      // Check if current itself is a dangling symlink whose target may escape rootDir.
      try {
        const stat = lstatSync(current)
        if (stat.isSymbolicLink()) {
          const linkTarget = readlinkSync(current)
          const resolvedLink = resolve(dirname(current), linkTarget)
          const canonicalLink = resolveCanonicalPath(resolvedLink, depth + 1)
          return tail.length > 0 ? resolve(canonicalLink, ...tail.reverse()) : canonicalLink
        }
      } catch (lstatErr) {
        const lstatCode = getErrCode(lstatErr)
        if (lstatCode !== 'ENOENT' && lstatCode !== 'ENOTDIR') {
          throw lstatErr
        }
      }

      const parent = dirname(current)
      if (parent === current) {
        return tail.length > 0 ? resolve(current, ...tail.reverse()) : current
      }
      tail.push(basename(current))
      current = parent
    }
  }
}

/**
 * Safely resolve `candidate` inside `rootDir`. Rejects empty/null-byte paths,
 * lexical `..` traversal, and symlink escapes (including non-existent targets).
 */
export function resolveSafePath(rootDir: string, candidate: string): SafePathResult {
  if (typeof rootDir !== 'string' || !rootDir.trim()) {
    return { ok: false, code: 'INVALID_PATH', message: 'rootDir 必须是非空字符串路径' }
  }
  if (typeof candidate !== 'string' || !candidate.trim()) {
    return { ok: false, code: 'INVALID_PATH', message: '文件路径不能为空' }
  }
  if (candidate.includes('\0') || rootDir.includes('\0')) {
    return { ok: false, code: 'INVALID_PATH', message: '路径包含非法空字符' }
  }

  const root = resolve(rootDir)
  const target = resolve(root, candidate)

  if (!isInsideRoot(root, target)) {
    return { ok: false, code: 'PATH_OUTSIDE_ROOT', message: `路径越界: ${candidate}` }
  }

  try {
    const realRoot = resolveCanonicalPath(root)
    const realTarget = resolveCanonicalPath(target)
    if (!isInsideRoot(realRoot, realTarget)) {
      return {
        ok: false,
        code: 'PATH_OUTSIDE_ROOT',
        message: `路径越界（符号链接逃逸）: ${candidate}`,
      }
    }
    return { ok: true, path: realTarget }
  } catch (err) {
    if (err instanceof DshToolError && err.code === 'INVALID_PATH') {
      return { ok: false, code: 'INVALID_PATH', message: err.message }
    }
    return {
      ok: false,
      code: 'INVALID_PATH',
      message: `无法解析路径: ${candidate} (${err instanceof Error ? err.message : String(err)})`,
    }
  }
}

/**
 * Resolve `candidate` inside `rootDir` or throw a structured `DshToolError`.
 * Error messages for escapes always contain `路径越界`.
 */
export function assertSafePath(rootDir: string, candidate: string): string {
  const result = resolveSafePath(rootDir, candidate)
  if (!result.ok) {
    throw new DshToolError({
      code: result.code,
      message: result.message,
      path: candidate,
      ...(result.code === 'PATH_OUTSIDE_ROOT'
        ? {
            expected: '位于工作区 rootDir 之内的路径（相对路径以 rootDir 为基准）',
            actual: candidate,
          }
        : { expected: '有效的非空相对路径', actual: candidate }),
      suggestion:
        result.code === 'PATH_OUTSIDE_ROOT'
          ? '请使用位于工作区 rootDir 之内的相对路径，且不要通过符号链接指向工作区外'
          : '请提供有效的非空文件路径',
    })
  }
  return result.path
}
