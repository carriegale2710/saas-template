// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

type Row = { id: string; user_id: string; status: string; current_period_end: string };
type Payload = { new: Row };

let authUser: { id: string } | null = null;
const realtime: Record<string, (payload: Payload) => void> = {};
const pending: Record<string, (row: Row | null, error?: Error) => void> = {};

// Each query waits until the test settles it for that user
const from = vi.fn(() => {
  let userId = '';
  const builder = {
    select: () => builder,
    eq: (_col: string, value: string) => {
      userId = value;
      return builder;
    },
    in: () => builder,
    order: () => builder,
    maybeSingle: () =>
      new Promise((resolve) => {
        pending[userId] = (row, error) => resolve({ data: row, error: error ?? null });
      }),
  };
  return builder;
});

const supabase = {
  from,
  channel: () => {
    let filter = '';
    const channel = {
      on: (_event: string, opts: { filter: string }, cb: (payload: Payload) => void) => {
        filter = opts.filter;
        realtime[filter] = cb;
        return channel;
      },
      subscribe: () => channel,
    };
    return channel;
  },
  removeChannel: vi.fn(),
};
const session = { access_token: 'tok' };

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: authUser, session, supabase }),
}));

import { useSubscription } from '@/hooks/useSubscription';

const future = () => new Date(Date.now() + 86_400_000).toISOString();
const row = (userId: string): Row => ({
  id: `sub-${userId}`,
  user_id: userId,
  status: 'active',
  current_period_end: future(),
});

// Starts a manual refresh for the signed-in user and hands back its resolver, still unsettled
async function startRefresh(
  result: { current: ReturnType<typeof useSubscription> },
  userId: string,
) {
  act(() => {
    void result.current.fetchSubscription();
  });
  await waitFor(() => expect(pending[userId]).toBeTypeOf('function'));
  const resolve = pending[userId];
  delete pending[userId];
  return resolve;
}

async function settle(userId: string, value: Row | null) {
  await waitFor(() => expect(pending[userId]).toBeTypeOf('function'));
  await act(async () => {
    pending[userId](value);
    delete pending[userId];
  });
}

