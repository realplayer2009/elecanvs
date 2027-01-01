import type { Device } from '@elecanvs/ir'

/**
 * 元件锁定状态持久化在 `Device.meta.locked`。
 *
 * 锁定只影响编辑操作（移动、缩放、旋转、改参数、删除等），不在画布上绘制锁图标，
 * 也不参与导线避让 —— 这样锁定元件后走线不会被任何额外图元挡住。
 */
export function isDeviceLocked(device?: Device): boolean {
  return device?.meta?.locked === true
}

/**
 * Position-only pin used by automatic layout. Unlike `locked`, this does not
 * prevent moving, resizing or editing the device manually.
 */
export function isDeviceLayoutPinned(device?: Device): boolean {
  return device?.meta?.layoutPinned === true
}

/** Locked devices are always fixed during automatic layout as well. */
export function isDevicePositionPinned(device?: Device): boolean {
  return isDeviceLocked(device) || isDeviceLayoutPinned(device)
}

export function restoreLockedDevicePosition(
  node: { position: (x: number, y: number, options?: { silent?: boolean }) => unknown },
  device: Pick<Device, 'x' | 'y'>,
): void {
  // Must not be silent: the view has to snap back immediately after a
  // selection-plugin drag (which translates nodes without node:moving).
  node.position(device.x, device.y)
}
