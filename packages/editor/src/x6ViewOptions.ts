/**
 * X6 的 `CellView.getOptions({ graph })` 在每个单元格视图创建时都会执行：
 * 先深拷贝视图默认值，再用 lodash `merge(ret, { graph })` 把 Graph 实例合并进去。
 * 这个 merge 会把 Graph 的每个自有属性都送进 lodash 的类型判断
 * （`getRawTag` / `isPlainObject` / `baseIsArguments`），成为大图导入里最大的
 * 单项开销（2000 图元 ≈16% 的采样时间）。
 *
 * X6 的 scheduler 只会以 `{ graph }` 这一种形态调用 getOptions，所以把热路径
 * 换成「浅拷贝默认值 + 按引用赋 graph」——结果与 lodash merge 相同（Graph 不是
 * plain object，lodash 同样是按引用赋值）。其它调用形态（例如 `CellView.config`
 * 传入 bootstrap/actions/events）继续走 X6 自己的实现。
 */

type AnyRecord = Record<string, unknown>

interface CellViewStatic {
  getDefaults(): AnyRecord
  getOptions(options: AnyRecord): AnyRecord
}

const patched = new WeakSet<object>()

function copyDefaults(defaults: AnyRecord): AnyRecord {
  const ret: AnyRecord = { ...defaults }
  if (Array.isArray(defaults.bootstrap)) ret.bootstrap = [...defaults.bootstrap]
  if (defaults.actions && typeof defaults.actions === 'object') {
    const actions: AnyRecord = {}
    for (const [key, value] of Object.entries(defaults.actions as AnyRecord)) {
      actions[key] = Array.isArray(value) ? [...value] : value
    }
    ret.actions = actions
  }
  if (defaults.events && typeof defaults.events === 'object') {
    ret.events = { ...(defaults.events as AnyRecord) }
  }
  if (defaults.documentEvents && typeof defaults.documentEvents === 'object') {
    ret.documentEvents = { ...(defaults.documentEvents as AnyRecord) }
  }
  return ret
}

export function installFastCellViewOptions(cellView: unknown): void {
  const ctor = cellView as CellViewStatic | undefined
  if (!ctor || typeof ctor.getOptions !== 'function' || typeof ctor.getDefaults !== 'function')
    return
  if (patched.has(ctor as unknown as object)) return
  patched.add(ctor as unknown as object)
  const originalGetOptions = ctor.getOptions.bind(ctor)
  ctor.getOptions = function fastGetOptions(this: unknown, options: AnyRecord): AnyRecord {
    if (!options || typeof options !== 'object') return originalGetOptions(options)
    const keys = Object.keys(options)
    if (keys.length !== 1 || keys[0] !== 'graph' || options.graph == null) {
      return originalGetOptions(options)
    }
    const ret = copyDefaults(ctor.getDefaults())
    ret.graph = options.graph
    return ret
  }
}
