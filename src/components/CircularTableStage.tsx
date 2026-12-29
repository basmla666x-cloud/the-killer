import React, { useEffect, useState } from 'react';
import {
  CameraView,
  DialogueEntry,
  GameSettings,
  MatchCharacter,
  MatchState,
} from '../game/types';
import { CharacterAvatar } from './CharacterAvatar';
import { Check, Eye, HeartHandshake, Skull, Volume2 } from 'lucide-react';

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
  isStreamingText?: boolean;
  isGeneratingVoice?: boolean;
  votedSeatIds?: number[];
  votesRevealed?: boolean;
}

const ROLE_COLORS: Record<string, string> = {
  killer: '#ef4444',
  doctor: '#10b981',
  detective: '#60a5fa',
  civilian: '#d4a359',
};

const ROLE_SHORT_EN: Record<string, string> = {
  killer: 'Killer',
  doctor: 'Doctor',
  detective: 'Detective',
  civilian: 'Civilian',
};

// Desktop elliptical coordinates around circular table (percentage of stage)
const SEAT_POSITIONS_DESKTOP = [
  { x: 50, y: 83 }, // 0: bottom center (human seat in player mode)
  { x: 24, y: 74 }, // 1: bottom-left
  { x: 11, y: 49 }, // 2: mid-left
  { x: 24, y: 21 }, // 3: top-left
  { x: 50, y: 13 }, // 4: top center
  { x: 76, y: 21 }, // 5: top-right
  { x: 89, y: 49 }, // 6: mid-right
  { x: 76, y: 74 }, // 7: bottom-right
];

// Compact mobile/narrow coordinates keeping all 8 seats legible with zero horizontal overflow
const SEAT_POSITIONS_COMPACT = [
  { x: 50, y: 86 }, // 0: bottom center
  { x: 19, y: 74 }, // 1: bottom-left
  { x: 12, y: 50 }, // 2: mid-left
  { x: 20, y: 24 }, // 3: top-left
  { x: 50, y: 14 }, // 4: top center
  { x: 80, y: 24 }, // 5: top-right
  { x: 88, y: 50 }, // 6: mid-right
  { x: 81, y: 74 }, // 7: bottom-right
];

