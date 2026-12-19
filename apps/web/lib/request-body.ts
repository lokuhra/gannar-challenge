import { errorResponse } from './error-response';

/** Same ceiling as the API and the edge (conventions/05, T40 finding S2). */
export const MAX_BODY_BYTES = 64 * 1024;

export const bodyTooLarge = (): Response =>
  errorResponse(413, 'VALIDATION_FAILED', 'the request body is too large');

/**
 * The body as text, or null when it is above the limit. Counted while it is read, so a chunked body with no
 * `content-length` is cut off as well.
 */
export async function readLimitedText(request: Request): Promise<string | null> {
  if (request.body === null) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** The parsed JSON body; `value` is undefined when it is not JSON, `response` answers an oversized one. */
export async function readLimitedJson(
  request: Request,
): Promise<{ value: unknown; response?: never } | { response: Response }> {
  const text = await readLimitedText(request).catch(() => '');
  if (text === null) return { response: bodyTooLarge() };
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return { value: undefined };
  }
}
