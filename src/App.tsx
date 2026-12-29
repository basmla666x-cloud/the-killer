import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  FastForward,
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
  Volume2,
  VolumeX,
  X,
  Home,
} from 'lucide-react';
import {
  AppScreen,
  CameraView,
  CharacterTemplate,
  DialogueEntry,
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
  resolveNightPhase,
  tallyVotes,
  validateNightAction,
} from './game/rules';
import {
  fetchHealth,
  requestAgentDialogue,
  requestAgentVote,
  requestKillerChat,
  requestNightAction,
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
  night_killer_chat: 'Night · Killers',
  night_actions: 'Night · Actions',
  morning_announcement: 'Morning Report',
  discussion_1: 'Discussion I',
  discussion_2: 'Discussion II',
  voting: 'Voting',
  revote: 'Tie Revote',
  vote_result: 'Vote Result',
  victory: 'Match Over',
};

const PHASE_LABELS_AR: Record<string, string> = {
  role_reveal: 'كشف الدور',
  night_killer_chat: 'الليل · القتلة',
  night_actions: 'الليل · القرارات',
  morning_announcement: 'إعلان الصباح',
  discussion_1: 'المناقشة الأولى',
  discussion_2: 'المناقشة الثانية',
  voting: 'التصويت',
  revote: 'إعادة التصويت',
  vote_result: 'نتيجة التصويت',
  victory: 'نهاية المباراة',
};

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
  const [showRolesSpectator, setShowRolesSpectator] = useState(true);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [speakingAmplitude, setSpeakingAmplitude] = useState(0);
  const [isGeneratingVoice, setIsGeneratingVoice] = useState(false);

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
  const runTokenRef = useRef<number>(0);
  const humanResolverRef = useRef<((val: string | number) => void) | null>(null);
  const savedHistoryIdsRef = useRef<Set<string>>(new Set());

  matchRef.current = match;
  settingsRef.current = settings;
  pausedRef.current = isPaused;
  mutedRef.current = muted;
  soundFx.muted = muted;

  // Sync body dataset state for testing & clarity
  useEffect(() => {
    if (screen === 'title' || screen === 'mode_select' || screen === 'settings' || screen === 'characters' || screen === 'history' || screen === 'about') {
      document.body.dataset.state = 'title';
    } else if (screen === 'gameover') {
      document.body.dataset.state = 'gameover';
    } else if (isPaused || screen === 'paused') {
      document.body.dataset.state = 'paused';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [screen, isPaused]);

  // Persist changes
  const updateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const updatePool = useCallback((next: CharacterTemplate[]) => {
    setCharacterPool(next);
    saveCharacterPool(next);
  }, []);

  // Check health on mount + support ?autostart=1
  useEffect(() => {
    fetchHealth().then((h) => setGeminiConfigured(h.geminiConfigured));
    if (typeof window !== 'undefined' && window.location.search.includes('autostart=1')) {
      startNewMatch('spectator');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sleep respecting pause & cancellation token
  const wait = useCallback(async (ms: number, token: number) => {
    const scaled = Math.max(120, ms / (settingsRef.current.gameSpeed || 1));
    let elapsed = 0;
    const step = 100;
    while (elapsed < scaled) {
      if (runTokenRef.current !== token) return false;
      if (!pausedRef.current) {
        elapsed += step;
      }
      await new Promise((r) => setTimeout(r, step));
    }
    return runTokenRef.current === token;
  }, []);

  // Wait for human player action (seat click or text input)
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

  // Save completed match record once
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
        name: c.name,
        gender: c.gender,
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
          name: c.name,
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

  // Update match atomically in state and ref
  const commitMatch = useCallback((updater: (prev: MatchState) => MatchState) => {
    setMatch((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      matchRef.current = next;
      return next;
    });
  }, []);

  // Play a dialogue entry with voice synthesis + lip-sync + contextual listener reactions
  const playDialogueEntry = useCallback(
    async (
      entry: DialogueEntry,
      speakerSeatId: number,
      targetSeatId: number | undefined,
      token: number,
    ) => {
      if (runTokenRef.current !== token) return;
      const curMatch = matchRef.current;
      if (!curMatch) return;
      const speaker = curMatch.characters[speakerSeatId];
      if (!speaker) return;

      const reactions = settingsRef.current.listeningReactionsEnabled
        ? computeContextualReactions(curMatch, speakerSeatId, targetSeatId, entry.speech.emotion)
        : {};

      if (entry.speech.emotion === 'angry' || entry.speech.emotion === 'surprised') {
        soundFx.playAccusationSting();
      }

      commitMatch((prev) => ({
        ...prev,
        activeSpeakerSeatId: speakerSeatId,
        currentDialogue: { ...entry, reactions },
        dialogueLog: entry.isPrivate ? prev.dialogueLog : [...prev.dialogueLog, { ...entry, reactions }],
        killerChatLog: entry.isPrivate ? [...prev.killerChatLog, entry] : prev.killerChatLog,
        characters: prev.characters.map((ch) => {
          if (ch.seatId === speakerSeatId) {
            return {
              ...ch,
              isSpeaking: true,
              currentEmotion: entry.speech.emotion,
              emotionIntensity: entry.speech.intensity,
            };
          }
          const rx = reactions[ch.seatId];
          if (rx && ch.alive) {
            return {
              ...ch,
              isSpeaking: false,
              currentEmotion: rx,
              lastReaction: { emotion: rx, at: Date.now() },
            };
          }
          return { ...ch, isSpeaking: false };
        }),
      }));

      setCameraView(entry.isPrivate ? 'night' : 'speaker');

      // Voice synthesis if enabled and not muted
      let playedAudio = false;
      if (settingsRef.current.voiceEnabled && !mutedRef.current && !speaker.isHuman) {
        setIsGeneratingVoice(true);
        const voiceRes = await synthesizeVoice({
          text: entry.text,
          modelId: speaker.voiceModel,
          fallbackModelId: settingsRef.current.fallbackVoiceModel,
          voiceName: speaker.voiceName,
          gender: speaker.gender,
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
            currentDialogue: prev.currentDialogue
              ? {
                  ...prev.currentDialogue,
                  audioModelUsed: voiceRes.modelUsed,
                  voiceUsed: voiceRes.voiceUsed,
                  audioFallback: false,
                }
              : null,
          }));
          playedAudio = await audioPlayer.playWavBase64(
            voiceRes.audioBase64,
            voiceRes.mimeType || 'audio/wav',
            {
              volume: settingsRef.current.masterVolume * speaker.volume,
              playbackRate: Math.max(0.8, Math.min(1.4, speaker.speakingSpeed * (settingsRef.current.gameSpeed >= 1.5 ? 1.15 : 1))),
              onAmplitude: (amp) => {
                if (settingsRef.current.lipSyncEnabled) setSpeakingAmplitude(amp);
              },
            },
          );
        } else {
          commitMatch((prev) => ({
            ...prev,
            currentDialogue: prev.currentDialogue
              ? { ...prev.currentDialogue, audioFallback: true }
              : null,
          }));
        }
      }

      if (!playedAudio && runTokenRef.current === token) {
        // Paced subtitle reading with gentle synthetic lip pulse when audio unavailable/muted
        const estMs = Math.max(2200, Math.min(5200, entry.text.length * 68));
        const pulseTimer = setInterval(() => {
          if (settingsRef.current.lipSyncEnabled && !pausedRef.current) {
            setSpeakingAmplitude(0.32 + Math.random() * 0.45);
          }
        }, 120);
        await wait(estMs, token);
        clearInterval(pulseTimer);
      }

      setSpeakingAmplitude(0);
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
          await new Promise((r) => setTimeout(r, 150));
          continue;
        }

        // --- ROLE REVEAL (Player Mode) ---
        if (cur.phase === 'role_reveal') {
          await new Promise((r) => setTimeout(r, 200));
          continue;
        }

        // --- NIGHT: KILLER PRIVATE CHAT & TARGET ---
        if (cur.phase === 'night_killer_chat') {
          soundFx.playNightFall();
          setCameraView('night');
          const aliveKillers = cur.characters.filter((c) => c.alive && c.role === 'killer');
          const validVictims = cur.characters.filter((c) => c.alive && c.role !== 'killer').map((c) => c.seatId);
          let chosenVictim = validVictims[0] ?? 0;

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
                if (showChat) {
                  await playDialogueEntry(
                    {
                      id: `k_${Date.now()}_${killer.seatId}`,
                      round: cur.round,
                      phase: 'night_killer_chat',
                      speakerSeatId: killer.seatId,
                      speakerName: killer.name,
                      speakerGender: killer.gender,
                      text: kRes.message,
                      speech: {
                        emotion: kRes.emotion,
                        intensity: 0.72,
                        speed: killer.speakingSpeed,
                        emphasis: '',
                        pauseMs: 200,
                        deliveryStyle: 'hushed secret conspiracy whisper',
                        vocalTag: 'none',
                      },
                      targetSeatId: chosenVictim,
                      isPrivate: true,
                      visibility: 'killers',
                      timestamp: Date.now(),
                    },
                    killer.seatId,
                    chosenVictim,
                    token,
                  );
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

        // --- NIGHT: DOCTOR & DETECTIVE ACTIONS ---
        if (cur.phase === 'night_actions') {
          let doctorTarget: number | null = null;
          let detectiveTarget: number | null = null;

          const doctor = cur.characters.find((c) => c.alive && c.role === 'doctor');
          if (doctor) {
            const validDoc = cur.characters
              .filter((c) => c.alive && validateNightAction(cur, doctor.seatId, c.seatId, settingsRef.current).valid)
              .map((c) => c.seatId);
            if (validDoc.length > 0) {
              if (doctor.isHuman) {
                doctorTarget = Number(await waitForHuman('doctor_save'));
              } else {
                doctorTarget = await requestNightAction(cur, doctor, validDoc, settingsRef.current);
              }
            }
          }

          const detective = cur.characters.find((c) => c.alive && c.role === 'detective');
          if (detective) {
            const validDet = cur.characters
              .filter((c) => c.alive && validateNightAction(cur, detective.seatId, c.seatId, settingsRef.current).valid)
              .map((c) => c.seatId);
            if (validDet.length > 0) {
              if (detective.isHuman) {
                detectiveTarget = Number(await waitForHuman('detective_inspect'));
              } else {
                detectiveTarget = await requestNightAction(cur, detective, validDet, settingsRef.current);
              }
            }
          }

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
          await wait(900, token);
          continue;
        }

        // --- MORNING ANNOUNCEMENT ---
        if (cur.phase === 'morning_announcement') {
          soundFx.playMorningBell();
          setCameraView('wide');
          if (cur.lastNightReport?.killedSeatId !== null) {
            soundFx.playElimination();
          }
          await wait(3200, token);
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

        // --- DISCUSSION 1 & 2 ---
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
            const text = String(await waitForHuman('discussion'));
            if (runTokenRef.current !== token) return;
            await playDialogueEntry(
              {
                id: `h_${Date.now()}`,
                round: cur.round,
                phase: cur.phase,
                speakerSeatId: speaker.seatId,
                speakerName: speaker.name,
                speakerGender: speaker.gender,
                text,
                speech: {
                  emotion: 'confident',
                  intensity: 0.75,
                  speed: 1,
                  emphasis: '',
                  pauseMs: 0,
                  deliveryStyle: 'natural human player',
                },
                isPrivate: false,
                visibility: 'public',
                timestamp: Date.now(),
              },
              speaker.seatId,
              undefined,
              token,
            );
          } else {
            const res = await requestAgentDialogue(
              cur,
              speaker,
              settingsRef.current,
              cur.phase === 'discussion_1' ? 'المناقشة الأولى' : 'المناقشة الثانية (رد ومواجهة)',
            );
            if (runTokenRef.current !== token) return;

            // Update suspicion memory scores from AI decision
            if (res.suspicionShift?.length) {
              commitMatch((prev) => ({
                ...prev,
                characters: prev.characters.map((ch) => {
                  if (ch.seatId !== speaker.seatId) return ch;
                  const nextSusp = { ...ch.suspicionScores };
                  for (const s of res.suspicionShift) {
                    if (typeof nextSusp[s.seatId] === 'number') {
                      nextSusp[s.seatId] = Math.max(0, Math.min(100, nextSusp[s.seatId] + s.delta));
                    }
                  }
                  return { ...ch, suspicionScores: nextSusp };
                }),
              }));
            }

            await playDialogueEntry(
              {
                id: `d_${Date.now()}_${speaker.seatId}`,
                round: cur.round,
                phase: cur.phase,
                speakerSeatId: speaker.seatId,
                speakerName: speaker.name,
                speakerGender: speaker.gender,
                text: res.dialogue,
                speech: res.speech,
                targetSeatId: res.targetSeatId,
                isPrivate: false,
                visibility: 'public',
                audioModelUsed: speaker.voiceModel,
                voiceUsed: speaker.voiceName,
                audioFallback: res.usedFallback,
                timestamp: Date.now(),
              },
              speaker.seatId,
              res.targetSeatId,
              token,
            );
          }

          if (runTokenRef.current !== token) return;
          commitMatch((prev) => ({
            ...prev,
            discussionQueue: prev.discussionQueue.slice(1),
          }));
          await wait(350, token);
          continue;
        }

        // --- VOTING & REVOTE ---
        if (cur.phase === 'voting' || cur.phase === 'revote') {
          setCameraView('voting');
          const alive = getAliveCharacters(cur);
          const candidates =
            cur.phase === 'revote' && cur.revoteCandidates.length > 0
              ? cur.revoteCandidates
              : alive.map((c) => c.seatId);

          const collectedVotes: Record<number, number> = {};
          for (const voter of alive) {
            if (runTokenRef.current !== token) return;
            const validChoices = candidates.filter((id) => id !== voter.seatId);
            if (validChoices.length === 0) continue;

            if (voter.isHuman) {
              const target = Number(await waitForHuman('vote'));
              collectedVotes[voter.seatId] = target;
              soundFx.playVoteTick();
            } else {
              const vRes = await requestAgentVote(cur, voter, validChoices, settingsRef.current);
              if (runTokenRef.current !== token) return;
              collectedVotes[voter.seatId] = vRes.targetSeatId;
              soundFx.playVoteTick();
              commitMatch((prev) => ({
                ...prev,
                votes: { ...collectedVotes },
                activeSpeakerSeatId: voter.seatId,
                characters: prev.characters.map((ch) =>
                  ch.seatId === voter.seatId ? { ...ch, currentEmotion: vRes.emotion } : ch,
                ),
                currentDialogue: {
                  id: `v_${Date.now()}_${voter.seatId}`,
                  round: prev.round,
                  phase: prev.phase,
                  speakerSeatId: voter.seatId,
                  speakerName: voter.name,
                  speakerGender: voter.gender,
                  text: `أنا أصوّت ضد ${prev.characters[vRes.targetSeatId]?.name}: ${vRes.reason}`,
                  speech: {
                    emotion: vRes.emotion,
                    intensity: 0.72,
                    speed: 1,
                    emphasis: '',
                    pauseMs: 0,
                    deliveryStyle: 'firm voting statement',
                  },
                  targetSeatId: vRes.targetSeatId,
                  isPrivate: false,
                  visibility: 'public',
                  timestamp: Date.now(),
                },
              }));
              await wait(1150, token);
            }
          }

          if (runTokenRef.current !== token) return;
          const outcome = tallyVotes(cur, collectedVotes, cur.phase === 'revote', settingsRef.current.tieBreakRule);
          if (outcome.eliminatedSeatId !== null) soundFx.playElimination();
          commitMatch((prev) => applyVoteOutcome(prev, outcome));
          continue;
        }

        // --- VOTE RESULT ---
        if (cur.phase === 'vote_result') {
          setCameraView('wide');
          await wait(3400, token);
          if (runTokenRef.current !== token) return;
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

        await new Promise((r) => setTimeout(r, 200));
      }

      const endMatch = matchRef.current;
      if (endMatch?.winner) {
        soundFx.playVictory(endMatch.winner === 'civilians');
        recordVictory(endMatch);
        setScreen('gameover');
      }
    },
    [commitMatch, playDialogueEntry, recordVictory, wait, waitForHuman],
  );

  // Start a new match
  const startNewMatch = useCallback(
    (mode: GameMode, humanRole?: Role) => {
      audioPlayer.stop();
      setIsPaused(false);
      setAwaitingHumanPrompt(null);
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

  // Keyboard shortcuts during play
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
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
        setIsPaused((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen]);

  const handleSkipPhase = () => {
    if (!match) return;
    audioPlayer.stop();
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
    setIsPaused(false);
    setScreen('title');
  };

  const maleCount = match?.characters.filter((c) => c.gender === 'male').length ?? 0;
  const femaleCount = match?.characters.filter((c) => c.gender === 'female').length ?? 0;
  const aliveCount = match ? getAliveCharacters(match).length : 0;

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
            isGeneratingVoice={isGeneratingVoice}
          />

          {/* Compact Top Perimeter HUD */}
          <div className="pointer-events-none fixed inset-x-0 top-0 z-40 flex items-center justify-between gap-4 px-5 py-3.5">
            {/* Top-left: Round & Phase */}
            <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-[#d4a359]/30 bg-[#0d0a0a]/88 px-4 py-2 shadow-lg">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-[#e8b878]">
                  ROUND <span className="tabular-nums">{match.round}</span> · {PHASE_LABELS_EN[match.phase]}
                </p>
                <div className="flex items-center gap-2 text-xs text-[#d8cab4]">
                  <span dir="rtl" className="font-arabic font-semibold">{PHASE_LABELS_AR[match.phase]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{aliveCount}/8 Alive</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{maleCount}M / {femaleCount}F</span>
                </div>
              </div>
            </div>

            {/* Top-right: Utility controls */}
            <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-white/12 bg-[#0d0a0a]/88 p-1.5 shadow-lg">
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
                aria-label="Cycle game speed"
                onClick={() => {
                  const speeds: GameSettings['gameSpeed'][] = [0.75, 1, 1.25, 1.5, 2];
                  const idx = speeds.indexOf(settings.gameSpeed);
                  const nextSpeed = speeds[(idx + 1) % speeds.length];
                  updateSettings({ ...settings, gameSpeed: nextSpeed });
                }}
                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold tabular-nums text-[#e8b878] hover:bg-white/10 cursor-pointer"
                title="Adjust speed"
              >
                <FastForward className="h-3.5 w-3.5" />
                <span>{settings.gameSpeed}x</span>
              </button>
              <button
                type="button"
                aria-label="Skip current phase"
                onClick={handleSkipPhase}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#d8cab4] hover:bg-white/10 cursor-pointer"
                title="Skip Phase"
              >
                <SkipForward className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Toggle camera mode"
                onClick={() =>
                  setCameraView((v) => (v === 'wide' ? 'speaker' : v === 'speaker' ? 'closeup' : 'wide'))
                }
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#d8cab4] hover:bg-white/10 cursor-pointer"
                title={`Camera: ${cameraView}`}
              >
                <Camera className="h-4 w-4" />
              </button>
              {match.mode === 'spectator' && (
                <button
                  type="button"
                  aria-label="Toggle spectator role reveal"
                  onClick={() => setShowRolesSpectator((s) => !s)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#d8cab4] hover:bg-white/10 cursor-pointer"
                  title="Toggle Role Reveal"
                >
                  {showRolesSpectator ? <Eye className="h-4 w-4 text-[#e8b878]" /> : <EyeOff className="h-4 w-4" />}
                </button>
              )}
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
                aria-label="Open transcript"
                onClick={() => setTranscriptOpen((o) => !o)}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/10 cursor-pointer ${
                  transcriptOpen ? 'text-[#e8b878]' : 'text-[#d8cab4]'
                }`}
                title="Conversation Log"
              >
                <MessageSquare className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Open settings"
                onClick={() => setScreen('settings')}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#d8cab4] hover:bg-white/10 cursor-pointer"
                title="Settings"
              >
                <Settings className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Return to main menu"
                onClick={returnToTitle}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#d8cab4] hover:bg-white/10 cursor-pointer"
                title="Main Menu"
              >
                <Home className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Human Action Prompt Bar (Player Mode) */}
          {awaitingHumanPrompt && (
            <div className="fixed inset-x-0 bottom-5 z-50 flex justify-center px-4">
              {awaitingHumanPrompt === 'discussion' ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleHumanSpeakSubmit(humanInput);
                  }}
                  className="flex w-full max-w-xl flex-col gap-2 rounded-xl border border-[#e8b878]/50 bg-[#120d0c]/95 p-3 shadow-2xl"
                >
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      'أنا ملاحظ إن في حد هنا كلامه متناقض أوي!',
                      'يا جماعة خلينا نهدى ونراجع مين صوت ضد مين.',
                      'أنا بريء والله، وشكّي مش مرتاح من آخر اتهام.',
                    ].map((quick) => (
                      <button
                        key={quick}
                        type="button"
                        onClick={() => handleHumanSpeakSubmit(quick)}
                        className="rounded border border-white/15 bg-white/5 px-2.5 py-1 font-arabic text-[11px] text-[#e8d9c4] hover:bg-white/10 cursor-pointer"
                      >
                        {quick}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      dir="rtl"
                      value={humanInput}
                      onChange={(e) => setHumanInput(e.target.value)}
                      placeholder="اكتب كلامك بالمصري..."
                      className="flex-1 rounded-md border border-white/15 bg-[#090707] px-3 py-2 font-arabic text-sm text-[#f4efe6] focus:outline-none focus:border-[#e8b878]"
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
                <div className="rounded-xl border border-[#dc2626]/60 bg-[#160b0c]/95 px-6 py-3 text-center shadow-2xl">
                  <p className="font-arabic text-sm font-bold text-[#f4efe6]">
                    {awaitingHumanPrompt === 'killer_target' && 'دورك كقاتل: دوس على مقعد الضحية اللي عايز تخلص عليها الليلة'}
                    {awaitingHumanPrompt === 'doctor_save' && 'دورك كدكتور: دوس على مقعد الشخص اللي عايز تحميه الليلة'}
                    {awaitingHumanPrompt === 'detective_inspect' && 'دورك كمحقق: دوس على مقعد الشخص اللي عايز تفحصه الليلة'}
                    {awaitingHumanPrompt === 'vote' && 'وقت التصويت: دوس على مقعد الشخص اللي عايز تخرجه من الترابيزة'}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Detective secret investigation toast */}
          {match.humanRole === 'detective' &&
            match.nightActions.detectiveResult &&
            match.phase === 'morning_announcement' && (
              <div className="fixed left-5 bottom-5 z-40 rounded-lg border border-blue-400/45 bg-[#0b1324]/92 px-4 py-3 text-xs shadow-xl">
                <p className="font-semibold text-blue-300">Secret Investigation Result</p>
                <p className="mt-1 font-arabic text-sm font-bold text-[#f4efe6]">
                  {match.nightActions.detectiveResult.targetName}:{' '}
                  <span className={match.nightActions.detectiveResult.isKiller ? 'text-[#f87171]' : 'text-emerald-400'}>
                    {match.nightActions.detectiveResult.isKiller ? 'قاتل!' : 'بريء.'}
                  </span>
                </p>
              </div>
            )}

          {/* Role Reveal Overlay (Player Mode) */}
          {match.phase === 'role_reveal' && match.humanRole && (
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
                {match.humanRole === 'killer' && (
                  <p className="mt-2 font-arabic text-sm text-[#fca5a5]">
                    شريكك السري:{' '}
                    {match.characters.find((c) => c.role === 'killer' && !c.isHuman)?.name}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() =>
                    commitMatch((prev) => ({
                      ...prev,
                      phase: 'night_killer_chat',
                    }))
                  }
                  className="mt-7 w-full rounded-md bg-[#b91c1c] py-3 text-sm font-semibold text-white hover:bg-[#dc2626] cursor-pointer"
                >
                  Begin Night 1
                </button>
              </div>
            </div>
          )}

          {/* Collapsible Conversation Transcript Drawer */}
          {transcriptOpen && (
            <aside className="fixed right-0 top-16 bottom-0 z-40 flex w-80 max-w-[90vw] flex-col border-l border-white/10 bg-[#0d0a0a]/95 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <h3 className="text-xs font-semibold tracking-wide text-[#e8b878]">
                  Match Transcript ({match.dialogueLog.length})
                </h3>
                <button
                  type="button"
                  aria-label="Close transcript"
                  onClick={() => setTranscriptOpen(false)}
                  className="rounded p-1 text-[#a39684] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="parlor-scroll flex-1 overflow-y-auto p-3 space-y-2.5">
                {match.mode === 'spectator' && match.killerChatLog.length > 0 && (
                  <div className="mb-3 space-y-1.5 border-b border-[#dc2626]/25 pb-3">
                    <p className="text-[10px] font-semibold text-[#f87171]">Private Killer Whispers</p>
                    {match.killerChatLog.map((k) => (
                      <div key={k.id} className="rounded bg-[#261113] px-2.5 py-2 text-xs">
                        <p className="font-arabic font-bold text-[#fca5a5]">{k.speakerName} · R{k.round}</p>
                        <p dir="rtl" className="mt-0.5 font-arabic text-[#f4efe6]">{k.text}</p>
                      </div>
                    ))}
                  </div>
                )}
                {match.dialogueLog.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#9c8e7c]">Dialogue will appear here as characters speak.</p>
                ) : (
                  match.dialogueLog.map((d) => (
                    <div key={d.id} className="rounded border border-white/8 bg-[#161212] px-3 py-2 text-xs">
                      <div className="flex items-center justify-between text-[10px] text-[#c2b39f]">
                        <span className="font-arabic font-bold text-[#e8b878]">{d.speakerName}</span>
                        <span>R{d.round} · {d.speech.emotion}</span>
                      </div>
                      <p dir="rtl" className="mt-1 font-arabic leading-relaxed text-[#f4efe6]">{d.text}</p>
                    </div>
                  ))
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
              <div className="anim-fade-up w-full max-w-2xl rounded-xl border border-[#d4a359]/50 bg-[#110d0c] p-7 text-center shadow-2xl">
                <Trophy
                  className="mx-auto h-12 w-12"
                  style={{ color: match.winner === 'civilians' ? '#10b981' : '#dc2626' }}
                />
                <h2 className="mt-3 font-display text-3xl font-bold text-[#f4efe6]">
                  {match.winner === 'civilians' ? 'Civilians Win' : 'Killers Win'}
                </h2>
                <p dir="rtl" className="mt-2 font-arabic text-base text-[#e8b878]">
                  {match.winReasonAr}
                </p>

                <div className="mt-5 grid grid-cols-3 gap-3 rounded-lg border border-white/10 bg-[#171313] p-4 text-center">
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
                    <p className="text-[11px] text-[#a39684]">Lines Spoken</p>
                    <p className="text-xl font-bold tabular-nums text-[#f4efe6]">
                      {match.dialogueLog.length}
                    </p>
                  </div>
                </div>

                {/* Role reveal grid */}
                <div className="mt-4 grid grid-cols-2 gap-2 text-left text-xs sm:grid-cols-4">
                  {match.characters.map((ch) => (
                    <div
                      key={ch.seatId}
                      className="rounded-md border border-white/10 bg-[#161212] px-2.5 py-2"
                    >
                      <p className="font-arabic font-bold text-[#f4efe6]">{ch.name}</p>
                      <p className="capitalize text-[11px] text-[#e8b878]">{ch.role}</p>
                      <p className="truncate text-[10px] text-[#9c8e7c]">
                        {ch.voiceName} · {ch.alive ? 'Survived' : 'Out'}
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