// Compute compact contextual bubble placement anchored inward near the speaking seat
function getBubbleAnchorStyle(seatId: number, isCompact: boolean): {
  style: React.CSSProperties;
  tailSide: 'top' | 'bottom' | 'left' | 'right';
} {
  if (isCompact) {
    // Keep bubble comfortably inside narrow screens over the open table area
    if (seatId === 0 || seatId === 1 || seatId === 7) {
      return {
        style: { left: '50%', bottom: '32%', transform: 'translateX(-50%)' },
        tailSide: 'bottom',
      };
    }
    if (seatId === 4 || seatId === 3 || seatId === 5) {
      return {
        style: { left: '50%', top: '32%', transform: 'translateX(-50%)' },
        tailSide: 'top',
      };
    }
    return {
      style: { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' },
      tailSide: seatId === 2 ? 'left' : 'right',
    };
  }

  switch (seatId) {
    case 0: // bottom center -> float just above speaker
      return { style: { left: '50%', bottom: '29%', transform: 'translateX(-50%)' }, tailSide: 'bottom' };
    case 1: // bottom-left -> inward up-right
      return { style: { left: '29%', bottom: '32%' }, tailSide: 'bottom' };
    case 2: // mid-left -> immediately right of seat
      return { style: { left: '19.5%', top: '47%', transform: 'translateY(-50%)' }, tailSide: 'left' };
    case 3: // top-left -> inward down-right
      return { style: { left: '29%', top: '27%' }, tailSide: 'top' };
    case 4: // top center -> just below speaker
      return { style: { left: '50%', top: '25%', transform: 'translateX(-50%)' }, tailSide: 'top' };
    case 5: // top-right -> inward down-left
      return { style: { right: '29%', top: '27%' }, tailSide: 'top' };
    case 6: // mid-right -> immediately left of seat
      return { style: { right: '19.5%', top: '47%', transform: 'translateY(-50%)' }, tailSide: 'right' };
    case 7: // bottom-right -> inward up-left
    default:
      return { style: { right: '29%', bottom: '32%' }, tailSide: 'bottom' };
  }
}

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
  isStreamingText = false,
  isGeneratingVoice = false,
  votedSeatIds = [],
  votesRevealed = false,
}) => {
  const [isCompact, setIsCompact] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 720 : false,
  );

  useEffect(() => {
    const onResize = () => setIsCompact(window.innerWidth < 720);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const seats = isCompact ? SEAT_POSITIONS_COMPACT : SEAT_POSITIONS_DESKTOP;
  const isNight = match.phase === 'night_killer_chat' || match.phase === 'night_actions';
  const isVotingSecret = (match.phase === 'voting' || match.phase === 'revote') && !votesRevealed;
  const isVoteReveal = match.phase === 'vote_result' || votesRevealed;
  const isVictory = match.phase === 'victory';
  const activeSeat = match.activeSpeakerSeatId;
  const activePos = activeSeat !== null ? seats[activeSeat] : null;
  const targetSeat = subtitleEntry?.targetSeatId;
  const targetPos = targetSeat !== undefined && targetSeat >= 0 ? seats[targetSeat] : null;

  // Smart event-driven cinematic camera compositions
  let stageTransform = 'scale(1) translate3d(0, 0, 0)';
  if (settings.cameraMovementEnabled && !isCompact) {
    if (cameraView === 'speaker' && activePos) {
      const tx = (50 - activePos.x) * 0.14;
      const ty = (50 - activePos.y) * 0.1;
      stageTransform = `scale(1.06) translate3d(${tx}%, ${ty}%, 0)`;
    } else if (cameraView === 'accusation' && activePos && targetPos) {
      const midX = (activePos.x + targetPos.x) / 2;
      const midY = (activePos.y + targetPos.y) / 2;
      stageTransform = `scale(1.08) translate3d(${(50 - midX) * 0.16}%, ${(50 - midY) * 0.12}%, 0)`;
    } else if (cameraView === 'reaction' && targetPos) {
      stageTransform = `scale(1.07) translate3d(${(50 - targetPos.x) * 0.16}%, ${(50 - targetPos.y) * 0.11}%, 0)`;
    } else if (cameraView === 'closeup' && activePos) {
      stageTransform = `scale(1.11) translate3d(${(50 - activePos.x) * 0.22}%, ${(50 - activePos.y) * 0.15}%, 0)`;
    } else if (cameraView === 'elimination') {
      const elimId = match.lastVoteOutcome?.eliminatedSeatId ?? match.lastNightReport?.killedSeatId;
      const elimPos = elimId !== null && elimId !== undefined ? seats[elimId] : null;
      if (elimPos) {
        stageTransform = `scale(1.08) translate3d(${(50 - elimPos.x) * 0.16}%, ${(50 - elimPos.y) * 0.11}%, 0)`;
      }
    } else if (cameraView === 'night') {
      stageTransform = 'scale(1.02) translate3d(0, 0.5%, 0)';
    } else if (cameraView === 'victory') {
      stageTransform = 'scale(1.03) translate3d(0, 0, 0)';
    }
  }

  // Vote counts computed ONLY for reveal phase (strict secret voting!)
  const revealedVoteCounts: Record<number, number> = {};
  if (isVoteReveal) {
    const src = match.lastVoteOutcome?.tally;
    if (src) {
      for (const [seatStr, count] of Object.entries(src)) {
        revealedVoteCounts[Number(seatStr)] = count;
      }
    } else {
      for (const target of Object.values(match.votes)) {
        revealedVoteCounts[target] = (revealedVoteCounts[target] ?? 0) + 1;
      }
    }
  }

  const bubbleSeat = subtitleEntry ? subtitleEntry.speakerSeatId : activeSeat;
  const bubbleAnchor =
    bubbleSeat !== null && bubbleSeat >= 0 ? getBubbleAnchorStyle(bubbleSeat, isCompact) : null;
  const showSpeechBubble = Boolean(subtitleText && subtitleEntry && bubbleAnchor);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#070709]">
      {/* Atmospheric Room Backdrop */}
      <img
        src="/src/assets/images/room_backdrop_1798509475130.jpg"
        alt="Dark mystery parlor interior"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55 transition-all duration-1000"
        style={{
          filter: isNight ? 'brightness(0.4) contrast(1.15)' : isVotingSecret ? 'brightness(0.66)' : 'brightness(0.86)',
        }}
      />

      {/* Dynamic Phase Lighting Scrim */}
      <div
        className="pointer-events-none absolute inset-0 transition-all duration-1000"
        style={{
          background: isNight
            ? 'radial-gradient(circle at 50% 48%, rgba(185,28,28,0.22) 0%, rgba(7,7,9,0.78) 65%, rgba(4,4,6,0.95) 100%)'
            : isVotingSecret
              ? 'radial-gradient(circle at 50% 48%, rgba(220,38,38,0.14) 0%, rgba(10,8,9,0.58) 62%, rgba(5,5,7,0.88) 100%)'
              : isVictory
                ? 'radial-gradient(circle at 50% 45%, rgba(232,184,120,0.26) 0%, rgba(14,10,8,0.52) 60%, rgba(5,5,7,0.88) 100%)'
                : 'radial-gradient(circle at 50% 46%, rgba(232,184,120,0.16) 0%, rgba(12,10,9,0.52) 60%, rgba(5,5,7,0.86) 100%)',
        }}
      />

      {/* Subtle Ambient Dust */}
      {settings.visualEffectsEnabled && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {Array.from({ length: 10 }).map((_, i) => (
            <span
              key={i}
              className="absolute h-1 w-1 rounded-full bg-[#e8b878]/45"
              style={{
                left: `${12 + ((i * 21) % 76)}%`,
                top: `${16 + ((i * 29) % 68)}%`,
                animation: `dustDrift ${6.5 + (i % 4) * 2}s linear ${i * 0.6}s infinite`,
              }}
            />
          ))}
        </div>
      )}

      {/* Camera-controlled Stage */}
      <div
        className="relative mx-auto flex h-full w-full max-w-[1220px] items-center justify-center transition-transform duration-700 ease-out"
        style={{ transform: stageTransform }}
      >
        {/* Clean, Unobstructed Circular Mahogany & Crimson Table Centerpiece */}
        <div
          className="relative aspect-square w-[64vw] max-w-[500px] min-w-[230px] sm:h-[58%] sm:w-auto sm:min-h-[300px]"
          style={{ perspective: '900px' }}
        >
          <div
            className="absolute inset-0 overflow-hidden rounded-full border-2 border-[#d4a359]/45 shadow-[0_36px_96px_rgba(0,0,0,0.92),inset_0_0_40px_rgba(0,0,0,0.75)]"
            style={{
              background: '#1c120d',
              transform: 'rotateX(12deg) scale(1.06)',
            }}
          >
            <img
              src="/src/assets/images/table_surface_1798509474405.jpg"
              alt="Circular mahogany deduction table with brass compass rose"
              referrerPolicy="no-referrer"
              className="h-full w-full scale-[1.18] object-cover object-center transition-all duration-1000"
              style={{
                filter: isNight ? 'brightness(0.55) saturate(1.15)' : 'brightness(0.96)',
              }}
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: isNight
                  ? 'radial-gradient(circle at 50% 48%, rgba(220,38,38,0.18), transparent 62%)'
                  : 'radial-gradient(circle at 50% 48%, rgba(232,184,120,0.16), transparent 62%)',
              }}
            />
          </div>

          {/* Minimal Center Cue ONLY during Night / Morning Announcement (never blocks table during talks!) */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
            {isNight && !showSpeechBubble && (
              <div className="anim-fade-up rounded-md border border-[#dc2626]/35 bg-[#0c0708]/78 px-4 py-2 shadow-lg">
                <p className="text-xs font-semibold tracking-wider text-[#fca5a5] uppercase">
                  {match.phase === 'night_killer_chat' ? 'Night · Plotting' : 'Night · Secret Actions'}
                </p>
              </div>
            )}

            {match.phase === 'morning_announcement' && match.lastNightReport && !showSpeechBubble && (
              <div className="anim-fade-up max-w-[260px] rounded-lg border border-[#d4a359]/40 bg-[#100c0b]/88 px-4 py-3 shadow-xl">
                <div className="mb-1 flex items-center justify-center gap-1.5 text-[11px] font-semibold text-[#e8b878]">
                  {match.lastNightReport.savedSeatId !== null ? (
                    <HeartHandshake className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Skull className="h-3.5 w-3.5 text-[#ef4444]" />
                  )}
                  <span>Round {match.round} Dawn</span>
                </div>
                <p className="text-xs font-medium leading-relaxed text-[#f4efe6]">
                  {match.lastNightReport.textEn}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* 8 Multicultural Characters Seated Around the Table — NAME ONLY below portrait */}
        {match.characters.map((ch: MatchCharacter) => {
          const pos = seats[ch.seatId];
          const isSpeaker = activeSeat === ch.seatId;
          const isTargetable = selectableSeatIds.includes(ch.seatId);
          const isSelected = selectedTargetSeatId === ch.seatId;
          const isAccused = subtitleEntry?.targetSeatId === ch.seatId && activeSeat !== ch.seatId;
          const hasVoted = isVotingSecret && votedSeatIds.includes(ch.seatId);
          const showRole =
            showRolesForAll ||
            ch.isHuman ||
            match.phase === 'victory' ||
            (match.humanRole === 'killer' && ch.role === 'killer');

          // Natural gaze tracking toward the active speaker
          const gazeX = activePos && !isSpeaker ? Math.max(-1, Math.min(1, (activePos.x - pos.x) / 36)) : 0;
          const gazeY = activePos && !isSpeaker ? Math.max(-1, Math.min(1, (activePos.y - pos.y) / 36)) : 0;

          const revealedCount = revealedVoteCounts[ch.seatId] ?? 0;
          const baseSize = isCompact ? 58 : 80;
          const avatarSize = isSpeaker ? (isCompact ? 66 : 92) : baseSize;

          return (
            <button
              key={ch.seatId}
              type="button"
              disabled={!isTargetable}
              onClick={() => isTargetable && onSelectSeat?.(ch.seatId)}
              aria-label={`${ch.nameEn}${showRole ? ` — ${ROLE_SHORT_EN[ch.role]}` : ''}${!ch.alive ? ' (eliminated)' : ''}${isTargetable ? ' — select' : ''}`}
              style={{
                left: `${pos.x}%`,
                top: `${pos.y}%`,
                transform: 'translate(-50%, -50%)',
              }}
              className={`group absolute flex flex-col items-center transition-all duration-300 focus-visible:outline-2 focus-visible:outline-[#e8b878] ${
                isTargetable ? 'cursor-pointer z-30' : 'cursor-default z-20'
              } ${isSpeaker ? 'z-40 scale-105' : ''} ${!ch.alive ? 'opacity-70 grayscale-[0.65]' : ''}`}
            >
              {/* Soft spotlight halo */}
              <div
                className="relative flex items-center justify-center rounded-full p-0.5 transition-all duration-300"
                style={{
                  background: isSpeaker
                    ? 'radial-gradient(circle, rgba(232,184,120,0.48) 0%, transparent 72%)'
                    : isSelected
                      ? 'radial-gradient(circle, rgba(220,38,38,0.62) 0%, transparent 72%)'
                      : isTargetable
                        ? 'radial-gradient(circle, rgba(212,163,89,0.28) 0%, transparent 72%)'
                        : isAccused
                          ? 'radial-gradient(circle, rgba(185,28,28,0.38) 0%, transparent 72%)'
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
                  size={avatarSize}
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
                  name={ch.nameEn}
                />

                {/* Secret vote locked indicator (NO live count!) */}
                {hasVoted && (
                  <span
                    title="Vote cast (hidden until reveal)"
                    className="absolute -top-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-[#e8b878]/70 bg-[#1c1410] text-[#e8b878] shadow"
                  >
                    <Check className="h-3 w-3" />
                  </span>
                )}

                {/* Revealed vote tally ONLY during vote_result */}
                {isVoteReveal && revealedCount > 0 && (
                  <span className="anim-fade-up absolute -top-1 -right-1 flex h-6 min-w-6 items-center justify-center rounded-full border border-[#f4efe6]/45 bg-[#b91c1c] px-1.5 text-xs font-bold text-white shadow tabular-nums">
                    {revealedCount}
                  </span>
                )}

                {/* Detective inspected marker (private to Detective or Spectator) */}
                {match.nightActions.detectiveResult?.targetSeatId === ch.seatId &&
                  (match.mode === 'spectator' || match.humanRole === 'detective') && (
                    <span
                      title="Investigated"
                      className="absolute -top-0.5 -left-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-blue-300/60 bg-[#1e3a8a] text-white"
                    >
                      <Eye className="h-3 w-3" />
                    </span>
                  )}

                {/* Subtle eliminated cross */}
                {!ch.alive && (
                  <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-white/20 bg-[#170909] text-[#ef4444]">
                    <Skull className="h-3 w-3" />
                  </span>
                )}
              </div>

              {/* Clean NAME-ONLY Plate (no personality, no emotion, no nationality text!) */}
              <div
                className={`mt-1 flex items-center gap-1.5 rounded px-2 py-0.5 transition-colors ${
                  isSpeaker
                    ? 'border border-[#e8b878]/70 bg-[#1a1310]/95'
                    : isTargetable
                      ? 'border border-[#d4a359]/55 bg-[#120e0e]/92 group-hover:border-[#dc2626]'
                      : 'border border-white/10 bg-[#0b0909]/82'
                }`}
              >
                {showRole && (
                  <span
                    title={ROLE_SHORT_EN[ch.role]}
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: ROLE_COLORS[ch.role] }}
                  />
                )}
                <span
                  dir={ch.textDirection || 'ltr'}
                  className={`whitespace-nowrap text-[11px] sm:text-xs font-semibold text-[#f4efe6] ${
                    ch.textDirection === 'rtl' ? 'font-arabic' : 'font-sans'
                  }`}
                >
                  {ch.name}
                </span>
              </div>
            </button>
          );
        })}

        {/* Small, Elegant Contextual Speech Bubble Anchored Near the Speaker */}
        {showSpeechBubble && subtitleEntry && bubbleAnchor && (
          <div
            key={subtitleEntry.id}
            style={bubbleAnchor.style}
            className={`pointer-events-none absolute z-50 ${
              isCompact ? 'w-[80vw] max-w-[270px]' : 'w-auto max-w-[275px] min-w-[175px]'
            }`}
          >
            <div
              className={`anim-fade-up relative rounded-xl border px-3.5 py-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.85)] ${
                subtitleEntry.isPrivate
                  ? 'border-[#dc2626]/65 bg-[#160a0c]/95'
                  : 'border-[#d4a359]/58 bg-[#0e0b0a]/95'
              }`}
            >
              {/* Tiny header: speaker name + audio icon */}
              <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold tracking-wide text-[#e8b878]">
                <span
                  dir={subtitleEntry.textDirection || 'ltr'}
                  className={subtitleEntry.textDirection === 'rtl' ? 'font-arabic' : 'font-sans'}
                >
                  {subtitleEntry.speakerName}
                  {subtitleEntry.isPrivate ? ' · Whisper' : ''}
                </span>
                {(isGeneratingVoice || speakingAmplitude > 0.05) && (
                  <Volume2
                    className={`h-3 w-3 shrink-0 ${
                      isGeneratingVoice ? 'text-[#c2b39f] animate-pulse' : 'text-[#e8b878]'
                    }`}
                  />
                )}
              </div>

              {/* Progressive streaming spoken text in speaker's native direction */}
              <p
                dir={subtitleEntry.textDirection || 'ltr'}
                className={`text-[13px] leading-snug text-[#f4efe6] ${
                  subtitleEntry.textDirection === 'rtl' ? 'font-arabic text-right' : 'font-sans text-left'
                }`}
              >
                {subtitleText}
                {isStreamingText && (
                  <span className="ml-1 inline-block h-2 w-2 rounded-full bg-[#e8b878] align-middle animate-pulse" />
                )}
              </p>

              {/* Subtle pointer tail */}
              {bubbleAnchor.tailSide === 'bottom' && (
                <span
                  className={`absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-r border-b ${
                    subtitleEntry.isPrivate
                      ? 'border-[#dc2626]/60 bg-[#160a0c]'
                      : 'border-[#d4a359]/55 bg-[#0e0b0a]'
                  }`}
                />
              )}
              {bubbleAnchor.tailSide === 'top' && (
                <span
                  className={`absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-l border-t ${
                    subtitleEntry.isPrivate
                      ? 'border-[#dc2626]/60 bg-[#160a0c]'
                      : 'border-[#d4a359]/55 bg-[#0e0b0a]'
                  }`}
                />
              )}
              {bubbleAnchor.tailSide === 'left' && (
                <span
                  className={`absolute top-1/2 -left-1.5 h-3 w-3 -translate-y-1/2 rotate-45 border-l border-b ${
                    subtitleEntry.isPrivate
                      ? 'border-[#dc2626]/60 bg-[#160a0c]'
                      : 'border-[#d4a359]/55 bg-[#0e0b0a]'
                  }`}
                />
              )}
              {bubbleAnchor.tailSide === 'right' && (
                <span
                  className={`absolute top-1/2 -right-1.5 h-3 w-3 -translate-y-1/2 rotate-45 border-r border-t ${
                    subtitleEntry.isPrivate
                      ? 'border-[#dc2626]/60 bg-[#160a0c]'
                      : 'border-[#d4a359]/55 bg-[#0e0b0a]'
                  }`}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
