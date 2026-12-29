import React from 'react';
import { Trash2, Trophy, X } from 'lucide-react';
import { MatchSummaryRecord } from '../game/types';

interface HistoryModalProps {
  records: MatchSummaryRecord[];
  onClear: () => void;
  onClose: () => void;
}

export const HistoryModal: React.FC<HistoryModalProps> = ({ records, onClear, onClose }) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Match History"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4"
    >
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#d4a359]/35 bg-[#100d0d] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div>
            <h2 className="font-display text-xl font-bold text-[#f4efe6]">Match History</h2>
            <p className="text-xs text-[#b8a995]">{records.length} recorded matches</p>
          </div>
          <div className="flex items-center gap-2">
            {records.length > 0 && (
              <button
                type="button"
                onClick={onClear}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 px-3 py-1.5 text-xs text-[#f87171] hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Close match history"
              onClick={onClose}
              className="rounded-md p-2 text-[#a39684] hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="parlor-scroll flex-1 overflow-y-auto p-6 space-y-4">
          {records.length === 0 ? (
            <p className="py-12 text-center text-sm text-[#a39684]">
              No completed matches yet. Start a match to record your first game.
            </p>
          ) : (
            records.map((rec) => (
              <div key={rec.id} className="rounded-lg border border-white/10 bg-[#171313] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#f4efe6]">
                    <Trophy
                      className="h-4 w-4"
                      style={{ color: rec.winner === 'civilians' ? '#10b981' : '#dc2626' }}
                    />
                    <span>{rec.winner === 'civilians' ? 'Civilians Won' : 'Killers Won'}</span>
                    <span className="text-xs font-normal text-[#a39684]">
                      · {rec.mode === 'spectator' ? 'Spectator' : `Player (${rec.humanRole})`}
                      · {rec.roundsPlayed} rounds · {rec.genderDistribution.male}M / {rec.genderDistribution.female}F
                    </span>
                  </div>
                  <span className="text-xs text-[#9c8e7c]">{new Date(rec.playedAt).toLocaleString()}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#d8cab4]">
                  {rec.characters.map((c, idx) => (
                    <span key={idx} className={c.alive ? '' : 'line-through opacity-55'}>
                      {c.name}{c.nationality ? ` (${c.nationality})` : ''} · {c.role} · {c.voiceName}
                    </span>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export const AboutModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="About THE KILLER"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4"
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#d4a359]/35 bg-[#100d0d] p-6 sm:p-8 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#f4efe6]">About THE KILLER</h2>
            <p className="mt-1 text-sm text-[#e8b878]">Pan-Arab Social Deduction · 12 Arab Countries & Authentic Dialects</p>
          </div>
          <button
            type="button"
            aria-label="Close about dialog"
            onClick={onClose}
            className="rounded-md p-2 text-[#a39684] hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-sm leading-relaxed text-[#d4c7b3]">
          <p>
            Every match selects a fresh cast of 8 Arab characters from 8 different Arab countries speaking naturally in their own colloquial dialects — Egypt, Saudi Arabia, Jordan, Lebanon, Syria, Kuwait, Morocco, Iraq, Palestine, Algeria, Tunisia, and the UAE.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
            <div className="rounded-lg border border-white/10 bg-[#171313] p-3.5">
              <p className="font-semibold text-[#e8b878]">Two-Layer Strategic Memory</p>
              <p className="mt-1 text-[#b8a995]">Short-term recall tracks recent statements and votes while strategic memory surfaces contradictions, reversals, alliances, and role clues with strict secret isolation.</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#171313] p-3.5">
              <p className="font-semibold text-[#e8b878]">Streaming RTL Speech & Early Voice</p>
              <p className="mt-1 text-[#b8a995]">Arabic dialogue streams instantly into compact speaker-anchored bubbles while voice synthesis kicks off early on the first sentence with synchronized lip-sync.</p>
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-[#b91c1c] px-6 py-2 text-sm font-semibold text-white hover:bg-[#dc2626] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
