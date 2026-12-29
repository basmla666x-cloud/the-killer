import React, { useEffect } from 'react';
import { History, Info, Play, Settings, Users } from 'lucide-react';

interface TitleScreenProps {
  onPlayNow: () => void;
  onOpenSettings: () => void;
  onOpenCharacters: () => void;
  onOpenHistory: () => void;
  onOpenAbout: () => void;
  geminiConfigured: boolean;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  onPlayNow,
  onOpenSettings,
  onOpenCharacters,
  onOpenHistory,
  onOpenAbout,
  geminiConfigured,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT') return;
        e.preventDefault();
        onPlayNow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onPlayNow]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#070709] text-[#f4efe6]">
      {/* Illustrated Key-Art Backdrop */}
      <img
        src="/src/assets/images/title_bg_1798509473801.jpg"
        alt="Dimly lit Cairo parlor room with an antique circular mahogany table"
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover object-center opacity-90"
      />
      {/* Measured contrast scrim emphasizing calm left negative space */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgba(7,7,9,0.94) 0%, rgba(7,7,9,0.78) 38%, rgba(7,7,9,0.22) 72%, rgba(7,7,9,0.58) 100%)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(7,7,9,0.52) 0%, transparent 25%, transparent 72%, rgba(7,7,9,0.88) 100%)',
        }}
      />

      {/* Ambient warm lantern haze */}
      <div
        className="anim-lantern pointer-events-none absolute top-[12%] right-[16%] h-[420px] w-[420px] rounded-full"
        style={{
          background: 'radial-gradient(circle, rgba(232,184,120,0.14) 0%, rgba(185,28,28,0.08) 45%, transparent 72%)',
        }}
      />

      {/* Content positioned over the left 40% calm negative space */}
      <div className="relative z-10 flex h-full flex-col justify-between px-10 py-10 md:px-16 md:py-12">
        <div />

        <div className="max-w-lg anim-fade-up">
          {/* Bespoke inline SVG Title Lockup */}
          <svg
            viewBox="0 0 460 128"
            className="w-full max-w-[430px] overflow-visible"
            role="img"
            aria-label="THE KILLER"
          >
            <defs>
              <linearGradient id="bladeAccent" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#991b1b" />
                <stop offset="50%" stopColor="#dc2626" />
                <stop offset="100%" stopColor="#d4a359" />
              </linearGradient>
            </defs>
            {/* Subtle ornamental brass rule with dagger diamond */}
            <line x1="2" y1="16" x2="138" y2="16" stroke="rgba(212,163,89,0.45)" strokeWidth="1.2" />
            <polygon points="150,11 158,16 150,21 142,16" fill="#dc2626" />
            <text
              x="170"
              y="20"
              fill="#d4a359"
              fontSize="12"
              fontFamily="Cinzel, Georgia, serif"
              letterSpacing="5"
            >
              CAIRO PARLOR
            </text>

            {/* Primary wordmark */}
            <text
              x="0"
              y="76"
              fill="#f4efe6"
              fontSize="58"
              fontWeight="800"
              fontFamily="Cinzel, Georgia, serif"
              letterSpacing="6"
              style={{ textShadow: '0 8px 28px rgba(0,0,0,0.85)' }}
            >
              THE KILLER
            </text>

            {/* Accent slash */}
            <rect x="2" y="92" width="210" height="2.6" fill="url(#bladeAccent)" />
          </svg>
          <p className="mt-1 text-sm font-medium tracking-[0.2em] text-[#d8cab4] uppercase">
            8 Arab Countries · 8 Dialects · One Killer
          </p>
          <p
            dir="rtl"
            className="mt-0.5 inline-block font-arabic text-base font-semibold tracking-normal text-[#c2b39f]"
          >
            ترابيزة الشك · ٨ شخصيات عربية من دول ولهجات مختلفة
          </p>

          {/* Primary Action */}
          <div className="mt-9 flex flex-wrap items-center gap-4">
            <button
              type="button"
              data-start="true"
              onClick={onPlayNow}
              className="group inline-flex items-center gap-3 rounded-md bg-[#b91c1c] px-8 py-3.5 text-base font-semibold tracking-wide text-[#f4efe6] shadow-[0_12px_32px_rgba(185,28,28,0.42)] transition-all duration-150 hover:bg-[#dc2626] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e8b878] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>Play Now</span>
            </button>
          </div>

          {/* Clean text menu links */}
          <nav
            aria-label="Main Menu"
            className="mt-8 grid grid-cols-2 gap-x-8 gap-y-3 sm:flex sm:flex-wrap sm:items-center sm:gap-6"
          >
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-2 text-sm font-medium text-[#d8cab4] transition-colors hover:text-[#f4efe6] focus-visible:outline-2 focus-visible:outline-[#d4a359] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Settings className="h-4 w-4 text-[#d4a359]" />
              <span>AI & Voice Settings</span>
            </button>
            <button
              type="button"
              onClick={onOpenCharacters}
              className="inline-flex items-center gap-2 text-sm font-medium text-[#d8cab4] transition-colors hover:text-[#f4efe6] focus-visible:outline-2 focus-visible:outline-[#d4a359] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Users className="h-4 w-4 text-[#d4a359]" />
              <span>Characters</span>
            </button>
            <button
              type="button"
              onClick={onOpenHistory}
              className="inline-flex items-center gap-2 text-sm font-medium text-[#d8cab4] transition-colors hover:text-[#f4efe6] focus-visible:outline-2 focus-visible:outline-[#d4a359] cursor-pointer whitespace-nowrap shrink-0"
            >
              <History className="h-4 w-4 text-[#d4a359]" />
              <span>Match History</span>
            </button>
            <button
              type="button"
              onClick={onOpenAbout}
              className="inline-flex items-center gap-2 text-sm font-medium text-[#d8cab4] transition-colors hover:text-[#f4efe6] focus-visible:outline-2 focus-visible:outline-[#d4a359] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Info className="h-4 w-4 text-[#d4a359]" />
              <span>About</span>
            </button>
          </nav>
        </div>

        {/* Single flat control-hint line */}
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-[#a39684]">
          <p className="tracking-wide">
            Enter / Space Play · Click Seats to Act or Vote · Space Pause · M Mute
          </p>
          <p className="text-[#c5b6a0]">
            {geminiConfigured
              ? 'Gemini Voice & Dialogue Ready'
              : 'Server Key Missing — Local Fallback Mode'}
          </p>
        </div>
      </div>
    </main>
  );
};
