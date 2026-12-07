import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import type { DecisionLog } from '../types/domain';

export function LearningAnalysisModule() {
  const { instrument, timeframe, decisionLogs, saveDecisionLog, updateDecisionLog, user } = useApp();
  const [verdict, setVerdict] = useState<DecisionLog['verdict']>('WAIT / NO TRADE');
  const [reasoning, setReasoning] = useState('');
  const [wasTraded, setWasTraded] = useState(false);
  const [lessonDrafts, setLessonDrafts] = useState<Record<string, string>>({});

  const handleLogSignal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reasoning.trim()) return;
    await saveDecisionLog({
      instrument,
      timeframe,
      verdict,
      directionalScore: verdict === 'BULLISH RESEARCH BIAS' ? 42 : verdict === 'BEARISH RESEARCH BIAS' ? -42 : 0,
      strategyQualityScore: 55,
      executionQualityScore: 70,
      wasTraded,
      linkedTradeId: '',
      outcomeStatus: 'PENDING_REVIEW',
      dataQualityFlag: 'DEMO_SNAPSHOT',
      reasoningSummary: reasoning.trim(),
      lessonsNote: '',
      strategyVersion: 'research-v0.1',
    });
    setReasoning('');
  };

  const reasonableLosses = decisionLogs.filter((d) => d.outcomeStatus === 'REASONABLE_LOSS').length;
  const badDecisions = decisionLogs.filter((d) => d.outcomeStatus === 'BAD_DECISION').length;
  const missedOpps = decisionLogs.filter((d) => d.outcomeStatus === 'MISSED_OPPORTUNITY').length;
  const waitSignals = decisionLogs.filter((d) => d.verdict === 'WAIT / NO TRADE').length;

  return (
    <div className="space-y-6">
      {/* Header & Principles */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Permanent Decision Archive · {user ? 'Cloud Synced' : 'Local Session'} · No Auto-Mutation Without Approval
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Learning & Mistake Analysis Engine
            </h2>
          </div>
          <div className="text-xs font-mono text-slate-500">
            Total Logged: {decisionLogs.length} · WAIT Signals: {waitSignals}
          </div>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Records every signal (including non-traded WAIT / NO TRADE decisions), distinguishes a reasonable process that lost from an execution or analytical mistake, and stores post-trade lessons without automatically altering live strategy parameters.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 font-mono text-xs">
          <div>
            <div className="text-slate-500 font-sans">Reasonable Losses</div>
            <div className="text-base font-semibold mt-0.5">{reasonableLosses}</div>
          </div>
          <div>
            <div className="text-slate-500 font-sans">Bad Decisions</div>
            <div className="text-base font-semibold mt-0.5 text-rose-600 dark:text-rose-400">{badDecisions}</div>
          </div>
          <div>
            <div className="text-slate-500 font-sans">Missed Opportunities</div>
            <div className="text-base font-semibold mt-0.5 text-amber-600 dark:text-amber-400">{missedOpps}</div>
          </div>
          <div>
            <div className="text-slate-500 font-sans">Validated Improvements</div>
            <div className="text-base font-semibold mt-0.5">0 (Approval Required)</div>
          </div>
        </div>
      </div>

      {/* Log New Decision Record */}
      <form
        onSubmit={handleLogSignal}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
      >
        <h3 className="text-sm font-semibold">Record Signal or Non-Traded Decision ({instrument} {timeframe})</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <select
            value={verdict}
            onChange={(e) => setVerdict(e.target.value as DecisionLog['verdict'])}
            className="px-3 py-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="WAIT / NO TRADE">WAIT / NO TRADE</option>
            <option value="BULLISH RESEARCH BIAS">BULLISH RESEARCH BIAS</option>
            <option value="BEARISH RESEARCH BIAS">BEARISH RESEARCH BIAS</option>
            <option value="NEUTRAL / RANGE">NEUTRAL / RANGE</option>
          </select>

          <label className="flex items-center gap-2 px-3 py-2 rounded border border-slate-200 dark:border-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={wasTraded}
              onChange={(e) => setWasTraded(e.target.checked)}
            />
            <span>Simulated trade was placed</span>
          </label>

          <button
            type="submit"
            className="px-4 py-2 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium hover:opacity-90"
          >
            Save Decision Snapshot
          </button>
        </div>
        <textarea
          rows={2}
          value={reasoning}
          onChange={(e) => setReasoning(e.target.value)}
          placeholder="Document the evidence, scores, missing data caveats, and hypothesis at decision time..."
          className="w-full px-3 py-2 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
        />
      </form>

      {/* Decision Journal List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <h3 className="text-sm font-semibold">Decision Review & Post-Mortem Queue ({decisionLogs.length})</h3>

        {decisionLogs.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            No decision snapshots recorded yet. Save an AI Council deliberation or record a decision above to begin building your historical learning dataset.
          </p>
        ) : (
          <div className="space-y-4">
            {decisionLogs.map((log) => {
              const draftNote = lessonDrafts[log.id] ?? log.lessonsNote;
              return (
                <div
                  key={log.id}
                  className="p-4 rounded-md border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-mono font-semibold">
                      {log.instrument} {log.timeframe} · {log.verdict} · {log.wasTraded ? 'Traded' : 'Not Traded'}
                    </div>
                    <div className="font-mono text-slate-500">
                      Dir {log.directionalScore} / Qual {log.strategyQualityScore} / Exec {log.executionQualityScore} ·{' '}
                      {log.strategyVersion}
                    </div>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{log.reasoningSummary}</p>

                  <div className="grid grid-cols-1 md:grid-cols-[220px_1fr_auto] gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <select
                      value={log.outcomeStatus}
                      onChange={(e) =>
                        updateDecisionLog(log.id, {
                          outcomeStatus: e.target.value as DecisionLog['outcomeStatus'],
                          lessonsNote: draftNote,
                        })
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    >
                      <option value="PENDING_REVIEW">PENDING_REVIEW</option>
                      <option value="REASONABLE_WIN">REASONABLE_WIN</option>
                      <option value="REASONABLE_LOSS">REASONABLE_LOSS (Sound Process)</option>
                      <option value="BAD_DECISION">BAD_DECISION (Mistake)</option>
                      <option value="MISSED_OPPORTUNITY">MISSED_OPPORTUNITY</option>
                    </select>

                    <input
                      type="text"
                      value={draftNote}
                      onChange={(e) => setLessonDrafts((p) => ({ ...p, [log.id]: e.target.value }))}
                      placeholder="Root cause (timing, false breakout, missing data ignored, sizing)..."
                      className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />

                    <button
                      onClick={() => updateDecisionLog(log.id, { lessonsNote: draftNote })}
                      className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Save Lesson
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
