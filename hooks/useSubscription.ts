'use client';

import { useState, useEffect, useCallback, useId, useMemo, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import debounce from 'lodash/debounce';

export interface Subscription {
  id: string;
  user_id: string;
  status: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  cancel_at_period_end: boolean;
  current_period_end: string;
  created_at: string;
  updated_at: string;
}

export function useSubscription() {
  const { user, session, supabase } = useAuth();
  const instanceId = useId(); // unique channel name per hook instance
  // Each stored subscription keeps the user it belongs to, so another account's row never shows
  const [owned, setOwned] = useState<{ userId: string; data: Subscription | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userId = user?.id;
  const accessToken = session?.access_token;

  // The signed-in user right now, so a refresh that finishes after a switch is ignored
  const currentUserId = useRef(userId);
  useEffect(() => {
    currentUserId.current = userId;
  }, [userId]);

  // Bumped by every load, refresh, user change and realtime update. Only the latest request
  // may set state, so an older refresh can't overwrite newer data after an A -> B -> A switch.
  const latestRequest = useRef(0);

  // Reads the user's valid subscription from Supabase. Sets no state.
  const loadSubscription = useCallback(async (userId: string): Promise<Subscription | null> => {
    const { data, error } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('user_id', userId)
      .in('status', ['active', 'trialing'])
      .order('created_at', { ascending: false })
      .maybeSingle();

    if (error) throw error;

    const isValid = data &&
      ['active', 'trialing'].includes(data.status) &&
      new Date(data.current_period_end) > new Date();

    return isValid ? data : null;
  }, [supabase]);

  const fetchSubscription = useCallback(async () => {
    // A late call for an account that's no longer signed in must not cancel the current load
    if (!userId || currentUserId.current !== userId) return;

    const requestId = ++latestRequest.current;
    let data: Subscription | null = null;
    let failed = false;
    try {
      data = await loadSubscription(userId);
    } catch (err) {
      console.error('Subscription fetch error:', err);
      failed = true;
    }
    if (requestId !== latestRequest.current || currentUserId.current !== userId) return;
    setError(failed ? 'Failed to load subscription' : null);
    setOwned({ userId, data });
  }, [userId, loadSubscription]);

  // Load on mount and when the user changes. State is only set once the request settles.
  useEffect(() => {
    if (!userId) return;

    let ignore = false;
    const requestId = ++latestRequest.current;
    const isLatest = () => !ignore && requestId === latestRequest.current;
    loadSubscription(userId)
      .then((data) => {
        if (!isLatest()) return;
        setError(null);
        setOwned({ userId, data });
      })
      .catch((err) => {
        if (!isLatest()) return;
        console.error('Subscription fetch error:', err);
        setError('Failed to load subscription');
        setOwned({ userId, data: null });
      });

    return () => {
      ignore = true;
    };
  }, [userId, loadSubscription]);

  // Only show a subscription once it has loaded for the signed-in user
  const isCurrent = Boolean(userId) && owned?.userId === userId;
  const currentSubscription = isCurrent ? owned!.data : null;

  const checkValidSubscription = useCallback((data: Subscription[]): boolean => {
    return data.some(sub => 
      ['active', 'trialing'].includes(sub.status) &&
      new Date(sub.current_period_end) > new Date()
    );
  }, []);

  const MAX_SYNC_RETRIES = 3;
  const [syncRetries, setSyncRetries] = useState(0);

  const debouncedSyncWithStripe = useMemo(
    // fetchSubscription only touches latestRequest when the debounced call runs, never during render
    // eslint-disable-next-line react-hooks/refs
    () => debounce(async (subscriptionId: string) => {
      if (syncRetries >= MAX_SYNC_RETRIES) {
        console.log('Max sync retries reached');
        return;
      }

      try {
        const response = await fetch('/api/stripe/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}),
          },
          body: JSON.stringify({ subscriptionId }),
        });
        
        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.details || 'Failed to sync with Stripe');
        }
        
        await fetchSubscription();
        setSyncRetries(0); // Reset retries on success
      } catch (error) {
        console.error('Error syncing with Stripe:', error);
        setError(error instanceof Error ? error.message : 'Failed to sync with Stripe');
        setSyncRetries(prev => prev + 1);
      }
    }, 30000), // 30 second delay between calls
    [fetchSubscription, accessToken, syncRetries]
  );

  const syncWithStripe = useCallback((subscriptionId: string) => {
    debouncedSyncWithStripe(subscriptionId);
  }, [debouncedSyncWithStripe]);

  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel(`subscription_updates_${instanceId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'subscriptions',
          filter: `user_id=eq.${user.id}`
        },
        async (payload) => {
          const updated = payload.new as Subscription;
          const requestId = ++latestRequest.current; // a refresh still in flight is now older than this row
          if (checkValidSubscription([updated])) {
            setError(null);
            setOwned({ userId: user.id, data: updated });
            return;
          }

          // The row may be an older subscription, so re-read which one is current
          console.log('Subscription expired or invalidated');
          try {
            const data = await loadSubscription(user.id);
            if (requestId !== latestRequest.current) return;
            setError(null);
            setOwned({ userId: user.id, data });
          } catch (err) {
            if (requestId !== latestRequest.current) return;
            console.error('Subscription fetch error:', err);
            setError('Failed to load subscription');
            setOwned({ userId: user.id, data: null });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, supabase, checkValidSubscription, instanceId, loadSubscription]);

  useEffect(() => {
    let timeoutId: NodeJS.Timeout;
    
    const stripeSubscriptionId = currentSubscription?.stripe_subscription_id;
    if (stripeSubscriptionId) {
      // Add a delay before first sync
      timeoutId = setTimeout(() => {
        syncWithStripe(stripeSubscriptionId);
      }, 1000);
    }

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [syncWithStripe, currentSubscription?.stripe_subscription_id]);

  // With no signed-in user there is no subscription to load
  return {
    subscription: currentSubscription,
    isLoading: Boolean(userId) && !isCurrent,
    error,
    syncWithStripe: useCallback((subscriptionId: string) => {
      debouncedSyncWithStripe(subscriptionId);
    }, [debouncedSyncWithStripe]),
    fetchSubscription // Expose fetch function for manual refresh
  };
} 