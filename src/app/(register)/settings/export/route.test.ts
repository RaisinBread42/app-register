import {beforeEach, describe, expect, it, vi} from 'vitest';
import {ZIP_CONTENT_TYPE} from '@/lib/constants';

const exportWorkspace = vi.fn();

vi.mock('@/lib/ui/api-client', () => ({
  apiClient: () => ({exportWorkspace}),
}));

/** [55] The UI download route passes the API body's stream through without buffering the ZIP. */

describe('[55] settings export download route', () => {
  beforeEach(() => {
    exportWorkspace.mockReset();
  });

  it('AC1: passes the upstream body stream through instead of buffering it', async () => {
    const chunks = [new Uint8Array([1, 2]), new Uint8Array([3])];
    let index = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (index >= chunks.length) {
          controller.close();
          return;
        }
        controller.enqueue(chunks[index++]);
      },
    });
    exportWorkspace.mockResolvedValue(new Response(body, {status: 200, headers: {'content-type': ZIP_CONTENT_TYPE}}));

    const {GET} = await import('./route');
    const response = await GET();
    expect(exportWorkspace).toHaveBeenCalledOnce();
    expect(response.body).toBeInstanceOf(ReadableStream);
    expect(response.headers.get('content-type')).toBe(ZIP_CONTENT_TYPE);
    const reader = response.body!.getReader();
    const parts: number[] = [];
    for (;;) {
      const {done, value} = await reader.read();
      if (done) {
        break;
      }
      parts.push(...value);
    }
    expect(parts).toEqual([1, 2, 3]);
  });
});
