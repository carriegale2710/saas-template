// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

type Row = { id: string; user_id: string; status: string; current_period_end: string };
type Payload = { new: Row };

let authUser: { id: string } | null = null;
const realtime: Record<string, (payload: Payload) => void> = {};
const pending: Record<string, (row: Row | null) => void> = {};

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
        pending[userId] = (row) => resolve({ data: row, error: null });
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
});
