import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext.tsx';

/**
 * Blocking screen shown while the signed-in account has a temporary password:
 * first sign-in, or after an admin sets a new password.
 */
export default function ChangePassword() {
  const { user, changePassword, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (newPassword.length < 6) {
      setError('The new password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('The new password must be different from the temporary one.');
      return;
    }

    setSaving(true);
    try {
      await changePassword(currentPassword, newPassword);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to update the password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-10">
          <img src="/omnitask-logo.png" alt="OMNITASK" className="h-14 w-auto mx-auto mb-3" />
          <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em]">
            Corporate Management Platform
          </p>
        </div>

        <div className="bg-surface-container-lowest editorial-shadow rounded-xl p-10">
          <div className="mb-8">
            <h2 className="text-3xl font-black text-on-surface tracking-tighter">
              Change Your Password
            </h2>
            <p className="text-zinc-500 mt-2 text-sm leading-relaxed">
              {user?.fullName ? `${user.fullName}, your` : 'Your'} account is using a temporary
              password. Choose a new one to continue.
            </p>
          </div>

          {error && (
            <div className="bg-error-container text-error px-4 py-3 rounded-lg mb-6 text-sm font-medium flex items-center gap-2">
              <span className="material-symbols-outlined text-lg">error</span>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="current-password"
                className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2"
              >
                Current Password
              </label>
              <input
                id="current-password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-on-surface text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none transition-all placeholder:text-zinc-400"
                placeholder="The password you just signed in with"
              />
            </div>

            <div>
              <label
                htmlFor="new-password"
                className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2"
              >
                New Password
              </label>
              <input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={6}
                autoComplete="new-password"
                className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-on-surface text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none transition-all placeholder:text-zinc-400"
                placeholder="At least 6 characters"
              />
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2"
              >
                Confirm New Password
              </label>
              <input
                id="confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                autoComplete="new-password"
                className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-on-surface text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none transition-all placeholder:text-zinc-400"
                placeholder="Repeat the new password"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full primary-gradient text-white py-3.5 px-6 rounded-lg font-bold text-sm uppercase tracking-wider transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-primary/20"
            >
              {saving ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="material-symbols-outlined animate-spin text-lg">progress_activity</span>
                  Saving...
                </span>
              ) : (
                'Update Password'
              )}
            </button>
          </form>

          <div className="mt-8 pt-5 border-t border-zinc-100 text-center">
            <button
              type="button"
              onClick={logout}
              className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] hover:text-zinc-600 transition-colors"
            >
              Sign out instead
            </button>
          </div>
        </div>

        <div className="text-center mt-8">
          <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em]">
            Secured Platform · 2026
          </p>
        </div>
      </div>
    </div>
  );
}
