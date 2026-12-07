import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';

export function SystemAuditModule() {
  const { liveAuditReport, auditHistory, runAndSaveAudit, user } = useApp();
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const handleRunAudit = async () => {
    setSaving(true);
    setSavedMsg(null);
    try {
      const report = await runAndSaveAudit();
      setSavedMsg(
        `Deterministic audit completed at ${new Date(report.ranAt).toLocaleTimeString()}: ${report.passedCount} passed, ${report.failedCount} failed.${
          user ? ' Logged to Firestore.' : ' Saved to local session.'
        }`
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Audit Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Audit ID {liveAuditReport.auditId} · Software {liveAuditReport.softwareVersion} · Strategy{' '}
              {liveAuditReport.strategyVersion} · {liveAuditReport.componentTested}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              System Audit &amp; Independent Validation ({liveAuditReport.finalStatus})
            </h2>
          </div>

          <button
            onClick={handleRunAudit}
            disabled={saving}
            className="px-4 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'Running Verification...' : 'Re-Run & Log Independent Audit'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 font-mono text-xs">
          <div>
            <div className="text-slate-500 font-sans">Tests Performed</div>
            <div className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {liveAuditReport.testsPerformed}
            </div>
          </div>
          <div>
            <div className="text-slate-500 font-sans">Passed Checks</div>
            <div className="text-xl font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
              {liveAuditReport.passedCount}
            </div>
          </div>
          <div>
            <div className="text-slate-500 font-sans">Warnings</div>
            <div className="text-xl font-semibold text-amber-600 dark:text-amber-400 mt-0.5">
              {liveAuditReport.warnCount}
            </div>
          </div>
          <div>
            <div className="text-slate-500 font-sans">Critical Failures</div>
            <div className="text-xl font-semibold text-rose-600 dark:text-rose-400 mt-0.5">
              {liveAuditReport.failedCount}
            </div>
          </div>
          <div>
            <div className="text-slate-500 font-sans">Auto-Trading Gate</div>
            <div
              className={`text-xl font-semibold mt-0.5 ${
                liveAuditReport.criticalBlocked
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {liveAuditReport.criticalBlocked ? 'BLOCKED' : 'OPEN'}
            </div>
          </div>
        </div>

        {liveAuditReport.recommendedCorrections.length > 0 && (
          <div className="p-3 rounded border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-xs space-y-1">
            <div className="font-semibold text-amber-900 dark:text-amber-200">
              Recommended Corrections ({liveAuditReport.recommendedCorrections.length})
            </div>
            <ul className="list-disc pl-4 text-amber-800 dark:text-amber-300 space-y-0.5">
              {liveAuditReport.recommendedCorrections.map((rc, i) => (
                <li key={i}>{rc}</li>
              ))}
            </ul>
          </div>
        )}

        {savedMsg && (
          <div className="p-2.5 rounded bg-slate-100 dark:bg-slate-800 text-xs">{savedMsg}</div>
        )}
      </div>

      {/* Live Verification Matrix */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
          Recomputed Formula, Backtest &amp; Integrity Checks ({liveAuditReport.testsPerformed} Assertions)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                <th className="py-2.5 px-4 font-medium">ID</th>
                <th className="py-2.5 px-4 font-medium">Category</th>
                <th className="py-2.5 px-4 font-medium">Check &amp; Correction Guidance</th>
                <th className="py-2.5 px-4 font-medium">Expected</th>
                <th className="py-2.5 px-4 font-medium">Observed</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {liveAuditReport.checks.map((chk) => (
                <tr key={chk.id}>
                  <td className="py-3 px-4 font-mono">{chk.id}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{chk.category}</td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{chk.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{chk.detail}</div>
                    {chk.recommendedCorrection && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                        Fix: {chk.recommendedCorrection}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px]">{chk.expectedValue}</td>
                  <td className="py-3 px-4 font-mono text-[11px]">{chk.actualValue}</td>
                  <td
                    className={`py-3 px-4 font-mono font-semibold ${
                      chk.status === 'PASS'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : chk.status === 'WARN'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {chk.status}
                    {chk.blocksAutoTrading ? ' (Gate)' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Saved Audit Runs History */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <h3 className="text-sm font-semibold">Recorded Audit Runs ({auditHistory.length})</h3>
        {auditHistory.length === 0 ? (
          <p className="text-xs text-slate-500">
            Click "Re-Run & Log Independent Audit" above to store an immutable audit log entry.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs font-mono">
            {auditHistory.map((run) => (
              <div key={run.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  {new Date(run.createdAt).toLocaleString()} · {run.softwareVersion} / {run.strategyVersion}
                </span>
                <span>{run.summary}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
