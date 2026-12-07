import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import type { InstrumentSymbol, ThemeMode, Timeframe } from '../types/domain';

export function SettingsModule() {
  const {
    theme,
    workspace,
    updatePreferences,
    user,
    signIn,
    signOut,
  } = useApp();

  const [displayName, setDisplayName] = useState(workspace.displayName);
  const [defaultInstrument, setDefaultInstrument] = useState<InstrumentSymbol>(workspace.defaultInstrument);
  const [defaultTimeframe, setDefaultTimeframe] = useState<Timeframe>(workspace.defaultTimeframe);
  const [maxDailyPaperLoss, setMaxDailyPaperLoss] = useState(workspace.maxDailyPaperLoss);
  const [maxOpenLots, setMaxOpenLots] = useState(workspace.maxOpenLots);
  const [selectedTheme, setSelectedTheme] = useState<ThemeMode>(theme);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updatePreferences({
      displayName,
      defaultInstrument,
      defaultTimeframe,
      maxDailyPaperLoss,
      maxOpenLots,
      theme: selectedTheme,
    });
    setSavedNote(user ? 'Preferences saved to Cloud Firestore.' : 'Preferences updated for local session.');
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Workspace & Risk Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Configure your display theme, default index/timeframe, and simulated risk guardrails.
            </p>
          </div>
          {user ? (
            <button
              onClick={signOut}
              className="px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Sign Out ({user.email})
            </button>
          ) : (
            <button
              onClick={signIn}
              className="px-3.5 py-1.5 text-xs rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium"
            >
              Sign In with Google to Sync
            </button>
          )}
        </div>

        <form onSubmit={handleSave} className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-500 mb-1">Researcher Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Color Theme</label>
              <select
                value={selectedTheme}
                onChange={(e) => setSelectedTheme(e.target.value as ThemeMode)}
                className="w-full px-3 py-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="light">Light Research Desk</option>
                <option value="dark">Dark Research Desk</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Default Index</label>
              <select
                value={defaultInstrument}
                onChange={(e) => setDefaultInstrument(e.target.value as InstrumentSymbol)}
                className="w-full px-3 py-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="NIFTY">NIFTY</option>
                <option value="BANKNIFTY">BANKNIFTY</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Default Timeframe</label>
              <select
                value={defaultTimeframe}
                onChange={(e) => setDefaultTimeframe(e.target.value as Timeframe)}
                className="w-full px-3 py-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              >
                {(['1m', '3m', '5m', '15m', '30m', '1h', '1d'] as Timeframe[]).map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Max Daily Paper Loss Limit (₹)</label>
              <input
                type="number"
                value={maxDailyPaperLoss}
                onChange={(e) => setMaxDailyPaperLoss(Number(e.target.value))}
                className="w-full px-3 py-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Max Open Paper Lots</label>
              <input
                type="number"
                value={maxOpenLots}
                onChange={(e) => setMaxOpenLots(Number(e.target.value))}
                className="w-full px-3 py-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-slate-500">{savedNote || 'Simulated research environment only.'}</span>
            <button
              type="submit"
              className="px-4 py-2 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium hover:opacity-90"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
