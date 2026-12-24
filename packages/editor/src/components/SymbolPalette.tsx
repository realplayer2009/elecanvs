import { useMemo, useState } from 'react'
import { SYMBOL_LIBRARY, buildDeviceSvgDataUrl } from '@elecanvs/symbols'

interface SymbolPaletteProps {
  onAddSymbol: (symbolId: string) => void
}

export function SymbolPalette({ onAddSymbol }: SymbolPaletteProps) {
  const [symbolFilter, setSymbolFilter] = useState('')

  const groupedSymbols = useMemo(() => {
    const q = symbolFilter.trim().toLowerCase()
    const map = new Map<string, typeof SYMBOL_LIBRARY>()
    for (const s of SYMBOL_LIBRARY) {
      if (q && !`${s.name} ${s.category} ${s.id} ${s.defaultTagPrefix}`.toLowerCase().includes(q))
        continue
      const list = map.get(s.category) ?? []
      list.push(s)
      map.set(s.category, list)
    }
    return Array.from(map.entries())
  }, [symbolFilter])

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span>符号库（IEC / GB/T）</span>
        <span className="badge ok">{SYMBOL_LIBRARY.length}</span>
      </div>
      <input
        className="sidebar-search"
        placeholder="搜索断路器、线圈、CT、伺服..."
        value={symbolFilter}
        onChange={(e) => setSymbolFilter(e.target.value)}
      />
      <div className="palette-scroll">
        {groupedSymbols.length === 0 ? (
          <div className="palette-empty">
            <span>未找到与「{symbolFilter}」匹配的符号</span>
            <button type="button" className="btn" onClick={() => setSymbolFilter('')}>
              清空搜索
            </button>
          </div>
        ) : (
          groupedSymbols.map(([cat, list]) => (
            <div key={cat}>
              <div className="palette-cat">{cat}</div>
              <div className="palette-grid">
                {list.map((sym) => (
                  <button
                    key={sym.id}
                    className="symbol-card"
                    draggable
                    onDragStart={(e) =>
                      e.dataTransfer.setData('application/elecanvs-symbol', sym.id)
                    }
                    onClick={() => onAddSymbol(sym.id)}
                    title={`点击或拖拽到画布 (${sym.standard})`}
                  >
                    <img src={buildDeviceSvgDataUrl(sym, sym.defaultTagPrefix)} alt={sym.name} />
                    <span>{sym.name}</span>
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  )
}
