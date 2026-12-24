/**
 * Shared JSON Schema compiler and Standard Schema v1 Config factory for dsh plugins.
 */

export interface RootDirPluginConfig {
  rootDir: string
}

export interface StandardSchemaResult<T> {
  value?: T
  issues?: Array<{ message: string }>
}

export interface StandardSchemaV1<T> {
  '~standard': {
    version: 1
    vendor: string
    validate(value: unknown): StandardSchemaResult<T>
  }
}

/**
 * Compile the author-friendly per-property DSL into the raw JSON Schema dsh sends to models.
 * Extracts `required` into the top-level array and validates/preserves array `items`.
 */
export function compileParameterSchema(
  spec: Record<string, Record<string, unknown>>,
): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  const required: string[] = []

  for (const [name, definition] of Object.entries(spec)) {
    const { required: isRequired, ...schema } = definition
    if (schema.type === 'array') {
      const items = schema.items
      if (typeof items !== 'object' || items === null || Array.isArray(items)) {
        throw new Error(`参数 "${name}" 的类型为 array，必须提供有效的 items schema`)
      }
      properties[name] = { ...schema, items }
    } else {
      properties[name] = schema
    }
    if (isRequired === true) required.push(name)
  }

  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  }
}

/**
 * Build a Standard Schema v1 Config validator enforcing a non-empty string `rootDir`.
 */
export function createRootDirConfig(vendor: string): StandardSchemaV1<RootDirPluginConfig> {
  return {
    '~standard': {
      version: 1 as const,
      vendor,
      validate(value: unknown) {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
          return { issues: [{ message: `${vendor} config 必须是对象，且包含 rootDir 字符串` }] }
        }
        const rootDir = (value as Record<string, unknown>).rootDir
        if (typeof rootDir !== 'string' || !rootDir.trim()) {
          return { issues: [{ message: `${vendor} config.rootDir 必须是非空字符串路径` }] }
        }
        return { value: { rootDir: rootDir.trim() } satisfies RootDirPluginConfig }
      },
    },
  }
}
