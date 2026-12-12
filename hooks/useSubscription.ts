'use client';

import { useState, useEffect, useCallback, useId, useMemo } from 'react';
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
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  // The user the stored subscription was loaded for, so another account's row never shows
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const userId = user?.id;
  const accessToken = session?.access_token;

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
    if (!userId) {
      setSubscription(null);
      setLoading(false);
      return;
    }

    try {
      setSubscription(await loadSubscription(userId));
    } catch (err) {
      console.error('Subscription fetch error:', err);
      setError('Failed to load subscription');
      setSubscription(null);
    } finally {
      setLoadedFor(userId);
      setLoading(false);
    }
  }, [userId, loadSubscription]);

  // Load on mount and when the user changes. State is only set once the request settles.
  useEffect(() => {
    if (!userId) return;

    let ignore = false;
    loadSubscription(userId)
      .then((result) => {
        if (!ignore) setSubscription(result);
      })
      .catch((err) => {
        if (ignore) return;
        console.error('Subscription fetch error:', err);
        setError('Failed to load subscription');
        setSubscription(null);
      })
      .finally(() => {
        if (ignore) return;
        setLoadedFor(userId);
        setLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, [userId, loadSubscription]);

  // Only show a subscription once it has loaded for the signed-in user
  const isCurrent = Boolean(userId) && loadedFor === userId;
  const currentSubscription = isCurrent ? subscription : null;

  const checkValidSubscription = useCallback((data: Subscription[]): boolean => {
    return data.some(sub => 
      ['active', 'trialing'].includes(sub.status) &&
      new Date(sub.current_period_end) > new Date()
    );
  }, []);

  const MAX_SYNC_RETRIES = 3;
  const [syncRetries, setSyncRetries] = useState(0);

  const debouncedSyncWithStripe = useMemo(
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
          const isValid = checkValidSubscription([payload.new as Subscription]);
          setSubscription(isValid ? payload.new as Subscription : null);
          if (!isValid) {
            console.log('Subscription expired or invalidated');
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, supabase, checkValidSubscription, instanceId]);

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
    isLoading: userId ? (loading || !isCurrent) : false,
    error,
    syncWithStripe: useCallback((subscriptionId: string) => {
      debouncedSyncWithStripe(subscriptionId);
    }, [debouncedSyncWithStripe]),
    fetchSubscription // Expose fetch function for manual refresh
  };
} 