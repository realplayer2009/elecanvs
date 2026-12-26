function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Semantic constraints for optional M4 harness metadata; safe on partially-shaped input. */
export function validateHarnessSemantics(
  input: Record<string, unknown>,
  pushIssue: (path: string, message: string) => void,
): void {
  const wireIds = new Set<string>()
  if (Array.isArray(input.wires)) {
    for (const wire of input.wires) {
      if (isRecord(wire) && typeof wire.id === 'string') wireIds.add(wire.id)
    }
  }
  const portsByEntityId = new Map<string, Set<string>>()
  for (const entity of [
    ...(Array.isArray(input.devices) ? input.devices : []),
    ...(Array.isArray(input.powerBuses) ? input.powerBuses : []),
  ]) {
    if (!isRecord(entity) || typeof entity.id !== 'string' || !Array.isArray(entity.ports)) continue
    portsByEntityId.set(
      entity.id,
      new Set(
        entity.ports
          .map((port) => (isRecord(port) ? port.id : undefined))
          .filter((id): id is string => typeof id === 'string'),
      ),
    )
  }
  const harnessIds = new Set<string>()
  if (Array.isArray(input.harnesses)) {
    input.harnesses.forEach((harness, index) => {
      if (!isRecord(harness) || typeof harness.id !== 'string') return
      if (harnessIds.has(harness.id)) {
        pushIssue(`harnesses[${index}].id`, `线束 id 重复: ${harness.id}`)
      }
      harnessIds.add(harness.id)
    })
  }

  if (Array.isArray(input.harnesses)) {
    input.harnesses.forEach((harness, harnessIndex) => {
      if (!isRecord(harness)) return
      const base = `harnesses[${harnessIndex}]`
      const memberWireIds = new Set<string>()
      if (Array.isArray(harness.wireIds)) {
        harness.wireIds.forEach((wireId, wireIndex) => {
          if (typeof wireId !== 'string') return
          if (!wireIds.has(wireId)) {
            pushIssue(`${base}.wireIds[${wireIndex}]`, `线束引用了不存在的导线: ${wireId}`)
          }
          if (memberWireIds.has(wireId)) {
            pushIssue(`${base}.wireIds[${wireIndex}]`, `线束导线 id 重复: ${wireId}`)
          }
          memberWireIds.add(wireId)
        })
      }

      const claimNestedIds = (value: unknown, field: string) => {
        if (!Array.isArray(value)) return new Set<string>()
        const ids = new Set<string>()
        value.forEach((item, index) => {
          if (!isRecord(item) || typeof item.id !== 'string') return
          if (ids.has(item.id)) {
            pushIssue(`${base}.${field}[${index}].id`, `${field} id 重复: ${item.id}`)
          }
          ids.add(item.id)
        })
        return ids
      }
      const coreIds = claimNestedIds(harness.cores, 'cores')
      claimNestedIds(harness.twistedPairs, 'twistedPairs')
      claimNestedIds(harness.branches, 'branches')
      claimNestedIds(harness.connectors, 'connectors')

      const claimCore = (coreId: unknown, path: string) => {
        if (typeof coreId === 'string' && !coreIds.has(coreId)) {
          pushIssue(path, `引用了不存在的芯线: ${coreId}`)
        }
      }
      const coreNumbers = new Set<string>()
      const coreWireIds = new Map<string, number>()
      if (Array.isArray(harness.cores)) {
        harness.cores.forEach((core, coreIndex) => {
          if (!isRecord(core)) return
          const corePath = `${base}.cores[${coreIndex}]`
          if (typeof core.number === 'string') {
            if (coreNumbers.has(core.number)) {
              pushIssue(`${corePath}.number`, `芯线号重复: ${core.number}`)
            }
            coreNumbers.add(core.number)
          }
          if (typeof core.wireId === 'string') {
            if (!wireIds.has(core.wireId)) {
              pushIssue(`${corePath}.wireId`, `芯线引用了不存在的导线: ${core.wireId}`)
            } else if (!memberWireIds.has(core.wireId)) {
              pushIssue(`${corePath}.wireId`, `芯线导线不在线束 wireIds 中: ${core.wireId}`)
            }
            const previous = coreWireIds.get(core.wireId)
            if (previous !== undefined) {
              pushIssue(`${corePath}.wireId`, `导线 ${core.wireId}已被芯线 cores[${previous}] 引用`)
            }
            coreWireIds.set(core.wireId, coreIndex)
          }
        })
      }

      if (isRecord(harness.shield)) {
        const groundWireId = harness.shield.groundWireId
        if (typeof groundWireId === 'string') {
          if (!wireIds.has(groundWireId)) {
            pushIssue(`${base}.shield.groundWireId`, `屏蔽引用了不存在的导线: ${groundWireId}`)
          } else if (!memberWireIds.has(groundWireId)) {
            pushIssue(`${base}.shield.groundWireId`, `屏蔽导线不在线束 wireIds 中: ${groundWireId}`)
          }
        }
      }

      const pairedCoreIds = new Set<string>()
      if (Array.isArray(harness.twistedPairs)) {
        harness.twistedPairs.forEach((pair, pairIndex) => {
          if (!isRecord(pair) || !Array.isArray(pair.coreIds)) return
          const pairPath = `${base}.twistedPairs[${pairIndex}]`
          pair.coreIds.forEach((coreId, index) =>
            claimCore(coreId, `${pairPath}.coreIds[${index}]`),
          )
          if (pair.coreIds.length === 2 && pair.coreIds[0] === pair.coreIds[1]) {
            pushIssue(pairPath, '双绞对必须由两个不同的芯线组成')
          }
          pair.coreIds.forEach((coreId) => {
            if (typeof coreId !== 'string') return
            if (pairedCoreIds.has(coreId)) {
              pushIssue(pairPath, `芯线不能同时属于多个双绞对: ${coreId}`)
            }
            pairedCoreIds.add(coreId)
          })
        })
      }

      if (Array.isArray(harness.branches)) {
        harness.branches.forEach((branch, branchIndex) => {
          if (!isRecord(branch) || !Array.isArray(branch.coreIds)) return
          const seen = new Set<string>()
          branch.coreIds.forEach((coreId, coreIndex) => {
            claimCore(coreId, `${base}.branches[${branchIndex}].coreIds[${coreIndex}]`)
            if (typeof coreId !== 'string') return
            if (seen.has(coreId)) {
              pushIssue(
                `${base}.branches[${branchIndex}].coreIds[${coreIndex}]`,
                '分支芯线 id 重复',
              )
            }
            seen.add(coreId)
          })
        })
      }

      if (Array.isArray(harness.connectors)) {
        harness.connectors.forEach((connector, connectorIndex) => {
          if (!isRecord(connector)) return
          const connectorPath = `${base}.connectors[${connectorIndex}]`
          const portIds =
            typeof connector.deviceId === 'string'
              ? portsByEntityId.get(connector.deviceId)
              : undefined
          if (typeof connector.deviceId === 'string' && !portIds) {
            pushIssue(
              `${connectorPath}.deviceId`,
              `接插件引用了不存在的设备或母线: ${connector.deviceId}`,
            )
          }
          if (!Array.isArray(connector.corePorts)) return
          const seenCores = new Set<string>()
          const seenPorts = new Set<string>()
          connector.corePorts.forEach((mapping, mappingIndex) => {
            if (!isRecord(mapping)) return
            const mappingPath = `${connectorPath}.corePorts[${mappingIndex}]`
            claimCore(mapping.coreId, `${mappingPath}.coreId`)
            if (typeof mapping.coreId === 'string') {
              if (seenCores.has(mapping.coreId)) {
                pushIssue(`${mappingPath}.coreId`, '同一接插件中芯线映射重复')
              }
              seenCores.add(mapping.coreId)
            }
            if (typeof mapping.portId === 'string') {
              if (portIds && !portIds.has(mapping.portId)) {
                pushIssue(`${mappingPath}.portId`, `接插件引用了不存在的端口: ${mapping.portId}`)
              }
              if (seenPorts.has(mapping.portId)) {
                pushIssue(`${mappingPath}.portId`, '同一接插件中端口映射重复')
              }
              seenPorts.add(mapping.portId)
            }
          })
        })
      }
    })
  }

  if (Array.isArray(input.wires)) {
    const coresByHarness = new Map<string, Set<string>>()
    if (Array.isArray(input.harnesses)) {
      for (const harness of input.harnesses) {
        if (!isRecord(harness)) continue
        const ids = new Set<string>()
        for (const core of Array.isArray(harness.cores) ? harness.cores : []) {
          if (isRecord(core) && typeof core.id === 'string') ids.add(core.id)
        }
        coresByHarness.set(String(harness.id), ids)
      }
    }
    input.wires.forEach((wire, index) => {
      if (
        isRecord(wire) &&
        typeof wire.coreId === 'string' &&
        (typeof wire.harnessId !== 'string' ||
          !coresByHarness.get(wire.harnessId)?.has(wire.coreId))
      ) {
        pushIssue(`wires[${index}].coreId`, `导线引用了不存在的线束芯线: ${wire.coreId}`)
      }
      if (isRecord(wire) && typeof wire.coreId === 'string') {
        const core = (Array.isArray(input.harnesses) ? input.harnesses : [])
          .filter(
            (harness): harness is Record<string, unknown> =>
              isRecord(harness) && harness.id === wire.harnessId,
          )
          .flatMap((harness) => (Array.isArray(harness.cores) ? harness.cores : []))
          .find((item) => isRecord(item) && item.id === wire.coreId)
        if (isRecord(core) && core.wireId !== undefined && core.wireId !== wire.id) {
          pushIssue(`wires[${index}].coreId`, '导线 coreId 与芯线 wireId 不一致')
        }
      }
    })
  }
}
