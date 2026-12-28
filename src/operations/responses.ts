import { check, int, object } from './database'

type Payload = Record<string, unknown>

// Estimate the input for the member hold only. The provider budget keeps its byte bound.
// Inline image bytes are transport, not text. Count only actual Responses content parts.
export function responseInputEstimate(payload: Payload, bytes: number) {
  let images = 0
  if (Array.isArray(payload.input)) {
    for (const item of payload.input) {
      const content = item?.type === 'function_call_output' ? item.output : item?.content
      if (!Array.isArray(content)) continue
      for (const part of content) {
        if (part?.type !== 'input_image') continue
        images++
        if (typeof part.image_url === 'string' && part.image_url.startsWith('data:image/'))
          bytes -= Buffer.byteLength(part.image_url)
      }
    }
  }
  return Math.ceil(bytes / 3) + 128 + images * 4096
}

// Responses are stateless on the shared upstream. Each request supplies its complete context.
export function responsePayload(body: Payload, maxOutput: number) {
  const input = body.input
  check(
    (typeof input === 'string' && input.length > 0) ||
      (Array.isArray(input) && input.length > 0 && input.length <= 1000),
  )
  check(!body.previous_response_id && !body.conversation && !body.background)
  const limit = int(body.max_output_tokens ?? maxOutput, 1, maxOutput)
  const payload: Payload = { input, max_output_tokens: limit, stream: !!body.stream, store: false }
  for (const key of [
    'instructions',
    'tools',
    'tool_choice',
    'parallel_tool_calls',
    'reasoning',
    'text',
    'temperature',
    'top_p',
    'include',
    'truncation',
  ]) {
    if (body[key] !== undefined) payload[key] = body[key]
  }
  return { payload, limit }
}

export function responseText(result: Payload | undefined) {
  if (!Array.isArray(result?.output)) return ''
  return result.output
    .flatMap((item) => (item.type === 'message' && Array.isArray(item.content) ? item.content : []))
    .filter((part) => part.type === 'output_text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('')
}

export function completedUsage(response: Payload, model: string) {
  check(response.status === 'completed' || response.status === 'incomplete', 'upstream', 502)
  check(!response.error && response.usage, 'usage', 502)
  response.model = model
  return object(response.usage)
}

export function responseExample(
  id: string,
  model: string,
  text: string,
  input: number,
  output: number,
) {
  const message = {
    id: 'msg_' + id,
    type: 'message',
    role: 'assistant',
    status: 'in_progress',
    content: [],
  }
  const part = { type: 'output_text', text, annotations: [] }
  const item = { ...message, status: 'completed', content: [part] }
  const initial = {
    id: 'resp_' + id,
    object: 'response',
    created_at: Math.floor(Date.now() / 1000),
    model,
    status: 'in_progress',
    output: [],
    error: null,
    usage: null,
    store: false,
  }
  const result = {
    ...initial,
    status: 'completed',
    output: [item],
    usage: {
      input_tokens: input,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: output,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: input + output,
    },
  }
  const at = { item_id: item.id, output_index: 0, content_index: 0 }
  const events = [
    { type: 'response.created', response: initial },
    { type: 'response.in_progress', response: initial },
    { type: 'response.output_item.added', output_index: 0, item: message },
    { type: 'response.content_part.added', ...at, part: { ...part, text: '' } },
    { type: 'response.output_text.delta', ...at, delta: text },
    { type: 'response.output_text.done', ...at, text },
    { type: 'response.content_part.done', ...at, part },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: result },
  ].map((event, sequence_number) => ({
    event: event.type,
    data: JSON.stringify({ ...event, sequence_number }),
  }))
  return { result, events }
}
