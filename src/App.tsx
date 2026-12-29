import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  FastForward,
  Globe,
  Home,
  Menu,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  Send,
  Settings,
  ShieldCheck,
  SkipForward,
  Skull,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AppScreen,
  CameraView,
  CharacterTemplate,
  DialogueEntry,
  DialogueStance,
  GameMode,
  GameSettings,
  MatchState,
  MatchSummaryRecord,
  Role,
} from './game/types';
import {
  applyVoteOutcome,
  buildDiscussionQueue,
  computeContextualReactions,
  createInitialMatch,
  getAliveCharacters,
  recordStatementMemory,
  resolveNightPhase,
  tallyVotes,
  validateNightAction,
} from './game/rules';
import {
  fetchHealth,
  requestAgentVote,
  requestKillerChat,
  requestNightAction,
  streamAgentDialogue,
  synthesizeVoice,
} from './game/apiClient';
import { audioPlayer } from './game/audioPlayer';
import { soundFx } from './game/soundFx';
import {
  loadCharacterPool,
  loadMatchHistory,
  loadSettings,
  saveCharacterPool,
  saveMatchHistory,
  saveSettings,
} from './game/storage';
import { TitleScreen } from './components/TitleScreen';
import { CircularTableStage } from './components/CircularTableStage';
import { ModeSelectModal } from './components/ModeSelectModal';
import { SettingsModal } from './components/SettingsModal';
import { CharacterManagerModal } from './components/CharacterManagerModal';
import { AboutModal, HistoryModal } from './components/HistoryAndAboutModals';

const PHASE_LABELS_EN: Record<string, string> = {
  role_reveal: 'Role Reveal',
  night_killer_chat: 'Night',
  night_actions: 'Night',
  morning_announcement: 'Dawn',
  discussion_1: 'Discussion I',
  discussion_2: 'Discussion II',
  voting: 'Secret Vote',
  revote: 'Tie Revote',
  vote_result: 'Vote Reveal',
  victory: 'Match Over',
};

function getQuickReplies(languageCode: string): string[] {
  switch (languageCode) {
    case 'ar-EG':
      return [
        'استنى بس، كلامك دلوقتي متناقض مع اللي قلته!',
        'خلينا نراجع مين صوّت ضد مين الجولة اللي فاتت.',
        'أنا بريء، ولسه مش مقتنع بالدفاع ده خالص.',
      ];
    case 'ar-SA':
      return [
        'لحظة، كلامك متناقض مع ردك الأول!',
        'خلونا نركز على اللي سكت وقت التصويت.',
        'أنا بريء، وهالاتهام ما له أي دليل.',
      ];
    case 'ar-JO':
      return [
        'يا زلمة حكيك هسا عكس اللي قلته قبل شوي!',
        'خلينا ننتبه لمين دافع عن مين بالجولة الماضية.',
        'أنا بريء، ومش مقتنع بهالحجة بالمرة.',
      ];
    case 'ar-LB':
      return [
        'لحظة شوي، عم تناقض حالك من أول الجولة!',
        'شوفوا مين عم يلف ويدور وقت التصويت.',
        'أنا بريء، وهالتهمة ما إلها أي أساس.',
      ];
    case 'ar-SY':
      return [
        'لك دقيقة، كلامك هلأ مو متل اللي قلته قبل!',
        'خلونا نشوف مين صوّت مع مين من البداية.',
        'أنا بريء، ودفاعك ما عم يقنعني أبداً.',
      ];
    case 'ar-KW':
      return [
        'يا معود كلامك متناقض مع كلامك قبل شوي!',
        'ركزوا على اللي ساكت ويبدّل رايه كل شوي.',
        'أنا بريء، عطنا الصج ولا تلف وتدور.',
      ];
    case 'ar-MA':
      return [
        'بلاتي، كلامك تبدّل دابا على الأول!',
        'شوفو شكون صوّت على شكون فالجولة اللي فاتت.',
        'أنا بريء، ما عندكم حتى دليل ضدي.',
      ];
    case 'ar-IQ':
      return [
        'لحظة، حجيك هذا عكس كلامك قبل شوية!',
        'خلي نشوف منو يصوّت ويا منو من البداية.',
        'أنا بريء، وهذا الاتهام ما بيه أي منطق.',
      ];
    case 'ar-PS':
      return [
        'استنى شوي، موقفك هلق عكس كلامك الأول!',
        'خلينا نراجع مين سكت لما انفتح التصويت.',
        'أنا بريء، وهالحجة مش داخلة عقلي.',
      ];
    case 'ar-DZ':
      return [
        'اصبر دقيقة، هضرتك تبدلت بين قبيل ودروك!',
        'شوفو شكون راه يتهرب من الجواب الصريح.',
        'أنا بريء، ما عندكم حتى حجة ضدي.',
      ];
    case 'ar-TN':
      return [
        'استنى شوية، كلامك توا مش كيف الأول بالكل!',
        'خلينا نثبتو شكون صوّت ضد شكون.',
        'أنا بريء، والدفاع متاعك مش مقنع.',
      ];
    case 'ar-AE':
      return [
        'لحظة، رمستك الحين غير عن اللي قلته قبل!',
        'خلونا ننتبه للي يغيّر رايه وقت التصويت.',
        'أنا بريء، وهالاتهام ما له دليل.',
      ];
    default:
      return [
        'استنى بس، كلامك متناقض مع اللي قلته قبل!',
        'خلينا نراجع مين صوّت ضد مين الجولة اللي فاتت.',
        'أنا بريء، ومش مقتنع بالدفاع ده.',
      ];
  }
}

