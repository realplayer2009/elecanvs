export interface GraphCellJson {
  id: string
  [key: string]: unknown
}

export interface GraphCellUpdatePlan {
  changedCells: GraphCellJson[]
  changedIds: string[]
  removedIds: string[]
  reusedIds: string[]
}

function referencedCellIds(cell: GraphCellJson): string[] {
  const refs: string[] = []
  for (const endpoint of ['source', 'target']) {
    const value = cell[endpoint]
    if (value && typeof value === 'object') {
      const cellId = (value as { cell?: unknown }).cell
      if (typeof cellId === 'string') refs.push(cellId)
    }
  }
  if (typeof cell.parent === 'string') refs.push(cell.parent)
  return refs
}

/**
 * Plan an X6 cell update without rebuilding the whole graph. Cells whose
 * rendered JSON is unchanged stay untouched; cells referencing a changed or
 * removed endpoint are also refreshed so X6 never keeps a stale edge.
 *
 * When `desiredSignatures` is provided it is used instead of re-serializing
 * every desired cell with `JSON.stringify` (the caller already serialized the
 * cells once), avoiding a second full serialization on every render.
 */
export function planGraphCellUpdate(
  desiredCells: readonly GraphCellJson[],
  currentIds: Iterable<string>,
  previousSignatures?: ReadonlyMap<string, string>,
  desiredSignatures?: ReadonlyMap<string, string>,
): GraphCellUpdatePlan {
  const currentIdSet = new Set(currentIds)
  const desiredIds = new Set(desiredCells.map((cell) => cell.id))
  const changedIds = new Set<string>()

  for (const cell of desiredCells) {
    const signature = desiredSignatures ? desiredSignatures.get(cell.id) : JSON.stringify(cell)
    if (!currentIdSet.has(cell.id) || previousSignatures?.get(cell.id) !== signature) {
      changedIds.add(cell.id)
    }
  }

  const removedIds = [...currentIdSet].filter((id) => !desiredIds.has(id))
  const removedIdSet = new Set(removedIds)
  let propagated = true
  while (propagated) {
    propagated = false
    for (const cell of desiredCells) {
      if (changedIds.has(cell.id)) continue
      if (referencedCellIds(cell).some((id) => changedIds.has(id) || removedIdSet.has(id))) {
        changedIds.add(cell.id)
        propagated = true
      }
    }
  }

  const changedCells = desiredCells.filter((cell) => changedIds.has(cell.id))
  return {
    changedCells,
    changedIds: changedCells.map((cell) => cell.id),
    removedIds,
    reusedIds: desiredCells.filter((cell) => !changedIds.has(cell.id)).map((cell) => cell.id),
  }
}
