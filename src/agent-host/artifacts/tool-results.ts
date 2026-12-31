import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'

const MAX_LIST_TEXT_CHARS = 64 * 1024

export function boundedLines(
  header: string,
  items: readonly string[],
  moreLabel: (remaining: number) => string,
  maxItems = items.length,
): string {
  if (items.length === 0) return header
  const lines: string[] = []
  let used = header.length
  const cap = Math.min(items.length, maxItems)
  for (let i = 0; i < cap; i++) {
    const line = items[i]!
    if (lines.length > 0 && used + line.length + 1 > MAX_LIST_TEXT_CHARS) {
      lines.push(moreLabel(items.length - i))
      return `${header}\n${lines.join('\n')}`
    }
    lines.push(line)
    used += line.length + 1
  }
  if (cap < items.length) lines.push(moreLabel(items.length - cap))
  return `${header}\n${lines.join('\n')}`
}

export function result(text: string, value: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text }], structuredContent: value }
}
