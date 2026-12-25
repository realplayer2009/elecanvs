/**
 * Additional electrical / BOM parameters edited in the properties panel.
 *
 * They are stored under `Device.meta` so existing `.elecanvs` documents and
 * the IR schema stay backward compatible (meta accepts string values).
 */
export interface DeviceParamField {
  /** Key inside `Device.meta`. */
  key: string
  /** Chinese label, also used as the i18n key. */
  label: string
  /** Example / hint shown as the input placeholder. */
  placeholder: string
  /** Render across both columns of the parameter grid. */
  wide?: boolean
}

export const DEVICE_PARAM_FIELDS: readonly DeviceParamField[] = [
  { key: 'ratedVoltage', label: '额定电压', placeholder: '如 AC 400V' },
  { key: 'ratedCurrent', label: '额定电流', placeholder: '如 16A' },
  { key: 'ratedPower', label: '额定功率', placeholder: '如 2.2kW' },
  { key: 'coilVoltage', label: '线圈电压', placeholder: '如 DC 24V' },
  { key: 'contactRating', label: '触点容量', placeholder: '如 AC 250V / 5A' },
  { key: 'poles', label: '极数', placeholder: '如 3P / 4P' },
  { key: 'ipRating', label: '防护等级', placeholder: '如 IP54' },
  { key: 'operatingTemp', label: '工作温度', placeholder: '如 -20~60°C' },
  { key: 'mounting', label: '安装方式', placeholder: '如 DIN 导轨 / 面板' },
  { key: 'notes', label: '备注', placeholder: '选型、替代或安装说明', wide: true },
]
