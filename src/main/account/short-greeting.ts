// Only self-contained greetings qualify. A short instruction such as "continue" can
// require the full transcript, tools and workspace just as much as a longer task.
const greeting =
  /^(?:hi|hello|hey|good (?:morning|afternoon|evening)|你好(?:啊|呀|哇|吗)?|您好|嗨|哈[喽啰罗]|在吗|早[上]?好|下午好|晚上好|早安|晚安|谢谢(?:你)?|多谢|再见|thanks|thank you|bye)[!！?？。,.，～~\s]*$/iu

// The Messages bridge may group CLI reminders with the prompt or append them
// in a separate user message. Consider only uninterrupted text since the last reply.
export function shortGreeting(body: Record<string, unknown>) {
  const { input, max_output_tokens: limit } = body
  if (
    !Array.isArray(input) ||
    body.instructions ||
    (body.tool_choice !== undefined && body.tool_choice !== 'auto') ||
    body.text !== undefined ||
    body.previous_response_id !== undefined ||
    body.conversation !== undefined ||
    body.background ||
    typeof limit !== 'number' ||
    !Number.isSafeInteger(limit) ||
    limit < 1
  )
    return body
  let found: string | undefined
  for (let i = input.length - 1; i >= 0; --i) {
    const item = input[i]
    if (item?.type !== 'message') return body
    if (item.role === 'assistant' || item.role === 'developer' || item.role === 'system') break
    if (item.role !== 'user' || !Array.isArray(item.content)) return body
    for (const part of item.content) {
      if (part?.type !== 'input_text' || typeof part.text !== 'string') return body
      const text = part.text.trim()
      if (text.startsWith('<system-reminder>') && text.endsWith('</system-reminder>')) continue
      // A retry after a restart can replay the failed prompt beside its original.
      if (text === found) continue
      if (found || text.length > 40 || !greeting.test(text)) return body
      found = text
    }
  }
  if (!found) return body
  return {
    model: body.model,
    version: body.version,
    stream: body.stream,
    store: false,
    input: found,
    instructions: 'Reply briefly to this greeting in the same language.',
    reasoning: { effort: 'low' },
    max_output_tokens: Math.min(128, limit),
  }
}
