import { describe, expect, it } from 'vitest'
import { attachMiddleButtonPan, MIDDLE_PAN_CLASS } from './middleButtonPan.js'

type Listener = (event: unknown) => void

function createTarget() {
  const listeners = new Map<string, Set<Listener>>()
  return {
    addEventListener(type: string, listener: Listener) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(listener)
    },
    removeEventListener(type: string, listener: Listener) {
      listeners.get(type)?.delete(listener)
    },
    emit(type: string, event: unknown = {}) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0
    },
  }
}

function createContainer() {
  const classes = new Set<string>()
  return {
    ...createTarget(),
    classList: {
      add: (token: string) => classes.add(token),
      remove: (token: string) => classes.delete(token),
      contains: (token: string) => classes.has(token),
    },
  }
}

interface FakeMouseEvent {
  button: number
  clientX: number
  clientY: number
  defaultPrevented: boolean
  propagationStopped: boolean
  preventDefault: () => void
  stopImmediatePropagation: () => void
}

function mouseEvent(button: number, clientX = 0, clientY = 0): FakeMouseEvent {
  const event: FakeMouseEvent = {
    button,
    clientX,
    clientY,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault: () => {
      event.defaultPrevented = true
    },
    stopImmediatePropagation: () => {
      event.propagationStopped = true
    },
  }
  return event
}

function setup() {
  const container = createContainer()
  const win = createTarget()
  const deltas: Array<[number, number]> = []
  const detach = attachMiddleButtonPan(
    container as unknown as HTMLElement,
    (dx, dy) => deltas.push([dx, dy]),
    win as unknown as Window,
  )
  return { container, win, deltas, detach }
}

describe('attachMiddleButtonPan', () => {
  it('中键按下后按屏幕位移平移，松开中键即停止', () => {
    const { container, win, deltas, detach } = setup()

    const down = mouseEvent(1, 100, 200)
    container.emit('mousedown', down)
    expect(down.defaultPrevented).toBe(true)
    expect(down.propagationStopped).toBe(true)
    expect(container.classList.contains(MIDDLE_PAN_CLASS)).toBe(true)

    win.emit('mousemove', mouseEvent(0, 130, 240))
    win.emit('mousemove', mouseEvent(0, 120, 250))
    expect(deltas).toEqual([
      [30, 40],
      [-10, 10],
    ])

    // 松开其它按键不结束中键平移
    win.emit('mouseup', mouseEvent(0, 120, 250))
    expect(container.classList.contains(MIDDLE_PAN_CLASS)).toBe(true)

    win.emit('mouseup', mouseEvent(1, 120, 250))
    expect(container.classList.contains(MIDDLE_PAN_CLASS)).toBe(false)

    win.emit('mousemove', mouseEvent(0, 500, 500))
    expect(deltas).toHaveLength(2)
    expect(win.listenerCount('mousemove')).toBe(0)
    expect(win.listenerCount('mouseup')).toBe(0)
    detach()
  })

  it('不拦截左键与右键，也不触发平移', () => {
    const { container, win, deltas, detach } = setup()

    for (const button of [0, 2]) {
      const down = mouseEvent(button, 10, 10)
      container.emit('mousedown', down)
      expect(down.defaultPrevented).toBe(false)
      expect(down.propagationStopped).toBe(false)
      expect(container.classList.contains(MIDDLE_PAN_CLASS)).toBe(false)
    }
    win.emit('mousemove', mouseEvent(0, 80, 90))
    expect(deltas).toEqual([])
    expect(win.listenerCount('mousemove')).toBe(0)
    detach()
  })

  it('窗口失焦时结束平移并移除光标 class', () => {
    const { container, win, deltas, detach } = setup()
    container.emit('mousedown', mouseEvent(1, 50, 50))
    win.emit('mousemove', mouseEvent(0, 70, 80))
    expect(deltas).toEqual([[20, 30]])

    win.emit('blur')
    expect(container.classList.contains(MIDDLE_PAN_CLASS)).toBe(false)
    win.emit('mousemove', mouseEvent(0, 200, 200))
    expect(deltas).toEqual([[20, 30]])
    expect(win.listenerCount('blur')).toBe(0)
    detach()
  })

  it('位移为零时不调用平移；重复按下不会叠加监听', () => {
    const { container, win, deltas, detach } = setup()
    container.emit('mousedown', mouseEvent(1, 10, 10))
    container.emit('mousedown', mouseEvent(1, 40, 40))
    expect(win.listenerCount('mousemove')).toBe(1)

    win.emit('mousemove', mouseEvent(0, 40, 40))
    expect(deltas).toEqual([[30, 30]])
    // 原地不动不调用 translateBy
    win.emit('mousemove', mouseEvent(0, 40, 40))
    expect(deltas).toEqual([[30, 30]])
    win.emit('mousemove', mouseEvent(0, 50, 45))
    expect(deltas).toEqual([
      [30, 30],
      [10, 5],
    ])
    detach()
  })

  it('detach 会移除监听并结束进行中的平移', () => {
    const { container, win, deltas, detach } = setup()
    container.emit('mousedown', mouseEvent(1, 10, 10))
    detach()
    expect(container.classList.contains(MIDDLE_PAN_CLASS)).toBe(false)
    expect(win.listenerCount('mousemove')).toBe(0)
    expect(win.listenerCount('mouseup')).toBe(0)

    win.emit('mousemove', mouseEvent(0, 90, 90))
    expect(deltas).toEqual([])
    const down = mouseEvent(1, 20, 20)
    container.emit('mousedown', down)
    expect(down.propagationStopped).toBe(false)
  })

  it('只拦截中键 auxclick，避免浏览器自动滚动/粘贴', () => {
    const { container, detach } = setup()
    const middle = mouseEvent(1)
    const left = mouseEvent(0)
    container.emit('auxclick', middle)
    container.emit('auxclick', left)
    expect(middle.defaultPrevented).toBe(true)
    expect(left.defaultPrevented).toBe(false)
    detach()
  })
})
