/**
 * CAD 风格中键平移：按住鼠标中键在画布任意位置（空白、元件、导线、标签）拖动，
 * 直接平移视图，不修改 IR、不移动图元，也不改变选择。
 *
 * X6 3.1 的 panning 只支持「空格 + 左键」/右键/滚轮，且 modifiers 是全局的，
 * 无法在保留「空格 + 左键」的同时允许「无修饰中键」。因此这里在容器捕获阶段
 * 拦截中键 mousedown，阻止 X6 把它当作节点拖拽/框选，也阻止浏览器的中键自动滚动。
 */

const MIDDLE_BUTTON = 1

/** 平移期间加在画布容器上的 class（样式见 styles/canvas.css）。 */
export const MIDDLE_PAN_CLASS = 'is-middle-panning'

export function attachMiddleButtonPan(
  container: HTMLElement,
  translateBy: (dx: number, dy: number) => void,
  view: Window = window,
): () => void {
  let panning = false
  let lastX = 0
  let lastY = 0

  const stop = () => {
    if (!panning) return
    panning = false
    container.classList.remove(MIDDLE_PAN_CLASS)
    view.removeEventListener('mousemove', onMove, true)
    view.removeEventListener('mouseup', onUp, true)
    view.removeEventListener('blur', onBlur)
  }

  const onMove = (event: MouseEvent) => {
    if (!panning) return
    const dx = event.clientX - lastX
    const dy = event.clientY - lastY
    lastX = event.clientX
    lastY = event.clientY
    if (dx !== 0 || dy !== 0) translateBy(dx, dy)
    event.preventDefault()
  }

  const onUp = (event: MouseEvent) => {
    if (event.button !== MIDDLE_BUTTON) return
    stop()
  }

  const onBlur = () => stop()

  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== MIDDLE_BUTTON || panning) return
    // 同元素上的捕获监听必须用 stopImmediatePropagation，才能挡住 X6 的委托 mousedown。
    event.preventDefault()
    event.stopImmediatePropagation()
    panning = true
    lastX = event.clientX
    lastY = event.clientY
    container.classList.add(MIDDLE_PAN_CLASS)
    view.addEventListener('mousemove', onMove, true)
    view.addEventListener('mouseup', onUp, true)
    view.addEventListener('blur', onBlur)
  }

  // 中键松开后浏览器还会派发 auxclick（可能触发自动滚动/粘贴），一并拦掉。
  const onAuxClick = (event: MouseEvent) => {
    if (event.button === MIDDLE_BUTTON) event.preventDefault()
  }

  container.addEventListener('mousedown', onMouseDown, true)
  container.addEventListener('auxclick', onAuxClick, true)

  return () => {
    stop()
    container.removeEventListener('mousedown', onMouseDown, true)
    container.removeEventListener('auxclick', onAuxClick, true)
  }
}
