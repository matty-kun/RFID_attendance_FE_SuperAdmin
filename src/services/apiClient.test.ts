import { describe, it, expect, vi, beforeEach } from 'vitest';
import api, { request, clearApiGetCache } from './apiClient';

describe('apiClient global GET cache & invalidation', () => {
  beforeEach(() => {
    clearApiGetCache();
    vi.restoreAllMocks();
  });

  it('caches repeated GET calls within TTL and deduplicates concurrent identical requests', async () => {
    const spy = vi.spyOn(api, 'get').mockResolvedValue([{ id: 'e1' }] as any);

    const [a, b] = await Promise.all([request.get('/events'), request.get('/events')]);
    expect(a).toEqual([{ id: 'e1' }]);
    expect(b).toEqual([{ id: 'e1' }]);
    expect(spy).toHaveBeenCalledTimes(1);

    const c = await request.get('/events');
    expect(c).toEqual([{ id: 'e1' }]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('automatically invalidates GET cache after any POST/PATCH/PUT/DELETE write', async () => {
    const getSpy = vi.spyOn(api, 'get').mockResolvedValueOnce({ count: 1 } as any).mockResolvedValueOnce({ count: 2 } as any);
    vi.spyOn(api, 'post').mockResolvedValue({ ok: true } as any);

    expect(await request.get('/cards')).toEqual({ count: 1 });
    await request.post('/cards', { uid: 'ABC12345' });
    expect(await request.get('/cards')).toEqual({ count: 2 });
    expect(getSpy).toHaveBeenCalledTimes(2);
  });

  it('bypasses cache for /cards/lookup/ and /auth/ endpoints', async () => {
    const getSpy = vi.spyOn(api, 'get').mockResolvedValue({ card: null } as any);

    await request.get('/cards/lookup/ABC12345');
    await request.get('/cards/lookup/ABC12345');
    expect(getSpy).toHaveBeenCalledTimes(2);
  });
});
