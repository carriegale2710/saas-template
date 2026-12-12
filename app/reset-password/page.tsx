'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useSearchParams } from 'next/navigation';
import LoadingSpinner from '@/components/LoadingSpinner';

function ResetPasswordContent() {
  const { supabase } = useAuth();
  const searchParams = useSearchParams();
  const email = searchParams.get('email');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  // The reset email is sent automatically when an email is present, so start in the loading state
  const [isLoading, setIsLoading] = useState(Boolean(email));

  // Sends the reset email and resolves to an error message, or null on success. Sets no state.
  const sendResetEmail = useCallback(async (address: string): Promise<string | null> => {
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(address, {
        redirectTo: `${window.location.origin}/update-password#`,
      });
      if (error) throw error;
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Failed to send reset email';
    }
  }, [supabase]);

  const showResult = useCallback((errorMessage: string | null) => {
    if (errorMessage) {
      setError(errorMessage);
    } else {
      setSuccess(true);
    }
    setIsLoading(false);
  }, []);

  // Automatically trigger reset password if email is present
  useEffect(() => {
    if (email) {
      sendResetEmail(email).then(showResult);
    }
  }, [email, sendResetEmail, showResult]);

  const handleResetPassword = () => {
    if (!email) return;

    setIsLoading(true);
    setError('');
    sendResetEmail(email).then(showResult);
  };

  if (!email) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="max-w-md w-full space-y-8">
          <div className="text-center">
            <h2 className="text-3xl font-bold">Invalid Request</h2>
            <p className="mt-2 text-gray-600 dark:text-gray-300">
              No email address provided. Please try the reset password link again.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="max-w-md w-full space-y-8">
        <div className="text-center">
          <h2 className="text-3xl font-bold">Reset Password</h2>
          <p className="mt-2 text-gray-600 dark:text-gray-300">
            Sending reset link to: <span className="font-medium">{email}</span>
          </p>
        </div>

        {error && (
          <div className="bg-red-50 dark:bg-red-900/30 text-red-500 p-4 rounded-lg">
            {error}
            <button
              onClick={handleResetPassword}
              className="ml-2 underline hover:text-red-600"
            >
              Try again
            </button>
          </div>
        )}

        {success ? (
          <div className="bg-green-50 dark:bg-green-900/30 text-green-500 p-4 rounded-lg">
            Reset link has been sent to your email address. Please check your inbox.
          </div>
        ) : (
          <div className="text-center text-gray-600 dark:text-gray-300">
            {isLoading ? 'Sending reset link...' : 'Processing your request...'}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <ResetPasswordContent />
    </Suspense>
  );
} 