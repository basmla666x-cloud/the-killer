import React, { useState } from 'react';
import { Eye, ShieldCheck, Skull, User, Users, X, Search } from 'lucide-react';
import { GameMode, Role } from '../game/types';

interface ModeSelectModalProps {
  onStartMatch: (mode: GameMode, humanRole?: Role) => void;
  onClose: () => void;
}

const ROLE_OPTIONS: Array<{
  id: Role;
  title: string;
  titleAr: string;
  desc: string;
  icon: React.FC<{ className?: string; style?: React.CSSProperties }>;
  accent: string;
}> = [
  {
    id: 'detective',
    title: 'Detective',
    titleAr: 'المحقق',
    desc: 'Investigate one seat every night and lead the table with clues.',
    icon: Search,
    accent: '#60a5fa',
  },
  {
    id: 'doctor',
    title: 'Doctor',
    titleAr: 'الدكتور',
    desc: 'Protect one player each night from the killers’ attack.',
    icon: ShieldCheck,
    accent: '#10b981',
  },
  {
    id: 'killer',
    title: 'Killer',
    titleAr: 'القاتل',
    desc: 'Plot privately with your AI partner and eliminate rivals.',
    icon: Skull,
    accent: '#dc2626',
  },
  {
    id: 'civilian',
    title: 'Civilian',
    titleAr: 'مواطن بريء',
    desc: 'Spot contradictions, debate in Egyptian Arabic, and vote smartly.',
    icon: User,
    accent: '#d4a359',
  },
];

export const ModeSelectModal: React.FC<ModeSelectModalProps> = ({ onStartMatch, onClose }) => {
  const [selectedMode, setSelectedMode] = useState<GameMode>('spectator');
  const [selectedRole, setSelectedRole] = useState<Role>('detective');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Choose Game Mode"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4"
    >
      <div className="anim-fade-up w-full max-w-2xl rounded-xl border border-[#d4a359]/35 bg-[#110e0e] p-6 sm:p-8 shadow-[0_28px_80px_rgba(0,0,0,0.9)]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-wide text-[#f4efe6]">
              Select Game Mode
            </h2>
            <p className="mt-1 text-sm text-[#c2b39f] font-arabic">
              كل مباراة بتكوّن ٨ شخصيات عشوائية جديدة (ذكور وإناث) بأدوار وأصوات مختلفة
            </p>
          </div>
          <button
            type="button"
            aria-label="Close mode selection"
            onClick={onClose}
            className="rounded-md p-2 text-[#a39684] transition-colors hover:bg-white/5 hover:text-[#f4efe6] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode cards */}
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setSelectedMode('spectator')}
            className={`flex flex-col items-start rounded-lg border p-5 text-left transition-all cursor-pointer ${
              selectedMode === 'spectator'
                ? 'border-[#e8b878] bg-[#211714]'
                : 'border-white/10 bg-[#171313] hover:border-white/25'
            }`}
          >
            <Eye className="h-6 w-6 text-[#e8b878]" />
            <h3 className="mt-3 text-base font-semibold text-[#f4efe6]">AI Spectator Mode</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#b9aa96]">
              Watch 8 independent AI characters debate, react, plot at night, and vote in real time with pause, speed, and phase controls.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setSelectedMode('player')}
            className={`flex flex-col items-start rounded-lg border p-5 text-left transition-all cursor-pointer ${
              selectedMode === 'player'
                ? 'border-[#dc2626] bg-[#231214]'
                : 'border-white/10 bg-[#171313] hover:border-white/25'
            }`}
          >
            <Users className="h-6 w-6 text-[#dc2626]" />
            <h3 className="mt-3 text-base font-semibold text-[#f4efe6]">Player Mode</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#b9aa96]">
              Take Seat #1 alongside 7 AI personalities. Pick your role, speak in Egyptian Arabic, act at night, and cast your vote.
            </p>
          </button>
        </div>

        {/* Role Selector when Player Mode chosen */}
        {selectedMode === 'player' && (
          <div className="mt-6">
            <h4 className="text-xs font-semibold tracking-wider text-[#d4a359]">
              Choose Your Role
            </h4>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {ROLE_OPTIONS.map((r) => {
                const Icon = r.icon;
                const active = selectedRole === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedRole(r.id)}
                    className={`flex flex-col items-center rounded-lg border p-3 text-center transition-all cursor-pointer ${
                      active
                        ? 'border-[#f4efe6] bg-[#241a18]'
                        : 'border-white/10 bg-[#161212] hover:border-white/30'
                    }`}
                  >
                    <Icon className="h-5 w-5" style={{ color: r.accent }} />
                    <span className="mt-2 text-xs font-semibold text-[#f4efe6]">{r.title}</span>
                    <span className="font-arabic text-[11px] text-[#c2b39f]">{r.titleAr}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2.5 text-xs text-[#a99b89]">
              {ROLE_OPTIONS.find((r) => r.id === selectedRole)?.desc}
            </p>
          </div>
        )}

        <div className="mt-8 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-5 py-2.5 text-sm font-medium text-[#c2b39f] hover:text-[#f4efe6] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            data-start="true"
            onClick={() => onStartMatch(selectedMode, selectedMode === 'player' ? selectedRole : undefined)}
            className="rounded-md bg-[#b91c1c] px-7 py-2.5 text-sm font-semibold text-[#f4efe6] transition-colors hover:bg-[#dc2626] cursor-pointer"
          >
            Start Match
          </button>
        </div>
      </div>
    </div>
  );
};
