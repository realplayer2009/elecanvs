/**
 * English phrases for the wire inspector (label, gauge, colour swatches, flow arrows).
 * Split out of i18n.tsx so the main translation table stays within its line budget.
 */
export const WIRE_STYLE_EN_PHRASES: Record<string, string> = {
  '线号 / 回路标号': 'Wire number / circuit label',
  '在画布上显示线号 / 回路标号': 'Show wire number / circuit label on canvas',
  '线径 / 截面积': 'Wire gauge / cross-section',
  '如 1.5mm² / 20AWG': 'e.g. 1.5mm² / 20AWG',
  '线色（IEC）': 'Wire colour (IEC)',
  '如 RD / BU / VT / GNYE': 'e.g. RD / BU / VT / GNYE',
  '前进方向（箭头）': 'Flow direction (arrows)',
  起点端箭头: 'Arrow at start end',
  终点端箭头: 'Arrow at end end',
  '默认无箭头；起点端 → 终点端为前进方向，勾选后在该端显示箭头。':
    'No arrows by default. Start → end is the forward direction; tick a side to show an arrowhead there.',
  导线颜色: 'Wire colour',
  '颜色：{name}': 'Colour: {name}',
  黑: 'Black',
  红: 'Red',
  蓝: 'Blue',
  绿: 'Green',
  橙: 'Orange',
  紫: 'Purple',
  黄: 'Yellow',
  灰: 'Grey',
  '自定义：如 RD / BU / VT / GNYE / #2563eb': 'Custom: e.g. RD / BU / VT / GNYE / #2563eb',
  '屏蔽线（画布虚线显示）': 'Shielded wire (dashed on canvas)',
  '走线模式：': 'Routing mode: ',
  '手动锁定（{n} 个折点）': 'Manually locked ({n} vertices)',
  '自动正交（{mode}）': 'Auto orthogonal ({mode})',
  '标签位置：': 'Label position: ',
  '可悬停/选中后平行拖线段；选中后双击导线新增折点、拖动折点、双击折点删除；直接拖动线号标签调整位置。':
    'Hover or select a wire and drag a segment parallel; double-click a selected wire to add a vertex, drag a vertex to move it, double-click a vertex to delete it; drag the wire label directly to reposition it.',
  '已将导线 {wire} 重置为自动走线': 'Reset wire {wire} to automatic routing',
  重置自动走线: 'Reset auto routing',
  '已重置导线 {wire} 标签位置': 'Reset label position of wire {wire}',
  重置标签位置: 'Reset label position',
  删除导线: 'Delete wire',
}
