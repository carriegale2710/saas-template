// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const setSession = vi.fn(async () => ({ error: null }));
const updateUser = vi.fn(async () => ({ error: null }));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ supabase: { auth: { setSession, updateUser } } }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import UpdatePasswordPage from '@/app/update-password/page';

describe('UpdatePasswordPage', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it('shows no session error after Supabase clears a valid recovery hash', async () => {
    window.location.hash = '#access_token=tok&refresh_token=ref&type=recovery';
    render(<UpdatePasswordPage />);
    await waitFor(() => expect(setSession).toHaveBeenCalled());

    // Supabase removes the fragment once it has the session
    window.location.hash = '';
    act(() => {
      fireEvent.change(screen.getByPlaceholderText('New Password'), { target: { value: 'secret1' } });
    });

    expect(screen.queryByText('Auth session missing!')).toBeNull();
  });

  it('shows the session error when there is no recovery hash', async () => {
    render(<UpdatePasswordPage />);
    expect(await screen.findByText('Auth session missing!')).toBeTruthy();
  });
});