describe('useSubscription', () => {
  beforeEach(() => {
    authUser = null;
    from.mockClear();
    for (const key of Object.keys(realtime)) delete realtime[key];
    for (const key of Object.keys(pending)) delete pending[key];
  });

  it('returns nothing and is not loading without a user', () => {
    const { result } = renderHook(() => useSubscription());
    expect(result.current.subscription).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(from).not.toHaveBeenCalled();
  });

  it("loads the signed-in user's subscription", async () => {
    authUser = { id: 'a' };
    const { result } = renderHook(() => useSubscription());
    expect(result.current.isLoading).toBe(true);
    await settle('a', row('a'));
    expect(result.current.subscription?.id).toBe('sub-a');
    expect(result.current.isLoading).toBe(false);
  });

  it("never shows the previous account's subscription after a switch", async () => {
    authUser = { id: 'a' };
    const { result, rerender } = renderHook(() => useSubscription());
    await settle('a', row('a'));

    authUser = { id: 'b' };
    rerender();
    expect(result.current.subscription).toBeNull();
    expect(result.current.isLoading).toBe(true);

    await settle('b', row('b'));
    expect(result.current.subscription?.id).toBe('sub-b');
  });

  it("ignores another account's realtime update when switching back (A to B to A)", async () => {
    authUser = { id: 'a' };
    const { result, rerender } = renderHook(() => useSubscription());
    await settle('a', row('a'));

    authUser = { id: 'b' };
    rerender();
    await waitFor(() => expect(realtime['user_id=eq.b']).toBeTypeOf('function'));
    await act(async () => {
      realtime['user_id=eq.b']({ new: row('b') });
    });
    expect(result.current.subscription?.id).toBe('sub-b');

    authUser = { id: 'a' };
    rerender();
    expect(result.current.subscription).toBeNull();
    expect(result.current.isLoading).toBe(true);

    await settle('a', row('a'));
    expect(result.current.subscription?.id).toBe('sub-a');
    expect(result.current.isLoading).toBe(false);
  });

  it('ignores an older refresh that finishes after switching A to B and back', async () => {
    authUser = { id: 'a' };
    const { result, rerender } = renderHook(() => useSubscription());
    await settle('a', row('a'));

    const staleRefresh = await startRefresh(result, 'a');

    authUser = { id: 'b' };
    rerender();
    await settle('b', row('b'));

    authUser = { id: 'a' };
    rerender();
    await settle('a', { ...row('a'), id: 'sub-a-new' });
    expect(result.current.subscription?.id).toBe('sub-a-new');

    await act(async () => {
      staleRefresh(null);
    });
    expect(result.current.subscription?.id).toBe('sub-a-new');
    expect(result.current.isLoading).toBe(false);
  });

  it('ignores an error from an older refresh after a switch', async () => {
    authUser = { id: 'a' };
    const { result, rerender } = renderHook(() => useSubscription());
    await settle('a', row('a'));

    const staleRefresh = await startRefresh(result, 'a');

    authUser = { id: 'b' };
    rerender();
    await settle('b', row('b'));

    await act(async () => {
      staleRefresh(null, new Error('network'));
    });
    expect(result.current.error).toBeNull();
    expect(result.current.subscription?.id).toBe('sub-b');
  });

  it('keeps a realtime update over a refresh that started before it', async () => {
    authUser = { id: 'a' };
    const { result } = renderHook(() => useSubscription());
    await settle('a', row('a'));

    const staleRefresh = await startRefresh(result, 'a');

    await waitFor(() => expect(realtime['user_id=eq.a']).toBeTypeOf('function'));
    await act(async () => {
      realtime['user_id=eq.a']({ new: { ...row('a'), id: 'sub-a-live' } });
    });
    expect(result.current.subscription?.id).toBe('sub-a-live');

    await act(async () => {
      staleRefresh(row('a'));
    });
    expect(result.current.subscription?.id).toBe('sub-a-live');
  });

  it("doesn't leave the new account loading when the old account's refresh runs late", async () => {
    authUser = { id: 'a' };
    const { result, rerender } = renderHook(() => useSubscription());
    await settle('a', row('a'));
    const refreshForA = result.current.fetchSubscription;

    authUser = { id: 'b' };
    rerender();
    await waitFor(() => expect(pending.b).toBeTypeOf('function'));

    act(() => {
      void refreshForA();
    });
    await settle('b', row('b'));
    expect(result.current.subscription?.id).toBe('sub-b');
    expect(result.current.isLoading).toBe(false);
  });

  it('re-reads the current subscription when an old row is cancelled', async () => {
    authUser = { id: 'a' };
    const { result } = renderHook(() => useSubscription());
    await settle('a', row('a'));

    await waitFor(() => expect(realtime['user_id=eq.a']).toBeTypeOf('function'));
    await act(async () => {
      realtime['user_id=eq.a']({ new: { ...row('a'), id: 'sub-a-old', status: 'canceled' } });
    });
    await settle('a', { ...row('a'), id: 'sub-a-new' });
    expect(result.current.subscription?.id).toBe('sub-a-new');
  });

  it('clears the error once a later update recovers the subscription', async () => {
    authUser = { id: 'a' };
    const { result } = renderHook(() => useSubscription());
    await settle('a', row('a'));

    await waitFor(() => expect(realtime['user_id=eq.a']).toBeTypeOf('function'));
    await act(async () => {
      realtime['user_id=eq.a']({ new: { ...row('a'), id: 'sub-a-old', status: 'canceled' } });
    });
    await waitFor(() => expect(pending['a']).toBeTypeOf('function'));
    await act(async () => {
      pending['a'](null, new Error('network'));
      delete pending['a'];
    });
    expect(result.current.error).toBe('Failed to load subscription');

    await act(async () => {
      realtime['user_id=eq.a']({ new: { ...row('a'), id: 'sub-a-live' } });
    });
    expect(result.current.subscription?.id).toBe('sub-a-live');
    expect(result.current.error).toBeNull();
  });
});