export default function App() {
  const [screen, setScreen] = useState<AppScreen>('title');
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [characterPool, setCharacterPool] = useState<CharacterTemplate[]>(() => loadCharacterPool());
  const [history, setHistory] = useState<MatchSummaryRecord[]>(() => loadMatchHistory());
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(false);

  const [match, setMatch] = useState<MatchState | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraView, setCameraView] = useState<CameraView>('wide');
  const [manualCameraLock, setManualCameraLock] = useState<CameraView | null>(null);
  const [showRolesSpectator, setShowRolesSpectator] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTab, setMenuTab] = useState<'controls' | 'cast' | 'log'>('controls');
  const [speakingAmplitude, setSpeakingAmplitude] = useState(0);
  const [isGeneratingVoice, setIsGeneratingVoice] = useState(false);
  const [isStreamingText, setIsStreamingText] = useState(false);
  const [votedSeatIds, setVotedSeatIds] = useState<number[]>([]);
  const [votesRevealed, setVotesRevealed] = useState(false);

  // Human player UI states
  const [selectedTargetSeat, setSelectedTargetSeat] = useState<number | null>(null);
  const [humanInput, setHumanInput] = useState('');
  const [awaitingHumanPrompt, setAwaitingHumanPrompt] = useState<
    null | 'killer_target' | 'doctor_save' | 'detective_inspect' | 'discussion' | 'vote'
  >(null);

  // Refs for cancellation & async orchestration safety
  const matchRef = useRef<MatchState | null>(null);
  const settingsRef = useRef<GameSettings>(settings);
  const pausedRef = useRef<boolean>(false);
  const mutedRef = useRef<boolean>(false);
  const manualCamRef = useRef<CameraView | null>(null);
  const runTokenRef = useRef<number>(0);
  const humanResolverRef = useRef<((val: string | number) => void) | null>(null);
  const savedHistoryIdsRef = useRef<Set<string>>(new Set());

  matchRef.current = match;
  settingsRef.current = settings;
  pausedRef.current = isPaused;
  mutedRef.current = muted;
  manualCamRef.current = manualCameraLock;
  soundFx.muted = muted;

  const setSmartCamera = useCallback((next: CameraView) => {
    setCameraView(manualCamRef.current ?? next);
  }, []);

  useEffect(() => {
    if (
      screen === 'title' ||
      screen === 'mode_select' ||
      screen === 'settings' ||
      screen === 'characters' ||
      screen === 'history' ||
      screen === 'about'
    ) {
      document.body.dataset.state = 'title';
    } else if (screen === 'gameover') {
      document.body.dataset.state = 'gameover';
    } else if (isPaused || screen === 'paused') {
      document.body.dataset.state = 'paused';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [screen, isPaused]);

  const updateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const updatePool = useCallback((next: CharacterTemplate[]) => {
    setCharacterPool(next);
    saveCharacterPool(next);
  }, []);

  const commitMatch = useCallback((updater: (prev: MatchState) => MatchState) => {
    setMatch((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      matchRef.current = next;
      return next;
    });
  }, []);

  const wait = useCallback(async (ms: number, token: number) => {
    const scaled = Math.max(90, ms / (settingsRef.current.gameSpeed || 1));
    let elapsed = 0;
    const step = 80;
    while (elapsed < scaled) {
      if (runTokenRef.current !== token) return false;
      if (!pausedRef.current) {
        elapsed += step;
      }
      await new Promise((r) => setTimeout(r, step));
    }
    return runTokenRef.current === token;
  }, []);

  const waitForHuman = useCallback(
    (kind: NonNullable<typeof awaitingHumanPrompt>): Promise<string | number> => {
      setAwaitingHumanPrompt(kind);
      setSelectedTargetSeat(null);
      return new Promise((resolve) => {
        humanResolverRef.current = (val) => {
          setAwaitingHumanPrompt(null);
          humanResolverRef.current = null;
          resolve(val);
        };
      });
    },
    [],
  );

  const recordVictory = useCallback((finalMatch: MatchState) => {
    if (!finalMatch.winner || savedHistoryIdsRef.current.has(finalMatch.matchId)) return;
    savedHistoryIdsRef.current.add(finalMatch.matchId);
    const males = finalMatch.characters.filter((c) => c.gender === 'male').length;
    const females = finalMatch.characters.filter((c) => c.gender === 'female').length;
    const rec: MatchSummaryRecord = {
      id: finalMatch.matchId,
      playedAt: new Date().toISOString(),
      mode: finalMatch.mode,
      humanRole: finalMatch.humanRole ?? undefined,
      winner: finalMatch.winner,
      roundsPlayed: finalMatch.round,
      genderDistribution: { male: males, female: females },
      characters: finalMatch.characters.map((c) => ({
        name: c.nameEn,
        gender: c.gender,
        nationality: c.nationality,
        nativeLanguage: c.nativeLanguage,
        role: c.role,
        alive: c.alive,
        voiceModel: c.voiceModel,
        voiceName: c.voiceName,
        aiModel: c.aiModel,
      })),
      dialogueCount: finalMatch.dialogueLog.length,
      eliminatedOrder: finalMatch.characters
        .filter((c) => !c.alive && c.eliminatedRound && c.eliminatedCause)
        .sort((a, b) => (a.eliminatedRound ?? 0) - (b.eliminatedRound ?? 0))
        .map((c) => ({
          name: c.nameEn,
          role: c.role,
          cause: c.eliminatedCause!,
          round: c.eliminatedRound!,
        })),
    };
    setHistory((prev) => {
      const next = [rec, ...prev].slice(0, 30);
      saveMatchHistory(next);
      return next;
    });
  }, []);

  /**
   * Decoupled non-blocking audio playback & pacing for a completed dialogue bubble.
   * Text is already visible on screen before TTS is even invoked.
   */
  const playSpeechAudioAsync = useCallback(
    async (
      entry: DialogueEntry,
      speakerSeatId: number,
      token: number,
      earlyVoicePromise?: Promise<Awaited<ReturnType<typeof synthesizeVoice>>> | null,
    ) => {
      const curMatch = matchRef.current;
      if (!curMatch) return;
      const speaker = curMatch.characters[speakerSeatId];
      if (!speaker) return;

      let playedAudio = false;
      if (settingsRef.current.voiceEnabled && !mutedRef.current && !speaker.isHuman && entry.text.trim()) {
        setIsGeneratingVoice(true);
        const voiceRes = earlyVoicePromise
          ? await earlyVoicePromise
          : await synthesizeVoice({
              text: entry.text,
              modelId: speaker.voiceModel,
              fallbackModelId: settingsRef.current.fallbackVoiceModel,
              voiceName: speaker.voiceName,
              gender: speaker.gender,
              languageCode: speaker.languageCode,
              nativeLanguage: speaker.nativeLanguage,
              dialectHint: speaker.dialectHint,
              emotion: entry.speech.emotion,
              intensity: entry.speech.intensity,
              deliveryStyle: entry.speech.deliveryStyle,
              vocalTag: entry.speech.vocalTag,
            });
        setIsGeneratingVoice(false);

        if (runTokenRef.current !== token) return;

        if (voiceRes.ok && voiceRes.audioBase64) {
          commitMatch((prev) => ({
            ...prev,
            currentDialogue: prev.currentDialogue?.id === entry.id
              ? {
                  ...prev.currentDialogue,
                  audioModelUsed: voiceRes.modelUsed,
                  voiceUsed: voiceRes.voiceUsed,
                  audioFallback: false,
                }
              : prev.currentDialogue,
          }));
          playedAudio = await audioPlayer.playWavBase64(
            voiceRes.audioBase64,
            voiceRes.mimeType || 'audio/wav',
            {
              volume: settingsRef.current.masterVolume * speaker.volume,
              playbackRate: Math.max(
                0.85,
                Math.min(1.38, speaker.speakingSpeed * (settingsRef.current.gameSpeed >= 1.5 ? 1.15 : 1)),
              ),
              onAmplitude: (amp) => {
                if (settingsRef.current.lipSyncEnabled) setSpeakingAmplitude(amp);
              },
            },
          );
        }
      }

      if (!playedAudio && runTokenRef.current === token) {
        const estMs = Math.max(1900, Math.min(4400, entry.text.length * 56));
        const pulseTimer = setInterval(() => {
          if (settingsRef.current.lipSyncEnabled && !pausedRef.current) {
            setSpeakingAmplitude(0.28 + Math.random() * 0.42);
          }
        }, 120);
        await wait(estMs, token);
        clearInterval(pulseTimer);
      }

      setSpeakingAmplitude(0);
      setIsGeneratingVoice(false);
      commitMatch((prev) => ({
        ...prev,
        characters: prev.characters.map((c) => (c.seatId === speakerSeatId ? { ...c, isSpeaking: false } : c)),
      }));
    },
    [commitMatch, wait],
  );

  // Main sequential match loop driver
  const runMatchLoop = useCallback(
    async (token: number) => {
      while (runTokenRef.current === token) {
        const cur = matchRef.current;
        if (!cur || cur.winner) break;

        if (pausedRef.current) {
          await new Promise((r) => setTimeout(r, 140));
          continue;
        }

        if (cur.phase === 'role_reveal') {
          await new Promise((r) => setTimeout(r, 180));
          continue;
        }

        // --- NIGHT: FAST SILENT SETUP & KILLER CHOICE ---
        if (cur.phase === 'night_killer_chat') {
          soundFx.playNightFall();
          setSmartCamera('night');
          setVotedSeatIds([]);
          setVotesRevealed(false);

          const aliveKillers = cur.characters.filter((c) => c.alive && c.role === 'killer');
          const validVictims = cur.characters.filter((c) => c.alive && c.role !== 'killer').map((c) => c.seatId);
          let chosenVictim = validVictims[Math.floor(Math.random() * validVictims.length)] ?? 0;

          if (aliveKillers.length > 0 && validVictims.length > 0) {
            const showChat = cur.mode === 'spectator'
              ? settingsRef.current.showPrivateKillerChatInSpectator
              : cur.humanRole === 'killer';

            for (const killer of aliveKillers) {
              if (runTokenRef.current !== token) return;
              if (killer.isHuman) {
                const picked = await waitForHuman('killer_target');
                chosenVictim = Number(picked);
              } else {
                const kRes = await requestKillerChat(matchRef.current!, killer, settingsRef.current);
                if (runTokenRef.current !== token) return;
                chosenVictim = kRes.targetSeatId;
                const whisperEntry: DialogueEntry = {
                  id: `k_${Date.now()}_${killer.seatId}`,
                  round: cur.round,
                  phase: 'night_killer_chat',
                  speakerSeatId: killer.seatId,
                  speakerName: killer.name,
                  speakerGender: killer.gender,
                  text: kRes.message,
                  textDirection: killer.textDirection,
                  languageCode: killer.languageCode,
                  speech: {
                    emotion: kRes.emotion,
                    intensity: 0.7,
                    speed: killer.speakingSpeed,
                    deliveryStyle: 'hushed whisper',
                    vocalTag: 'none',
                  },
                  targetSeatId: chosenVictim,
                  isPrivate: true,
                  visibility: 'killers',
                  timestamp: Date.now(),
                };
                if (showChat) {
                  commitMatch((prev) => ({
                    ...prev,
                    activeSpeakerSeatId: killer.seatId,
                    currentDialogue: whisperEntry,
                    killerChatLog: [...prev.killerChatLog, whisperEntry],
                    characters: prev.characters.map((ch) =>
                      ch.seatId === killer.seatId ? { ...ch, isSpeaking: true, currentEmotion: kRes.emotion } : ch,
                    ),
                  }));
                  await wait(1450, token);
                  commitMatch((prev) => ({
                    ...prev,
                    characters: prev.characters.map((ch) =>
                      ch.seatId === killer.seatId ? { ...ch, isSpeaking: false } : ch,
                    ),
                  }));
                } else {
                  commitMatch((prev) => ({
                    ...prev,
                    killerChatLog: [...prev.killerChatLog, whisperEntry],
                  }));
                }
              }
            }
          }

          if (runTokenRef.current !== token) return;
          commitMatch((prev) => ({
            ...prev,
            nightActions: { ...prev.nightActions, killerTargetSeatId: chosenVictim },
            phase: 'night_actions',
            activeSpeakerSeatId: null,
            currentDialogue: null,
          }));
          continue;
        }

        // --- NIGHT: DOCTOR & DETECTIVE ACTIONS (PARALLEL FOR LOW LATENCY!) ---
        if (cur.phase === 'night_actions') {
          const doctor = cur.characters.find((c) => c.alive && c.role === 'doctor');
          const detective = cur.characters.find((c) => c.alive && c.role === 'detective');

          const docPromise = (async (): Promise<number | null> => {
            if (!doctor) return null;
            const validDoc = cur.characters
              .filter((c) => c.alive && validateNightAction(cur, doctor.seatId, c.seatId, settingsRef.current).valid)
              .map((c) => c.seatId);
            if (validDoc.length === 0) return null;
            if (doctor.isHuman) return Number(await waitForHuman('doctor_save'));
            return requestNightAction(cur, doctor, validDoc, settingsRef.current);
          })();

          const detPromise = (async (): Promise<number | null> => {
            if (!detective) return null;
            const validDet = cur.characters
              .filter((c) => c.alive && validateNightAction(cur, detective.seatId, c.seatId, settingsRef.current).valid)
              .map((c) => c.seatId);
            if (validDet.length === 0) return null;
            if (detective.isHuman) return Number(await waitForHuman('detective_inspect'));
            return requestNightAction(cur, detective, validDet, settingsRef.current);
          })();

          const [doctorTarget, detectiveTarget] = await Promise.all([docPromise, detPromise]);
          if (runTokenRef.current !== token) return;

          commitMatch((prev) => {
            const updated: MatchState = {
              ...prev,
              nightActions: {
                ...prev.nightActions,
                doctorTargetSeatId: doctorTarget,
                detectiveTargetSeatId: detectiveTarget,
              },
            };
            return resolveNightPhase(updated);
          });
          continue;
        }

        // --- MORNING ANNOUNCEMENT ---
        if (cur.phase === 'morning_announcement') {
          soundFx.playMorningBell();
          if (cur.lastNightReport?.killedSeatId !== null) {
            soundFx.playElimination();
            setSmartCamera('elimination');
          } else {
            setSmartCamera('wide');
          }
          await wait(2400, token);
          if (runTokenRef.current !== token) return;
          commitMatch((prev) => ({
            ...prev,
            phase: 'discussion_1',
            discussionQueue: buildDiscussionQueue(prev),
            currentDialogue: null,
            activeSpeakerSeatId: null,
          }));
          continue;
        }

        // --- DISCUSSION 1 & 2 (DECOUPLED STREAMING TEXT + ASYNC VOICE!) ---
        if (cur.phase === 'discussion_1' || cur.phase === 'discussion_2') {
          const queue = cur.discussionQueue;
          if (queue.length === 0) {
            commitMatch((prev) => {
              if (prev.phase === 'discussion_1' && settingsRef.current.discussionRounds >= 2) {
                return {
                  ...prev,
                  phase: 'discussion_2',
                  discussionQueue: buildDiscussionQueue(prev),
                  currentDialogue: null,
                  activeSpeakerSeatId: null,
                };
              }
              return {
                ...prev,
                phase: 'voting',
                votes: {},
                currentDialogue: null,
                activeSpeakerSeatId: null,
              };
            });
            continue;
          }

          const nextSeatId = queue[0];
          const speaker = cur.characters[nextSeatId];
          if (!speaker || !speaker.alive) {
            commitMatch((prev) => ({ ...prev, discussionQueue: prev.discussionQueue.slice(1) }));
            continue;
          }

          if (speaker.isHuman) {
            setSmartCamera('speaker');
            const text = String(await waitForHuman('discussion'));
            if (runTokenRef.current !== token) return;
            const humanEntry: DialogueEntry = {
              id: `h_${Date.now()}`,
              round: cur.round,
              phase: cur.phase,
              speakerSeatId: speaker.seatId,
              speakerName: speaker.name,
              speakerGender: speaker.gender,
              text,
              textDirection: speaker.textDirection,
              languageCode: speaker.languageCode,
              speech: {
                emotion: 'confident',
                intensity: 0.75,
                speed: 1,
                deliveryStyle: 'human player',
                vocalTag: 'none',
              },
              stance: 'observation',
              isPrivate: false,
              visibility: 'public',
              timestamp: Date.now(),
            };
            commitMatch((prev) => {
              const withEntry: MatchState = {
                ...prev,
                activeSpeakerSeatId: speaker.seatId,
                currentDialogue: humanEntry,
                dialogueLog: [...prev.dialogueLog, humanEntry],
                characters: prev.characters.map((ch) =>
                  ch.seatId === speaker.seatId ? { ...ch, isSpeaking: true, currentEmotion: 'confident' } : ch,
                ),
              };
              return recordStatementMemory(withEntry, humanEntry, { stance: 'observation' });
            });
            await wait(2400, token);
          } else {
            const entryId = `d_${Date.now()}_${speaker.seatId}`;
            const phaseLabel =
              cur.phase === 'discussion_1'
                ? 'Morning Discussion I (Detective opens if alive)'
                : 'Discussion II (Rebuttals, contradictions & voting lead-in)';

            // Immediately focus speaker & open empty streaming bubble shell!
            setSmartCamera('speaker');
            setIsStreamingText(true);

            const placeholderEntry: DialogueEntry = {
              id: entryId,
              round: cur.round,
              phase: cur.phase,
              speakerSeatId: speaker.seatId,
              speakerName: speaker.name,
              speakerGender: speaker.gender,
              text: '',
              textDirection: speaker.textDirection,
              languageCode: speaker.languageCode,
              speech: {
                emotion: 'calm',
                intensity: 0.65,
                speed: speaker.speakingSpeed,
                deliveryStyle: `${speaker.nativeLanguage} conversational`,
                vocalTag: 'none',
              },
              stance: 'observation',
              isPrivate: false,
              visibility: 'public',
              timestamp: Date.now(),
            };

            commitMatch((prev) => ({
              ...prev,
              activeSpeakerSeatId: speaker.seatId,
              currentDialogue: placeholderEntry,
              characters: prev.characters.map((ch) =>
                ch.seatId === speaker.seatId ? { ...ch, isSpeaking: true } : { ...ch, isSpeaking: false },
              ),
            }));

            let latestStance: DialogueStance = 'observation';
            let latestTarget: number | undefined = undefined;
            let latestEmotion = speaker.currentEmotion;
            let latestIntensity = 0.72;
            let latestVocalTag = 'none';
            let earlyVoiceTriggered = false;
            let earlyVoicePromise: Promise<Awaited<ReturnType<typeof synthesizeVoice>>> | null = null;

            const result = await streamAgentDialogue(cur, speaker, settingsRef.current, phaseLabel, {
              onMeta: (meta) => {
                if (runTokenRef.current !== token) return;
                latestStance = meta.stance;
                latestTarget = meta.targetSeatId;
                latestEmotion = meta.emotion;
                latestIntensity = meta.intensity;
                latestVocalTag = meta.vocalTag;

                const reactions = settingsRef.current.listeningReactionsEnabled
                  ? computeContextualReactions(matchRef.current!, speaker.seatId, meta.targetSeatId, meta.emotion)
                  : {};

                if (meta.stance === 'accuse' && meta.targetSeatId !== undefined) {
                  setSmartCamera('accusation');
                  soundFx.playAccusationSting();
                } else if (
                  (meta.stance === 'joke' || meta.emotion === 'surprised' || meta.emotion === 'laughing') &&
                  meta.targetSeatId !== undefined
                ) {
                  setSmartCamera('reaction');
                } else {
                  setSmartCamera('speaker');
                }

                commitMatch((prev) => ({
                  ...prev,
                  currentDialogue: prev.currentDialogue?.id === entryId
                    ? {
                        ...prev.currentDialogue,
                        targetSeatId: meta.targetSeatId,
                        stance: meta.stance,
                        reactions,
                        speech: {
                          ...prev.currentDialogue.speech,
                          emotion: meta.emotion,
                          intensity: meta.intensity,
                          vocalTag: meta.vocalTag,
                        },
                      }
                    : prev.currentDialogue,
                  characters: prev.characters.map((ch) => {
                    if (ch.seatId === speaker.seatId) {
                      return { ...ch, isSpeaking: true, currentEmotion: meta.emotion, emotionIntensity: meta.intensity };
                    }
                    const rx = reactions[ch.seatId];
                    if (rx && ch.alive) {
                      return { ...ch, isSpeaking: false, currentEmotion: rx, lastReaction: { emotion: rx, at: Date.now() } };
                    }
                    return ch;
                  }),
                }));
              },
              onTextDelta: (partialText) => {
                if (runTokenRef.current !== token) return;
                commitMatch((prev) => ({
                  ...prev,
                  currentDialogue: prev.currentDialogue?.id === entryId
                    ? { ...prev.currentDialogue, text: partialText }
                    : prev.currentDialogue,
                }));

                // Early async voice synthesis: start TTS on the first complete sentence/clause
                // so audio begins without waiting for the entire text stream to conclude.
                if (
                  !earlyVoiceTriggered &&
                  settingsRef.current.voiceEnabled &&
                  !mutedRef.current &&
                  partialText.length >= 22
                ) {
                  const sentenceEnd = partialText.match(/^(.*?[.!؟?])\s*/);
                  const clauseEnd = partialText.length >= 42 ? partialText.match(/^(.*?[،,])\s*/) : null;
                  const earlySnippet = (sentenceEnd?.[1] || clauseEnd?.[1] || '').trim();
                  if (earlySnippet.length >= 18) {
                    earlyVoiceTriggered = true;
                    setIsGeneratingVoice(true);
                    earlyVoicePromise = synthesizeVoice({
                      text: earlySnippet,
                      modelId: speaker.voiceModel,
                      fallbackModelId: settingsRef.current.fallbackVoiceModel,
                      voiceName: speaker.voiceName,
                      gender: speaker.gender,
                      languageCode: speaker.languageCode,
                      nativeLanguage: speaker.nativeLanguage,
                      dialectHint: speaker.dialectHint,
                      emotion: latestEmotion,
                      intensity: latestIntensity,
                      deliveryStyle: `${speaker.nativeLanguage} conversational`,
                      vocalTag: latestVocalTag,
                    });
                  }
                }
              },
            });

            setIsStreamingText(false);
            if (runTokenRef.current !== token) return;

            const finalEntry: DialogueEntry = {
              id: entryId,
              round: cur.round,
              phase: cur.phase,
              speakerSeatId: speaker.seatId,
              speakerName: speaker.name,
              speakerGender: speaker.gender,
              text: result.dialogue,
              textDirection: speaker.textDirection,
              languageCode: speaker.languageCode,
              speech: result.speech,
              stance: result.stance ?? latestStance,
              targetSeatId: result.targetSeatId ?? latestTarget,
              isPrivate: false,
              visibility: 'public',
              audioFallback: result.usedFallback,
              timestamp: Date.now(),
            };

            // Persist into every surviving player's two-layer memory & ownClaims!
            commitMatch((prev) => {
              const withLog: MatchState = {
                ...prev,
                currentDialogue: finalEntry,
                dialogueLog: [...prev.dialogueLog, finalEntry],
              };
              return recordStatementMemory(withLog, finalEntry, {
                stance: finalEntry.stance,
                theory: result.theory,
                suspicionShift: result.suspicionShift,
              });
            });

            // Await early voice promise if already kicked off, otherwise synthesize full text
            await playSpeechAudioAsync(finalEntry, speaker.seatId, token, earlyVoicePromise);
          }

          if (runTokenRef.current !== token) return;
          commitMatch((prev) => ({
            ...prev,
            discussionQueue: prev.discussionQueue.slice(1),
          }));
          await wait(220, token);
          continue;
        }

        // --- SECRET VOTING & REVOTE (NO LIVE COUNTS UNTIL ALL VOTES ARE IN!) ---
        if (cur.phase === 'voting' || cur.phase === 'revote') {
          setSmartCamera('voting');
          setVotesRevealed(false);
          setVotedSeatIds([]);
          const alive = getAliveCharacters(cur);
          const candidates =
            cur.phase === 'revote' && cur.revoteCandidates.length > 0
              ? cur.revoteCandidates
              : alive.map((c) => c.seatId);

          const collectedVotes: Record<number, number> = {};
          const castList: number[] = [];

          // Collect AI votes in parallel for snappy secret voting!
          const aiVoters = alive.filter((v) => !v.isHuman);
          const aiVotePromises = aiVoters.map(async (voter) => {
            const validChoices = candidates.filter((id) => id !== voter.seatId);
            if (validChoices.length === 0) return null;
            const res = await requestAgentVote(cur, voter, validChoices, settingsRef.current);
            return { voter, res };
          });

          const humanVoter = alive.find((v) => v.isHuman);
          if (humanVoter) {
            const target = Number(await waitForHuman('vote'));
            if (runTokenRef.current !== token) return;
            collectedVotes[humanVoter.seatId] = target;
            castList.push(humanVoter.seatId);
            setVotedSeatIds([...castList]);
            soundFx.playVoteTick();
          }

          const settled = await Promise.all(aiVotePromises);
          if (runTokenRef.current !== token) return;

          for (const item of settled) {
            if (!item) continue;
            collectedVotes[item.voter.seatId] = item.res.targetSeatId;
            castList.push(item.voter.seatId);
            setVotedSeatIds([...castList]);
            soundFx.playVoteTick();
            commitMatch((prev) => ({
              ...prev,
              characters: prev.characters.map((ch) =>
                ch.seatId === item.voter.seatId ? { ...ch, currentEmotion: item.res.emotion } : ch,
              ),
            }));
            await wait(160, token);
          }

          if (runTokenRef.current !== token) return;
          const outcome = tallyVotes(cur, collectedVotes, cur.phase === 'revote', settingsRef.current.tieBreakRule);
          setVotesRevealed(true);
          if (outcome.eliminatedSeatId !== null) soundFx.playElimination();
          commitMatch((prev) => ({
            ...applyVoteOutcome(prev, outcome),
            votes: collectedVotes,
            activeSpeakerSeatId: null,
            currentDialogue: null,
          }));
          continue;
        }

        // --- VOTE RESULT (SIMULTANEOUS REVEAL!) ---
        if (cur.phase === 'vote_result') {
          setVotesRevealed(true);
          setSmartCamera(cur.lastVoteOutcome?.eliminatedSeatId !== null ? 'elimination' : 'wide');
          await wait(3400, token);
          if (runTokenRef.current !== token) return;
          setVotesRevealed(false);
          setVotedSeatIds([]);
          commitMatch((prev) => ({
            ...prev,
            round: prev.round + 1,
            phase: 'night_killer_chat',
            votes: {},
            currentDialogue: null,
            activeSpeakerSeatId: null,
            nightActions: {
              killerProposals: {},
              killerTargetSeatId: null,
              doctorTargetSeatId: null,
              detectiveTargetSeatId: null,
              detectiveResult: null,
            },
          }));
          continue;
        }

        await new Promise((r) => setTimeout(r, 180));
      }

      const endMatch = matchRef.current;
      if (endMatch?.winner) {
        setSmartCamera('victory');
        soundFx.playVictory(endMatch.winner === 'civilians');
        recordVictory(endMatch);
        setScreen('gameover');
      }
    },
    [commitMatch, playSpeechAudioAsync, recordVictory, setSmartCamera, wait, waitForHuman],
  );

  // Start a new match
  const startNewMatch = useCallback(
    (mode: GameMode, humanRole?: Role) => {
      audioPlayer.stop();
      setIsPaused(false);
      setIsStreamingText(false);
      setIsGeneratingVoice(false);
      setMenuOpen(false);
      setVotedSeatIds([]);
      setVotesRevealed(false);
      setAwaitingHumanPrompt(null);
      setManualCameraLock(null);
      humanResolverRef.current = null;
      const newToken = ++runTokenRef.current;
      const fresh = createInitialMatch({
        mode,
        humanRole,
        pool: characterPool,
        settings: settingsRef.current,
      });
      matchRef.current = fresh;
      setMatch(fresh);
      setShowRolesSpectator(mode === 'spectator');
      setScreen('playing');
      setCameraView(mode === 'player' ? 'wide' : 'night');
      runMatchLoop(newToken);
    },
    [characterPool, runMatchLoop],
  );

  // Check health on mount + support ?autostart=1
  useEffect(() => {
    fetchHealth().then((h) => setGeminiConfigured(h.geminiConfigured));
    if (typeof window !== 'undefined' && window.location.search.includes('autostart=1')) {
      startNewMatch('spectator');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard shortcuts during play
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (screen !== 'playing' && screen !== 'paused') return;
      if (e.key === 'm' || e.key === 'M') {
        setMuted((prev) => {
          const next = !prev;
          if (next) audioPlayer.stop();
          return next;
        });
      } else if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        if (menuOpen) setMenuOpen(false);
        else setIsPaused((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, menuOpen]);

  const handleSkipPhase = () => {
    if (!match) return;
    audioPlayer.stop();
    setIsStreamingText(false);
    setMenuOpen(false);
    if (match.phase === 'discussion_1' || match.phase === 'discussion_2') {
      commitMatch((prev) => ({ ...prev, discussionQueue: [] }));
    } else if (match.phase === 'morning_announcement') {
      commitMatch((prev) => ({
        ...prev,
        phase: 'discussion_1',
        discussionQueue: buildDiscussionQueue(prev),
        currentDialogue: null,
      }));
    } else if (match.phase === 'vote_result') {
      setVotesRevealed(false);
      setVotedSeatIds([]);
      commitMatch((prev) => ({
        ...prev,
        round: prev.round + 1,
        phase: 'night_killer_chat',
        votes: {},
        currentDialogue: null,
      }));
    }
  };

  // Compute selectable seats for Human Player Mode
  const selectableSeatIds: number[] = [];
  if (match && awaitingHumanPrompt) {
    if (awaitingHumanPrompt === 'killer_target') {
      selectableSeatIds.push(...match.characters.filter((c) => c.alive && c.role !== 'killer').map((c) => c.seatId));
    } else if (awaitingHumanPrompt === 'doctor_save' && match.humanSeatId !== null) {
      selectableSeatIds.push(
        ...match.characters
          .filter((c) => c.alive && validateNightAction(match, match.humanSeatId!, c.seatId, settings).valid)
          .map((c) => c.seatId),
      );
    } else if (awaitingHumanPrompt === 'detective_inspect' && match.humanSeatId !== null) {
      selectableSeatIds.push(
        ...match.characters
          .filter((c) => c.alive && validateNightAction(match, match.humanSeatId!, c.seatId, settings).valid)
          .map((c) => c.seatId),
      );
    } else if (awaitingHumanPrompt === 'vote') {
      const cands =
        match.phase === 'revote' && match.revoteCandidates.length > 0
          ? match.revoteCandidates
          : match.characters.filter((c) => c.alive).map((c) => c.seatId);
      selectableSeatIds.push(...cands.filter((id) => id !== match.humanSeatId));
    }
  }

  const handleSeatClick = (seatId: number) => {
    setSelectedTargetSeat(seatId);
    if (
      awaitingHumanPrompt &&
      awaitingHumanPrompt !== 'discussion' &&
      selectableSeatIds.includes(seatId) &&
      humanResolverRef.current
    ) {
      soundFx.playClick();
      humanResolverRef.current(seatId);
    }
  };

  const handleHumanSpeakSubmit = (text: string) => {
    const clean = text.trim();
    if (!clean || !humanResolverRef.current) return;
    setHumanInput('');
    humanResolverRef.current(clean);
  };

  const returnToTitle = () => {
    runTokenRef.current++;
    audioPlayer.stop();
    setMatch(null);
    setMenuOpen(false);
    setIsPaused(false);
    setScreen('title');
  };

  const humanChar = match && match.humanSeatId !== null ? match.characters[match.humanSeatId] : null;
  const aliveCount = match ? getAliveCharacters(match).length : 0;
  const maleCount = match?.characters.filter((c) => c.gender === 'male').length ?? 0;
  const femaleCount = match?.characters.filter((c) => c.gender === 'female').length ?? 0;
  const elimOutcome = match?.phase === 'vote_result' ? match.lastVoteOutcome : null;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#070709] text-[#f4efe6]">
      {/* TITLE SCREEN */}
      {screen === 'title' && (
        <TitleScreen
          geminiConfigured={geminiConfigured}
          onPlayNow={() => setScreen('mode_select')}
          onOpenSettings={() => setScreen('settings')}
          onOpenCharacters={() => setScreen('characters')}
          onOpenHistory={() => setScreen('history')}
          onOpenAbout={() => setScreen('about')}
        />
      )}

      {/* ACTIVE GAME TABLE */}
      {(screen === 'playing' || screen === 'paused' || screen === 'gameover') && match && (
        <div className="relative h-full w-full overflow-hidden">
          <CircularTableStage
            match={match}
            settings={settings}
            cameraView={cameraView}
            speakingAmplitude={speakingAmplitude}
            selectableSeatIds={selectableSeatIds}
            selectedTargetSeatId={selectedTargetSeat}
            onSelectSeat={handleSeatClick}
            showRolesForAll={match.mode === 'spectator' ? showRolesSpectator : match.phase === 'victory'}
            subtitleText={match.currentDialogue?.text ?? null}
            subtitleEntry={match.currentDialogue}
            isStreamingText={isStreamingText}
            isGeneratingVoice={isGeneratingVoice}
            votedSeatIds={votedSeatIds}
            votesRevealed={votesRevealed}
          />

          {/* Minimal Decluttered Top Perimeter Bar (ONLY Pause, Mute, Menu!) */}
          <div className="pointer-events-none fixed inset-x-0 top-0 z-40 flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="pointer-events-auto rounded-lg border border-[#d4a359]/30 bg-[#0d0a0a]/85 px-3.5 py-1.5 shadow-lg">
              <p className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#e8b878]">
                <span>ROUND <span className="tabular-nums">{match.round}</span></span>
                <span aria-hidden="true" className="text-white/25">·</span>
                <span className="text-[#f4efe6]">{PHASE_LABELS_EN[match.phase]}</span>
                <span aria-hidden="true" className="text-white/25 hidden sm:inline">·</span>
                <span className="hidden sm:inline tabular-nums text-[#c2b39f]">{aliveCount}/8 Alive</span>
              </p>
            </div>

            <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-white/12 bg-[#0d0a0a]/88 p-1 shadow-lg">
              <button
                type="button"
                aria-label={isPaused ? 'Resume match' : 'Pause match'}
                onClick={() => setIsPaused((p) => !p)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#f4efe6] hover:bg-white/10 cursor-pointer"
                title={isPaused ? 'Resume (P)' : 'Pause (P)'}
              >
                {isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </button>
              <button
                type="button"
                aria-label="Toggle mute"
                onClick={() =>
                  setMuted((m) => {
                    if (!m) audioPlayer.stop();
                    return !m;
                  })
                }
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#d8cab4] hover:bg-white/10 cursor-pointer"
                title="Mute (M)"
              >
                {muted ? <VolumeX className="h-4 w-4 text-[#f87171]" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                aria-label="Open match menu"
                onClick={() => setMenuOpen((o) => !o)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold hover:bg-white/10 cursor-pointer ${
                  menuOpen ? 'text-[#e8b878] bg-white/10' : 'text-[#f4efe6]'
                }`}
                title="Menu"
              >
                <Menu className="h-4 w-4" />
                <span className="hidden sm:inline">Menu</span>
              </button>
            </div>
          </div>

          {/* Simultaneous Vote Reveal Banner */}
          {elimOutcome && (
            <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
              <div className="anim-fade-up max-w-lg rounded-xl border border-[#d4a359]/45 bg-[#100b0b]/94 px-5 py-3 text-center shadow-2xl">
                <p dir="rtl" className="font-arabic text-sm font-bold text-[#f4efe6]">
                  {elimOutcome.eliminatedSeatId !== null
                    ? `تم إقصاء ${match.characters[elimOutcome.eliminatedSeatId]?.name}!`
                    : elimOutcome.tiedSeatIds.length > 1
                      ? 'تعادل في التصويت — جولة إعادة.'
                      : 'لا يوجد إقصاء هذه الجولة.'}
                </p>
                <div dir="rtl" className="mt-1.5 flex flex-wrap justify-center gap-x-3 gap-y-0.5 font-arabic text-[11px] text-[#c2b39f]">
                  {Object.entries(elimOutcome.votes).map(([vId, tId]) => (
                    <span key={vId}>
                      {match.characters[Number(vId)]?.name} ← {match.characters[tId]?.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Human Action Prompt Bar (Player Mode) */}
          {awaitingHumanPrompt && (
            <div className="fixed inset-x-0 bottom-4 z-50 flex justify-center px-3 sm:px-4">
              {awaitingHumanPrompt === 'discussion' && humanChar ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleHumanSpeakSubmit(humanInput);
                  }}
                  className="flex w-full max-w-xl flex-col gap-2 rounded-xl border border-[#e8b878]/50 bg-[#120d0c]/95 p-3 shadow-2xl"
                >
                  <div className="flex flex-wrap gap-1.5">
                    {getQuickReplies(humanChar.languageCode).map((quick) => (
                      <button
                        key={quick}
                        type="button"
                        dir={humanChar.textDirection}
                        onClick={() => handleHumanSpeakSubmit(quick)}
                        className="rounded border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-[#e8d9c4] hover:bg-white/10 cursor-pointer"
                      >
                        {quick}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      dir="auto"
                      value={humanInput}
                      onChange={(e) => setHumanInput(e.target.value)}
                      placeholder={`تكلّم بـ ${humanChar.nativeLanguage}...`}
                      className="flex-1 rounded-md border border-white/15 bg-[#090707] px-3 py-2 font-arabic text-sm text-[#f4efe6] text-right focus:outline-none focus:border-[#e8b878]"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#b91c1c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#dc2626] cursor-pointer"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Speak</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="rounded-xl border border-[#dc2626]/60 bg-[#160b0c]/95 px-5 py-2.5 text-center shadow-2xl">
                  <p className="text-xs sm:text-sm font-semibold text-[#f4efe6]">
                    {awaitingHumanPrompt === 'killer_target' && 'Select a seat to eliminate tonight.'}
                    {awaitingHumanPrompt === 'doctor_save' && 'Select a seat to protect tonight.'}
                    {awaitingHumanPrompt === 'detective_inspect' && 'Select a seat to investigate tonight.'}
                    {awaitingHumanPrompt === 'vote' && 'Secret Vote — click the seat you want to eliminate.'}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Detective secret investigation toast */}
          {match.humanRole === 'detective' &&
            match.nightActions.detectiveResult &&
            match.phase === 'morning_announcement' && (
              <div className="fixed left-4 bottom-4 z-40 rounded-lg border border-blue-400/45 bg-[#0b1324]/92 px-4 py-2.5 text-xs shadow-xl">
                <p className="font-semibold text-blue-300">Private Investigation Result</p>
                <p className="mt-0.5 text-sm font-bold text-[#f4efe6]">
                  {match.nightActions.detectiveResult.targetName}:{' '}
                  <span className={match.nightActions.detectiveResult.isKiller ? 'text-[#f87171]' : 'text-emerald-400'}>
                    {match.nightActions.detectiveResult.isKiller ? 'KILLER!' : 'Innocent.'}
                  </span>
                </p>
              </div>
            )}

          {/* Role Reveal Overlay (Player Mode) */}
          {match.phase === 'role_reveal' && match.humanRole && humanChar && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4">
              <div className="anim-fade-up w-full max-w-md rounded-xl border border-[#d4a359]/50 bg-[#120d0c] p-8 text-center shadow-2xl">
                {match.humanRole === 'killer' && <Skull className="mx-auto h-12 w-12 text-[#dc2626]" />}
                {match.humanRole === 'doctor' && <ShieldCheck className="mx-auto h-12 w-12 text-emerald-400" />}
                {match.humanRole === 'detective' && <Eye className="mx-auto h-12 w-12 text-blue-400" />}
                {match.humanRole === 'civilian' && <MessageSquare className="mx-auto h-12 w-12 text-[#d4a359]" />}
                <p className="mt-4 text-xs tracking-widest text-[#d4a359]">YOUR SECRET ROLE</p>
                <h2 className="mt-1 font-display text-3xl font-bold text-[#f4efe6] capitalize">
                  {match.humanRole}
                </h2>
                <p dir="rtl" className="mt-2 inline-flex items-center gap-1.5 font-arabic text-xs text-[#c2b39f]">
                  <Globe className="h-3.5 w-3.5 text-[#d4a359]" />
                  <span>{humanChar.nationality} · {humanChar.nativeLanguage}</span>
                </p>
                {match.humanRole === 'killer' && (
                  <p dir="rtl" className="mt-2 font-arabic text-sm text-[#fca5a5]">
                    شريكك القاتل:{' '}
                    {match.characters.find((c) => c.role === 'killer' && !c.isHuman)?.name}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => commitMatch((prev) => ({ ...prev, phase: 'night_killer_chat' }))}
                  className="mt-7 w-full rounded-md bg-[#b91c1c] py-3 text-sm font-semibold text-white hover:bg-[#dc2626] cursor-pointer"
                >
                  Begin Night 1
                </button>
              </div>
            </div>
          )}

          {/* Consolidated Right Menu Drawer (Controls / Cast Roster / Transcript) */}
          {menuOpen && (
            <aside className="fixed right-0 top-14 bottom-0 z-50 flex w-80 max-w-[92vw] flex-col border-l border-[#d4a359]/25 bg-[#0e0a0a]/96 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <div className="flex gap-1">
                  {(['controls', 'cast', 'log'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setMenuTab(tab)}
                      className={`rounded px-2.5 py-1 text-xs font-semibold capitalize cursor-pointer ${
                        menuTab === tab ? 'bg-[#d4a359]/20 text-[#e8b878]' : 'text-[#a39684] hover:text-white'
                      }`}
                    >
                      {tab === 'log' ? `Log (${match.dialogueLog.length})` : tab}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setMenuOpen(false)}
                  className="rounded p-1 text-[#a39684] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="parlor-scroll flex-1 overflow-y-auto p-4 space-y-4">
                {menuTab === 'controls' && (
                  <div className="space-y-4 text-xs">
                    <div>
                      <p className="mb-2 flex items-center gap-1.5 font-semibold text-[#d4a359]">
                        <FastForward className="h-3.5 w-3.5" />
                        <span>Game Speed</span>
                      </p>
                      <div className="grid grid-cols-5 gap-1">
                        {([0.75, 1, 1.25, 1.5, 2] as GameSettings['gameSpeed'][]).map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            onClick={() => updateSettings({ ...settings, gameSpeed: sp })}
                            className={`rounded py-1.5 font-semibold tabular-nums cursor-pointer ${
                              settings.gameSpeed === sp
                                ? 'bg-[#b91c1c] text-white'
                                : 'bg-white/5 text-[#c2b39f] hover:bg-white/10'
                            }`}
                          >
                            {sp}x
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="mb-2 flex items-center gap-1.5 font-semibold text-[#d4a359]">
                        <Camera className="h-3.5 w-3.5" />
                        <span>Camera Mode</span>
                      </p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { id: null, label: 'Auto' },
                          { id: 'wide' as CameraView, label: 'Wide' },
                          { id: 'speaker' as CameraView, label: 'Speaker' },
                        ].map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => {
                              setManualCameraLock(opt.id);
                              if (opt.id) setCameraView(opt.id);
                            }}
                            className={`rounded py-1.5 font-medium cursor-pointer ${
                              manualCameraLock === opt.id
                                ? 'bg-[#d4a359] text-black font-semibold'
                                : 'bg-white/5 text-[#c2b39f] hover:bg-white/10'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {match.mode === 'spectator' && (
                      <div className="space-y-2 border-t border-white/10 pt-3">
                        <button
                          type="button"
                          onClick={() => setShowRolesSpectator((s) => !s)}
                          className="flex w-full items-center justify-between rounded-md bg-white/5 px-3 py-2 text-[#f4efe6] hover:bg-white/10 cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            {showRolesSpectator ? <Eye className="h-4 w-4 text-[#e8b878]" /> : <EyeOff className="h-4 w-4" />}
                            <span>Reveal Roles</span>
                          </span>
                          <span className="text-[11px] text-[#e8b878]">{showRolesSpectator ? 'On' : 'Off'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateSettings({
                              ...settings,
                              showPrivateKillerChatInSpectator: !settings.showPrivateKillerChatInSpectator,
                            })
                          }
                          className="flex w-full items-center justify-between rounded-md bg-white/5 px-3 py-2 text-[#f4efe6] hover:bg-white/10 cursor-pointer"
                        >
                          <span>Killer Whispers</span>
                          <span className="text-[11px] text-[#e8b878]">
                            {settings.showPrivateKillerChatInSpectator ? 'On' : 'Off'}
                          </span>
                        </button>
                      </div>
                    )}

                    <div className="space-y-2 border-t border-white/10 pt-3">
                      <button
                        type="button"
                        onClick={handleSkipPhase}
                        className="flex w-full items-center gap-2 rounded-md border border-white/12 px-3 py-2 text-[#f4efe6] hover:bg-white/10 cursor-pointer"
                      >
                        <SkipForward className="h-4 w-4 text-[#d4a359]" />
                        <span>Skip Current Phase</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setScreen('settings');
                        }}
                        className="flex w-full items-center gap-2 rounded-md border border-white/12 px-3 py-2 text-[#f4efe6] hover:bg-white/10 cursor-pointer"
                      >
                        <Settings className="h-4 w-4 text-[#d4a359]" />
                        <span>AI & Voice Settings</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => startNewMatch(match.mode, match.humanRole ?? undefined)}
                        className="flex w-full items-center gap-2 rounded-md border border-white/12 px-3 py-2 text-[#f4efe6] hover:bg-white/10 cursor-pointer"
                      >
                        <RotateCcw className="h-4 w-4 text-[#d4a359]" />
                        <span>Restart With New Cast</span>
                      </button>
                      <button
                        type="button"
                        onClick={returnToTitle}
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-[#c2b39f] hover:bg-white/5 hover:text-white cursor-pointer"
                      >
                        <Home className="h-4 w-4" />
                        <span>Return to Main Menu</span>
                      </button>
                    </div>
                  </div>
                )}

                {menuTab === 'cast' && (
                  <div className="space-y-2">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#d4a359]">
                      <Users className="h-3.5 w-3.5" />
                      <span>8 Arab Countries · {maleCount}M / {femaleCount}F</span>
                    </p>
                    {match.characters.map((ch) => {
                      const canSeeRole =
                        (match.mode === 'spectator' && showRolesSpectator) ||
                        ch.isHuman ||
                        match.phase === 'victory' ||
                        (match.humanRole === 'killer' && ch.role === 'killer');
                      return (
                        <div
                          key={ch.seatId}
                          className={`rounded-lg border border-white/10 bg-[#161212] p-2.5 text-xs ${
                            !ch.alive ? 'opacity-55' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span dir="rtl" className="font-arabic font-bold text-[#f4efe6]">{ch.name}</span>
                            {canSeeRole && (
                              <span className="capitalize text-[10px] font-semibold text-[#e8b878]">
                                {ch.role}
                              </span>
                            )}
                          </div>
                          <p dir="rtl" className="mt-0.5 font-arabic text-right text-[11px] text-[#c2b39f]">
                            {ch.nationality} · {ch.nativeLanguage}
                          </p>
                          <p className="mt-0.5 truncate text-[10px] text-[#8d8070]">
                            {ch.aiModel} · {ch.voiceName}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {menuTab === 'log' && (
                  <div className="space-y-2.5">
                    {((match.mode === 'spectator' && settings.showPrivateKillerChatInSpectator) ||
                      match.humanRole === 'killer') &&
                      match.killerChatLog.length > 0 && (
                        <div className="mb-2 space-y-1.5 border-b border-[#dc2626]/25 pb-2.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#f87171]">
                            Killer Whispers
                          </p>
                          {match.killerChatLog.map((k) => (
                            <div key={k.id} className="rounded bg-[#261113] px-2.5 py-2 text-xs">
                              <p className="font-semibold text-[#fca5a5]">{k.speakerName} · R{k.round}</p>
                              <p
                                dir={k.textDirection || 'ltr'}
                                className={`mt-0.5 text-[#f4efe6] ${k.textDirection === 'rtl' ? 'font-arabic text-right' : ''}`}
                              >
                                {k.text}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    {match.dialogueLog.length === 0 ? (
                      <p className="py-8 text-center text-xs text-[#9c8e7c]">Dialogue appears here as players speak.</p>
                    ) : (
                      match.dialogueLog.map((d) => (
                        <div key={d.id} className="rounded border border-white/8 bg-[#161212] px-3 py-2 text-xs">
                          <div className="flex items-center justify-between text-[10px] text-[#c2b39f]">
                            <span dir="rtl" className="font-arabic font-bold text-[#e8b878]">{d.speakerName}</span>
                            <span>R{d.round} · {d.stance || d.speech.emotion}</span>
                          </div>
                          <p
                            dir="rtl"
                            className="mt-1 font-arabic text-right leading-relaxed text-[#f4efe6]"
                          >
                            {d.text}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </aside>
          )}

          {/* Pause Overlay */}
          {isPaused && screen === 'playing' && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-4">
              <div className="w-full max-w-sm rounded-xl border border-[#d4a359]/45 bg-[#120d0c] p-7 text-center shadow-2xl">
                <h2 className="font-display text-2xl font-bold text-[#f4efe6]">Paused</h2>
                <p className="mt-1 text-xs text-[#b8a995]">Round {match.round} · {PHASE_LABELS_EN[match.phase]}</p>
                <div className="mt-6 flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsPaused(false)}
                    className="rounded-md bg-[#b91c1c] py-2.5 text-sm font-semibold text-white hover:bg-[#dc2626] cursor-pointer"
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => startNewMatch(match.mode, match.humanRole ?? undefined)}
                    className="rounded-md border border-white/15 py-2.5 text-sm font-medium text-[#f4efe6] hover:bg-white/5 cursor-pointer"
                  >
                    Restart New Cast
                  </button>
                  <button
                    type="button"
                    onClick={returnToTitle}
                    className="rounded-md py-2 text-sm text-[#c2b39f] hover:text-white cursor-pointer"
                  >
                    Return to Title
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Victory / Game Over Modal */}
          {screen === 'gameover' && match.winner && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4">
              <div className="anim-fade-up w-full max-w-2xl rounded-xl border border-[#d4a359]/50 bg-[#110d0c] p-6 sm:p-7 text-center shadow-2xl">
                <Trophy
                  className="mx-auto h-12 w-12"
                  style={{ color: match.winner === 'civilians' ? '#10b981' : '#dc2626' }}
                />
                <h2 className="mt-3 font-display text-3xl font-bold text-[#f4efe6]">
                  {match.winner === 'civilians' ? 'Civilians Win' : 'Killers Win'}
                </h2>
                <p className="mt-1.5 text-sm text-[#e8b878]">{match.winReasonEn}</p>

                <div className="mt-5 grid grid-cols-3 gap-3 rounded-lg border border-white/10 bg-[#171313] p-3.5 text-center">
                  <div>
                    <p className="text-[11px] text-[#a39684]">Rounds</p>
                    <p className="text-xl font-bold tabular-nums text-[#f4efe6]">{match.round}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#a39684]">Cast Mix</p>
                    <p className="text-xl font-bold tabular-nums text-[#f4efe6]">
                      {maleCount}M / {femaleCount}F
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#a39684]">Statements</p>
                    <p className="text-xl font-bold tabular-nums text-[#f4efe6]">
                      {match.dialogueLog.length}
                    </p>
                  </div>
                </div>

                {/* Role & nationality reveal grid */}
                <div className="mt-4 grid grid-cols-2 gap-2 text-right text-xs sm:grid-cols-4">
                  {match.characters.map((ch) => (
                    <div
                      key={ch.seatId}
                      dir="rtl"
                      className="rounded-md border border-white/10 bg-[#161212] px-2.5 py-2"
                    >
                      <p className="font-arabic font-bold text-[#f4efe6] truncate">{ch.name}</p>
                      <p className="capitalize text-[11px] text-[#e8b878]">{ch.role}</p>
                      <p className="font-arabic truncate text-[10px] text-[#9c8e7c]">
                        {ch.nationality} · {ch.alive ? 'ناجٍ' : 'خارج اللعبة'}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    data-start="true"
                    onClick={() => startNewMatch(match.mode, match.humanRole ?? undefined)}
                    className="inline-flex items-center gap-2 rounded-md bg-[#b91c1c] px-7 py-2.5 text-sm font-semibold text-white hover:bg-[#dc2626] cursor-pointer"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Play Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={returnToTitle}
                    className="rounded-md border border-white/15 px-6 py-2.5 text-sm font-medium text-[#f4efe6] hover:bg-white/5 cursor-pointer"
                  >
                    Main Menu
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODALS */}
      {screen === 'mode_select' && (
        <ModeSelectModal
          onStartMatch={(mode, role) => startNewMatch(mode, role)}
          onClose={() => setScreen('title')}
        />
      )}
      {screen === 'settings' && (
        <SettingsModal
          settings={settings}
          onUpdate={updateSettings}
          onClose={() => setScreen(match ? 'playing' : 'title')}
        />
      )}
      {screen === 'characters' && (
        <CharacterManagerModal
          pool={characterPool}
          onUpdatePool={updatePool}
          onClose={() => setScreen('title')}
        />
      )}
      {screen === 'history' && (
        <HistoryModal
          records={history}
          onClear={() => {
            setHistory([]);
            saveMatchHistory([]);
          }}
          onClose={() => setScreen('title')}
        />
      )}
      {screen === 'about' && <AboutModal onClose={() => setScreen('title')} />}
    </div>
  );
}
