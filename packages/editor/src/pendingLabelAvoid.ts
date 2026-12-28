import type { ElecanvsDocument } from '@elecanvs/ir'
import type { Graph } from '@antv/x6'
import { localize } from './i18n.js'
import { applyLabelAvoidanceToDoc, resolveLabelAvoidance } from './labelAvoidance.js'
import { collectGraphRoutes } from './graphRoutes.js'

/** ELK 布局完成后，把标签从刚布好的导线上挪开并提交。 */
export function runPendingLabelAvoid(
  graph: Graph,
  doc: ElecanvsDocument,
  baseDoc: ElecanvsDocument,
  commitDoc: (doc: ElecanvsDocument) => void,
  setStatusMsg: (msg: string) => void,
): void {
  const outcome = resolveLabelAvoidance(doc, collectGraphRoutes(graph))
  if (outcome.moved <= 0) return
  commitDoc(applyLabelAvoidanceToDoc(baseDoc, outcome.devices))
  setStatusMsg(
    localize('ELK 自动正交布局完成。已自动调整 {n} 个标签位置避开导线。', { n: outcome.moved }),
  )
}
