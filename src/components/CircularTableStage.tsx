import React from 'react';
import {
  CameraView,
  DialogueEntry,
  Emotion,
  GameSettings,
  MatchCharacter,
  MatchState,
} from '../game/types';
import { PERSONALITY_ARCHETYPES } from '../game/catalog';
import { CharacterAvatar } from './CharacterAvatar';
import { Eye, HeartHandshake, Skull, Volume2 } from 'lucide-react';

interface CircularTableStageProps {
  match: MatchState;
  settings: GameSettings;
  cameraView: CameraView;
  speakingAmplitude: number;
  selectableSeatIds?: number[];
  selectedTargetSeatId?: number | null;
  onSelectSeat?: (seatId: number) => void;
  showRolesForAll?: boolean;
  subtitleText?: string | null;
  subtitleEntry?: DialogueEntry | null;
  isGeneratingVoice?: boolean;
}

const EMOTION_LABELS_AR: Record<Emotion, string> = {
  happy: 'مبسوط',
  laughing: 'بيضحك',
  angry: 'غاضب',
  sad: 'حزين',
  nervous: 'متوتر',
  suspicious: 'شاكك',
  confident: 'واثق',
  surprised: 'مصدوم',
  frustrated: 'متضايق',
  sarcastic: 'ساخر',
  calm: 'هادي',
  excited: 'متحمس',
  fearful: 'خايف',
  confused: 'محتار',
};

const ROLE_LABELS_AR: Record<string, string> = {
  killer: 'قاتل',
  doctor: 'دكتور',
  detective: 'محقق',
  civilian: 'بريء',
};

const ROLE_COLORS: Record<string, string> = {
  killer: '#dc2626',
  doctor: '#10b981',
  detective: '#60a5fa',
  civilian: '#d4a359',
};

// Elliptical seat coordinates around the circular table (percentage of stage)
const SEAT_POSITIONS = [
  { x: 50, y: 81 }, // 0: bottom center (human seat in player mode)
  { x: 24, y: 74 }, // 1: bottom-left
  { x: 11, y: 49 }, // 2: mid-left
  { x: 25, y: 21 }, // 3: top-left
  { x: 50, y: 14 }, // 4: top center
  { x: 75, y: 21 }, // 5: top-right
  { x: 89, y: 49 }, // 6: mid-right
  { x: 76, y: 74 }, // 7: bottom-right
];

