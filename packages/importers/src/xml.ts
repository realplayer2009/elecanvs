export interface XmlNode {
  name: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

export function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const point = Number.parseInt(code.slice(2), 16)
      return Number.isFinite(point) && point >= 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : entity
    }
    if (code.startsWith('#')) {
      const point = Number.parseInt(code.slice(1), 10)
      return Number.isFinite(point) && point >= 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : entity
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? entity
  })
}

export function encodeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Strict, dependency-free XML subset parser. DTDs/entities are deliberately unsupported. */
export function parseXmlDocument(source: string, maxLength = 10 * 1024 * 1024): XmlNode {
  if (source.length > maxLength) throw new Error(`XML 超过大小上限（${maxLength} UTF-16 字符）`)
  const root: XmlNode = { name: '#document', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [root]
  let cursor = 0
  let nodeCount = 0

  while (cursor < source.length) {
    const current = stack[stack.length - 1]
    if (source[cursor] !== '<') {
      const next = source.indexOf('<', cursor)
      const end = next === -1 ? source.length : next
      current.text += decodeXmlEntities(source.slice(cursor, end))
      cursor = end
      continue
    }
    if (source.startsWith('<!--', cursor)) {
      const end = source.indexOf('-->', cursor + 4)
      if (end === -1) throw new Error('XML 注释未闭合')
      if (source.slice(cursor + 4, end).includes('--')) throw new Error('XML 注释内容非法')
      cursor = end + 3
      continue
    }
    if (source.startsWith('<![CDATA[', cursor)) {
      const end = source.indexOf(']]>', cursor + 9)
      if (end === -1) throw new Error('XML CDATA 未闭合')
      current.text += source.slice(cursor + 9, end)
      cursor = end + 3
      continue
    }
    if (source.startsWith('<?', cursor)) {
      const end = source.indexOf('?>', cursor + 2)
      if (end === -1) throw new Error('XML 处理指令未闭合')
      cursor = end + 2
      continue
    }
    if (source.startsWith('<!', cursor)) {
      throw new Error('XML 不支持 DTD 或实体声明')
    }
    if (source.startsWith('</', cursor)) {
      const end = source.indexOf('>', cursor + 2)
      if (end === -1) throw new Error('XML 结束标签未闭合')
      const name = source.slice(cursor + 2, end).trim()
      if (!/^[A-Za-z_][\w:.-]*$/.test(name)) throw new Error(`XML 结束标签非法：${name}`)
      if (stack.length <= 1 || stack[stack.length - 1].name !== name) {
        throw new Error(`XML 标签不匹配：</${name}>`)
      }
      stack.pop()
      cursor = end + 1
      continue
    }

    let quote = ''
    let tagEnd = cursor + 1
    for (; tagEnd < source.length; tagEnd += 1) {
      const char = source[tagEnd]
      if (quote) {
        if (char === quote) quote = ''
      } else if (char === '"' || char === "'") quote = char
      else if (char === '>') break
    }
    if (tagEnd >= source.length) throw new Error('XML 开始标签未闭合')
    let tag = source.slice(cursor + 1, tagEnd).trim()
    const selfClosing = /\/\s*$/.test(tag)
    if (selfClosing) tag = tag.replace(/\/\s*$/, '').trim()
    const nameMatch = tag.match(/^([A-Za-z_][\w:.-]*)/)
    if (!nameMatch) throw new Error(`XML 开始标签非法：${tag}`)
    const attrs = parseXmlAttributes(tag.slice(nameMatch[0].length))
    nodeCount += 1
    if (nodeCount > 100000) throw new Error('XML 节点数超过上限（100000）')
    if (stack.length >= 64) throw new Error('XML 嵌套深度超过上限（64）')
    const node: XmlNode = { name: nameMatch[1], attrs, children: [], text: '' }
    current.children.push(node)
    if (!selfClosing) stack.push(node)
    cursor = tagEnd + 1
  }
  if (stack.length !== 1) throw new Error(`XML 标签未闭合：<${stack[stack.length - 1].name}>`)
  const elements = root.children.filter((node) => node.name !== '#document')
  if (elements.length !== 1) throw new Error('XML 必须且只能有一个根元素')
  return elements[0]
}

function parseXmlAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const pattern = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let position = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(source)) !== null) {
    if (source.slice(position, match.index).trim() !== '') {
      throw new Error(`XML 属性格式非法：${source.slice(position, match.index)}`)
    }
    const name = match[1]
    if (Object.hasOwn(attrs, name)) throw new Error(`XML 属性重复：${name}`)
    attrs[name] = decodeXmlEntities(match[2] ?? match[3] ?? '')
    position = pattern.lastIndex
  }
  if (source.slice(position).trim() !== '') {
    throw new Error(`XML 属性格式非法：${source.slice(position)}`)
  }
  return attrs
}

export function xmlChildren(node: XmlNode | undefined, name: string): XmlNode[] {
  return node?.children.filter((child) => child.name === name) ?? []
}

export function xmlChild(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node?.children.find((child) => child.name === name)
}

export function xmlText(node: XmlNode | undefined): string {
  return node?.text ?? ''
}
