// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';

let isLoading = true;
let resolveFetch: () => void = () => {};
// Call 1 is the page's refresh on mount. Call 2, the first auto-refresh, waits until the
// test releases it; every other call finishes at once.
const fetchSubscription = vi.fn(() =>
  fetchSubscription.mock.calls.length !== 2
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
        resolveFetch = resolve;
      })
);

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'a@example.com' }, session: { access_token: 't' } }),
}));
vi.mock('@/hooks/useSubscription', () => ({
  useSubscription: () => ({
    subscription: null,
    isLoading,
    syncWithStripe: vi.fn(),
    fetchSubscription,
  }),
}));
vi.mock('@/hooks/useTrialStatus', () => ({
  useTrialStatus: () => ({ isInTrial: false, trialEndTime: null }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/AccountManagement', () => ({ AccountManagement: () => null }));
vi.mock('@/components/StripeBuyButton', () => ({ StripeBuyButton: () => null }));

import ProfilePage from '@/app/profile/page';

const TIMEOUT_TEXT = /taking longer than expected/;

describe('ProfilePage loading auto-refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    isLoading = true;
    fetchSubscription.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops an old refresh once loading finishes, so no timeout error appears', async () => {
    const { rerender } = render(<ProfilePage />);

    // First auto-refresh starts after 3 seconds and is still in flight
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(fetchSubscription).toHaveBeenCalledTimes(2);

    // The subscription loads by another path, so the effect is cleaned up
    isLoading = false;
    rerender(<ProfilePage />);

    // The old refresh now returns; it must not schedule more attempts
    await act(async () => {
      resolveFetch();
      await vi.advanceTimersByTimeAsync(20000);
    });

    expect(screen.queryByText(TIMEOUT_TEXT)).toBeNull();
  });
});