export const CircularTableStage: React.FC<CircularTableStageProps> = ({
  match,
  settings,
  cameraView,
  speakingAmplitude,
  selectableSeatIds = [],
  selectedTargetSeatId = null,
  onSelectSeat,
  showRolesForAll = false,
  subtitleText,
  subtitleEntry,
  isGeneratingVoice = false,
}) => {
  const isNight = match.phase === 'night_killer_chat' || match.phase === 'night_actions';
  const isVoting = match.phase === 'voting' || match.phase === 'revote' || match.phase === 'vote_result';
  const isVictory = match.phase === 'victory';
  const activeSeat = match.activeSpeakerSeatId;
  const activePos = activeSeat !== null ? SEAT_POSITIONS[activeSeat] : null;

  // Smooth cinematic camera transform
  let stageTransform = 'scale(1) translate3d(0, 0, 0)';
  if (settings.cameraMovementEnabled) {
    if (cameraView === 'speaker' && activePos) {
      const tx = (50 - activePos.x) * 0.22;
      const ty = (50 - activePos.y) * 0.16;
      stageTransform = `scale(1.09) translate3d(${tx}%, ${ty}%, 0)`;
    } else if (cameraView === 'closeup' && activePos) {
      const tx = (50 - activePos.x) * 0.32;
      const ty = (50 - activePos.y) * 0.25;
      stageTransform = `scale(1.16) translate3d(${tx}%, ${ty}%, 0)`;
    } else if (cameraView === 'night') {
      stageTransform = 'scale(1.03) translate3d(0, 1%, 0)';
    }
  }

  // Count votes currently cast against each seat
  const voteCounts: Record<number, number> = {};
  for (const target of Object.values(match.votes)) {
    voteCounts[target] = (voteCounts[target] ?? 0) + 1;
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#070709]">
      {/* Room Backdrop */}
      <img
        src="/src/assets/images/room_backdrop_1798509475130.jpg"
        alt="Luxury dark mystery parlor interior"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55 transition-all duration-1000"
        style={{
          filter: isNight ? 'brightness(0.45) contrast(1.12)' : isVoting ? 'brightness(0.68)' : 'brightness(0.85)',
        }}
      />

      {/* Dynamic phase lighting overlay */}
      <div
        className="pointer-events-none absolute inset-0 transition-all duration-1000"
        style={{
          background: isNight
            ? 'radial-gradient(circle at 50% 48%, rgba(185,28,28,0.22) 0%, rgba(7,7,9,0.78) 65%, rgba(4,4,6,0.95) 100%)'
            : isVoting
              ? 'radial-gradient(circle at 50% 48%, rgba(220,38,38,0.16) 0%, rgba(10,8,9,0.58) 62%, rgba(5,5,7,0.88) 100%)'
              : isVictory
                ? 'radial-gradient(circle at 50% 45%, rgba(232,184,120,0.24) 0%, rgba(14,10,8,0.55) 60%, rgba(5,5,7,0.88) 100%)'
                : 'radial-gradient(circle at 50% 46%, rgba(232,184,120,0.16) 0%, rgba(12,10,9,0.52) 60%, rgba(5,5,7,0.86) 100%)',
        }}
      />

      {/* Subtle ambient dust particles */}
      {settings.visualEffectsEnabled && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {Array.from({ length: 12 }).map((_, i) => (
            <span
              key={i}
              className="absolute h-1 w-1 rounded-full bg-[#e8b878]/50"
              style={{
                left: `${12 + ((i * 19) % 76)}%`,
                top: `${18 + ((i * 27) % 68)}%`,
                animation: `dustDrift ${6 + (i % 4) * 2.2}s linear ${i * 0.7}s infinite`,
              }}
            />
          ))}
        </div>
      )}

      {/* Camera-controlled Stage */}
      <div
        className="relative mx-auto flex h-full w-full max-w-[1180px] items-center justify-center transition-transform duration-700 ease-out"
        style={{ transform: stageTransform }}
      >
        {/* Luxury Round Mahogany & Crimson Table Centerpiece */}
        <div
          className="relative aspect-square h-[58%] min-h-[300px] max-h-[490px] w-auto"
          style={{ perspective: '900px' }}
        >
          <div
            className="absolute inset-0 rounded-full shadow-[0_36px_96px_rgba(0,0,0,0.92),inset_0_0_40px_rgba(0,0,0,0.75)] overflow-hidden border-2 border-[#d4a359]/45"
            style={{
              background: '#1c120d',
              transform: 'rotateX(12deg) scale(1.06)',
            }}
          >
            <img
              src="/src/assets/images/table_surface_1798509474405.jpg"
              alt="Circular mahogany deduction table with crimson velvet inlay"
              referrerPolicy="no-referrer"
              className="h-full w-full scale-[1.18] object-cover object-center transition-all duration-1000"
              style={{
                filter: isNight ? 'brightness(0.58) saturate(1.15)' : 'brightness(0.95)',
              }}
            />
            {/* Soft overhead lamp reflection */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: isNight
                  ? 'radial-gradient(circle at 50% 48%, rgba(220,38,38,0.18), transparent 62%)'
                  : 'radial-gradient(circle at 50% 48%, rgba(232,184,120,0.18), transparent 62%)',
              }}
            />
          </div>

          {/* Center Phase Emblem / Spoken Dialogue Focus */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            {isNight && !subtitleText && (
              <div className="anim-fade-up rounded-lg bg-[#0d0708]/80 px-5 py-3 border border-[#dc2626]/35 shadow-lg">
                <p className="font-arabic text-base font-bold text-[#fca5a5]">
                  {match.phase === 'night_killer_chat' ? 'الليل نزل... القتلة بيتفقوا في السر' : 'وقت القرارات السرية في الضلمة'}
                </p>
                <p className="mt-0.5 text-xs text-[#d8cab4]/80">
                  {match.phase === 'night_killer_chat' ? 'Night Phase · Killers plotting' : 'Night Phase · Secret actions'}
                </p>
              </div>
            )}

            {match.phase === 'morning_announcement' && match.lastNightReport && !subtitleText && (
              <div className="anim-fade-up max-w-sm rounded-lg bg-[#110d0c]/88 px-5 py-3.5 border border-[#d4a359]/40 shadow-xl">
                <div className="mb-1 flex items-center justify-center gap-2 text-xs text-[#e8b878]">
                  {match.lastNightReport.savedSeatId !== null ? (
                    <HeartHandshake className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <Skull className="h-4 w-4 text-[#dc2626]" />
                  )}
                  <span>Morning Report · Round {match.round}</span>
                </div>
                <p dir="rtl" className="font-arabic text-sm font-bold leading-relaxed text-[#f4efe6]">
                  {match.lastNightReport.textAr}
                </p>
              </div>
            )}

            {subtitleText && subtitleEntry && (
              <div
                key={subtitleEntry.id}
                className="anim-fade-up max-w-md rounded-xl bg-[#0b0909]/92 px-5 py-3.5 border border-[#d4a359]/45 shadow-[0_18px_50px_rgba(0,0,0,0.85)]"
              >
                <div className="mb-1.5 flex items-center justify-between gap-3 text-[11px] text-[#d8cab4]">
                  <span className="flex items-center gap-1.5 font-semibold text-[#e8b878]">
                    {isGeneratingVoice ? (
                      <Volume2 className="h-3.5 w-3.5 animate-pulse" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    <span>{subtitleEntry.speakerName}</span>
                    {subtitleEntry.isPrivate && (
                      <span className="text-[#f87171]">· سر القتلة</span>
                    )}
                  </span>
                  <span className="font-arabic text-[#c8bba6]">
                    {EMOTION_LABELS_AR[subtitleEntry.speech.emotion]}
                  </span>
                </div>
                <p dir="rtl" className="font-arabic text-sm sm:text-base font-semibold leading-relaxed text-[#f4efe6]">
                  “{subtitleText}”
                </p>
                {subtitleEntry.audioModelUsed && (
                  <p className="mt-1.5 text-[10px] text-[#9b8d7a]">
                    {subtitleEntry.voiceUsed} · {subtitleEntry.audioModelUsed}
                    {subtitleEntry.audioFallback ? ' (fallback text pacing)' : ''}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 8 Characters Seated Around the Table */}
        {match.characters.map((ch: MatchCharacter) => {
          const pos = SEAT_POSITIONS[ch.seatId];
          const isSpeaker = activeSeat === ch.seatId;
          const isTargetable = selectableSeatIds.includes(ch.seatId);
          const isSelected = selectedTargetSeatId === ch.seatId;
          const isAccused = subtitleEntry?.targetSeatId === ch.seatId && activeSeat !== ch.seatId;
          const showRole =
            showRolesForAll ||
            ch.isHuman ||
            match.phase === 'victory' ||
            (match.mode === 'spectator' && showRolesForAll) ||
            (match.humanRole === 'killer' && ch.role === 'killer');

          // Gaze vector pointing at the speaking character
          const gazeX = activePos && !isSpeaker ? Math.max(-1, Math.min(1, (activePos.x - pos.x) / 35)) : 0;
          const gazeY = activePos && !isSpeaker ? Math.max(-1, Math.min(1, (activePos.y - pos.y) / 35)) : 0;

          const arch = PERSONALITY_ARCHETYPES[ch.primaryPersonality];
          const votesAgainst = voteCounts[ch.seatId] ?? 0;

          return (
            <button
              key={ch.seatId}
              type="button"
              disabled={!isTargetable}
              onClick={() => isTargetable && onSelectSeat?.(ch.seatId)}
              aria-label={`${ch.name} (${ch.alive ? 'alive' : 'eliminated'})${isTargetable ? ' — click to select' : ''}`}
              style={{
                left: `${pos.x}%`,
                top: `${pos.y}%`,
                transform: 'translate(-50%, -50%)',
              }}
              className={`group absolute flex flex-col items-center transition-all duration-200 focus-visible:outline-2 focus-visible:outline-[#e8b878] ${
                isTargetable ? 'cursor-pointer z-30' : 'cursor-default z-20'
              } ${isSpeaker ? 'z-40 scale-110' : ''} ${!ch.alive ? 'opacity-65' : ''}`}
            >
              {/* Velvet seat glow halo */}
              <div
                className="relative flex items-center justify-center rounded-full p-1 transition-all duration-300"
                style={{
                  background: isSpeaker
                    ? 'radial-gradient(circle, rgba(232,184,120,0.45) 0%, transparent 72%)'
                    : isSelected
                      ? 'radial-gradient(circle, rgba(220,38,38,0.6) 0%, transparent 72%)'
                      : isTargetable
                        ? 'radial-gradient(circle, rgba(212,163,89,0.28) 0%, transparent 72%)'
                        : isAccused
                          ? 'radial-gradient(circle, rgba(185,28,28,0.4) 0%, transparent 72%)'
                          : 'transparent',
                }}
              >
                <CharacterAvatar
                  appearance={ch.appearance}
                  gender={ch.gender}
                  emotion={ch.currentEmotion}
                  isSpeaking={isSpeaker}
                  amplitude={isSpeaker ? speakingAmplitude : 0}
                  alive={ch.alive}
                  gazeX={gazeX}
                  gazeY={gazeY}
                  size={isSpeaker ? 94 : 80}
                  showExpressionAnim={settings.listeningReactionsEnabled || isSpeaker}
                  expressionIntensity={settings.expressionIntensity}
                  highlightColor={
                    isSpeaker
                      ? '#e8b878'
                      : isSelected
                        ? '#dc2626'
                        : isAccused
                          ? '#b91c1c'
                          : isTargetable
                            ? '#d4a359'
                            : undefined
                  }
                  name={ch.name}
                />

                {/* Vote tally corner indicator during voting */}
                {isVoting && votesAgainst > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#b91c1c] px-1.5 text-xs font-bold text-white shadow tabular-nums border border-[#f4efe6]/40">
                    {votesAgainst}
                  </span>
                )}

                {/* Investigated indicator for human Detective */}
                {match.nightActions.detectiveResult?.targetSeatId === ch.seatId &&
                  (match.mode === 'spectator' || match.humanRole === 'detective') && (
                    <span
                      title="Investigated by Detective"
                      className="absolute -top-1 -left-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#1e3a8a] text-white border border-blue-300/60"
                    >
                      <Eye className="h-3 w-3" />
                    </span>
                  )}
              </div>

              {/* Clean Nameplate & Minimal Unboxed Metadata */}
              <div
                className={`mt-1 flex flex-col items-center rounded-md px-2.5 py-0.5 text-center transition-colors ${
                  isSpeaker
                    ? 'bg-[#1f1612]/95 border border-[#e8b878]/65'
                    : isTargetable
                      ? 'bg-[#141010]/90 border border-[#d4a359]/50 group-hover:border-[#dc2626]'
                      : 'bg-[#0b0909]/85 border border-white/10'
                }`}
              >
                <div dir="rtl" className="flex items-center gap-1.5 text-xs font-bold text-[#f4efe6] font-arabic whitespace-nowrap">
                  <span>{ch.name}</span>
                  {showRole && (
                    <span
                      className="text-[10px] font-semibold"
                      style={{ color: ROLE_COLORS[ch.role] }}
                    >
                      · {ROLE_LABELS_AR[ch.role]}
                    </span>
                  )}
                </div>
                <div dir="rtl" className="flex items-center gap-1 text-[10px] text-[#c2b39f] whitespace-nowrap font-arabic">
                  <span>{ch.alive ? EMOTION_LABELS_AR[ch.currentEmotion] : ch.eliminatedCause === 'murder' ? 'اتقتل' : 'اتطرد'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{arch.labelAr}</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
