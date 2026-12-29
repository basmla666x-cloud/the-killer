import {
  DEFAULT_CHARACTER_POOL,
  GEMINI_MODEL_REGISTRY,
  PERSONALITY_ARCHETYPES,
  VOICE_PROFILES,
} from './catalog';
import {
  CharacterTemplate,
  DialogueEntry,
  DialogueStance,
  Emotion,
  GameMode,
  GameSettings,
  GeminiModelInfo,
  MatchCharacter,
  MatchState,
  PersonalityArchetypeId,
  Role,
  VoteRecord,
} from './types';

export type RngFn = () => number;

export function shuffle<T>(items: T[], rng: RngFn = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Picks 8 characters representing distinct countries (whenever >= count countries exist in pool)
 * while maintaining a randomized, balanced male/female mix (never excluding either gender).
 */
export function selectRandomizedCast(
  pool: CharacterTemplate[],
  count = 8,
  rng: RngFn = Math.random,
): CharacterTemplate[] {
  if (pool.length <= count) {
    return shuffle(pool, rng).slice(0, count);
  }

  // Group pool by countryCode
  const byCountry = new Map<string, CharacterTemplate[]>();
  for (const ch of pool) {
    const key = (ch.countryCode || 'XX').toUpperCase();
    const list = byCountry.get(key) ?? [];
    list.push(ch);
    byCountry.set(key, list);
  }

  const allCountries = shuffle([...byCountry.keys()], rng);

  // If we have enough distinct countries, pick 1 character per country with a balanced M/F mix
  if (allCountries.length >= count) {
    const chosenCountries = allCountries.slice(0, count);
    const malesAvail = chosenCountries.filter((cc) =>
      (byCountry.get(cc) ?? []).some((c) => c.gender === 'male'),
    ).length;
    const femalesAvail = chosenCountries.filter((cc) =>
      (byCountry.get(cc) ?? []).some((c) => c.gender === 'female'),
    ).length;

    const minMales = Math.max(1, Math.min(2, malesAvail), count - femalesAvail);
    const maxMales = Math.min(malesAvail, Math.max(count - 2, count - femalesAvail), count - 1);
    const targetMales =
      minMales <= maxMales
        ? minMales + Math.floor(rng() * (maxMales - minMales + 1))
        : Math.floor(count / 2);

    // Countries that only have male or only have female must be assigned first
    const fixedMale = chosenCountries.filter((cc) => {
      const list = byCountry.get(cc) ?? [];
      return list.some((c) => c.gender === 'male') && !list.some((c) => c.gender === 'female');
    });
    const fixedFemale = chosenCountries.filter((cc) => {
      const list = byCountry.get(cc) ?? [];
      return list.some((c) => c.gender === 'female') && !list.some((c) => c.gender === 'male');
    });
    const flexible = shuffle(
      chosenCountries.filter((cc) => !fixedMale.includes(cc) && !fixedFemale.includes(cc)),
      rng,
    );

    const remainingMalesNeeded = Math.max(0, Math.min(flexible.length, targetMales - fixedMale.length));
    const maleCountries = new Set<string>([
      ...fixedMale,
      ...flexible.slice(0, remainingMalesNeeded),
    ]);

    const picked: CharacterTemplate[] = chosenCountries.map((cc) => {
      const list = byCountry.get(cc) ?? [];
      const desiredGender = maleCountries.has(cc) ? 'male' : 'female';
      const matching = list.filter((c) => c.gender === desiredGender);
      const source = matching.length > 0 ? matching : list;
      return source[Math.floor(rng() * source.length)];
    });

    return shuffle(picked, rng);
  }

  // Fallback for pools with fewer than `count` countries: prioritize unique countries first, then M/F balance
  const picked: CharacterTemplate[] = [];
  const usedIds = new Set<string>();
  let malesPicked = 0;
  let femalesPicked = 0;

  for (const cc of allCountries) {
    if (picked.length >= count) break;
    const list = shuffle(byCountry.get(cc) ?? [], rng);
    const preferGender = malesPicked <= femalesPicked ? 'male' : 'female';
    const candidate = list.find((c) => c.gender === preferGender) ?? list[0];
    if (candidate) {
      picked.push(candidate);
      usedIds.add(candidate.id);
      if (candidate.gender === 'male') malesPicked++;
      else femalesPicked++;
    }
  }

  const remaining = shuffle(pool.filter((c) => !usedIds.has(c.id)), rng);
  for (const candidate of remaining) {
    if (picked.length >= count) break;
    picked.push(candidate);
  }

  return shuffle(picked, rng);
}

/**
 * Assigns standard 8-player Mafia roles: 2 Killers, 1 Doctor, 1 Detective, 4 Civilians.
 * Completely independent of gender, nationality, and personality.
 */
export function assignRoles(
  seatCount: number,
  options?: { humanSeatId?: number | null; humanRole?: Role | null; rng?: RngFn },
): Role[] {
  const rng = options?.rng ?? Math.random;
  const baseRoles: Role[] = ['killer', 'killer', 'doctor', 'detective'];
  while (baseRoles.length < seatCount) {
    baseRoles.push('civilian');
  }
  const pool = baseRoles.slice(0, seatCount);

  if (options?.humanSeatId !== null && options?.humanSeatId !== undefined && options?.humanRole) {
    const humanSeat = options.humanSeatId;
    const roleIdx = pool.indexOf(options.humanRole);
    if (roleIdx !== -1) {
      pool.splice(roleIdx, 1);
    }
    const shuffledRest = shuffle(pool, rng);
    const result: Role[] = new Array(seatCount);
    let cursor = 0;
    for (let i = 0; i < seatCount; i++) {
      if (i === humanSeat) {
        result[i] = options.humanRole;
      } else {
        result[i] = shuffledRest[cursor++];
      }
    }
    return result;
  }

  return shuffle(pool, rng);
}

export function getCompatibleTextModels(
  settings: GameSettings,
  registry: GeminiModelInfo[] = GEMINI_MODEL_REGISTRY,
): GeminiModelInfo[] {
  const enabled = new Set(settings.enabledTextModels);
  const filtered = registry.filter(
    (m) => m.capabilities.textGeneration && !m.capabilities.liveAudio && enabled.has(m.id),
  );
  if (filtered.length > 0) return filtered;
  return registry.filter((m) => m.capabilities.textGeneration && !m.capabilities.liveAudio);
}

export function getCompatibleTtsModels(
  settings: GameSettings,
  registry: GeminiModelInfo[] = GEMINI_MODEL_REGISTRY,
): GeminiModelInfo[] {
  const enabled = new Set(settings.enabledVoiceModels);
  const filtered = registry.filter((m) => m.capabilities.tts && enabled.has(m.id));
  if (filtered.length > 0) return filtered;
  return registry.filter((m) => m.capabilities.tts);
}

export function assignVoiceAndModels(
  character: CharacterTemplate,
  primaryPersonality: PersonalityArchetypeId,
  index: number,
  usedVoices: Set<string>,
  settings: GameSettings,
  registry: GeminiModelInfo[] = GEMINI_MODEL_REGISTRY,
  rng: RngFn = Math.random,
): { aiModel: string; voiceModel: string; voiceName: string } {
  const textModels = getCompatibleTextModels(settings, registry);
  const ttsModels = getCompatibleTtsModels(settings, registry);

  let aiModel = textModels[index % textModels.length]?.id ?? 'gemini-3.5-flash-lite';
  if (
    character.preferredAiModel &&
    textModels.some((m) => m.id === character.preferredAiModel)
  ) {
    aiModel = character.preferredAiModel;
  } else if (settings.voiceAssignmentMode === 'personality') {
    const fast = textModels.find((m) => m.id === 'gemini-3.5-flash-lite');
    aiModel = fast?.id ?? textModels[0]?.id ?? aiModel;
  }

  let voiceModel = ttsModels[index % ttsModels.length]?.id ?? 'gemini-3.8-flash-lite-tts';
  if (settings.voiceAssignmentMode === 'manual') {
    if (
      character.preferredVoiceModel &&
      ttsModels.some((m) => m.id === character.preferredVoiceModel)
    ) {
      voiceModel = character.preferredVoiceModel;
    } else if (ttsModels.some((m) => m.id === settings.defaultVoiceModel)) {
      voiceModel = settings.defaultVoiceModel;
    }
  } else if (settings.voiceAssignmentMode === 'automatic') {
    voiceModel = ttsModels[index % ttsModels.length]?.id ?? voiceModel;
  } else {
    const expressiveSet: PersonalityArchetypeId[] = [
      'funny',
      'dramatic',
      'emotional',
      'aggressive',
    ];
    const expressiveModel = ttsModels.find((m) => m.capabilities.vocalBursts);
    const fastModel = ttsModels.find((m) => m.id === 'gemini-3.8-flash-lite-tts');
    if (expressiveSet.includes(primaryPersonality) && expressiveModel) {
      voiceModel = expressiveModel.id;
    } else if (fastModel) {
      voiceModel = fastModel.id;
    }
  }

  let voiceName = character.preferredVoice;
  const isManualVoiceValid =
    settings.voiceAssignmentMode === 'manual' &&
    VOICE_PROFILES.some((v) => v.id === character.preferredVoice);

  if (!isManualVoiceValid) {
    const genderMatched = VOICE_PROFILES.filter((v) => v.gender === character.gender);
    const unusedGender = genderMatched.filter((v) => !usedVoices.has(v.id));
    const candidates = unusedGender.length > 0 ? unusedGender : genderMatched;

    if (settings.voiceAssignmentMode === 'personality') {
      const scored = candidates.map((v) => ({
        v,
        score: v.matchedPersonalities.includes(primaryPersonality) ? 2 : 0,
      }));
      scored.sort((a, b) => b.score - a.score);
      const topScore = scored[0]?.score ?? 0;
      const topChoices = scored.filter((s) => s.score === topScore).map((s) => s.v);
      voiceName = topChoices[Math.floor(rng() * topChoices.length)]?.id ?? candidates[0].id;
    } else {
      voiceName = candidates[Math.floor(rng() * candidates.length)]?.id ?? character.preferredVoice;
    }
  }

  usedVoices.add(voiceName);
  return { aiModel, voiceModel, voiceName };
}

export function createInitialMatch(options: {
  mode: GameMode;
  humanRole?: Role;
  pool?: CharacterTemplate[];
  settings: GameSettings;
  registry?: GeminiModelInfo[];
  rng?: RngFn;
}): MatchState {
  const rng = options.rng ?? Math.random;
  const pool = options.pool && options.pool.length >= 8 ? options.pool : DEFAULT_CHARACTER_POOL;
  const registry = options.registry ?? GEMINI_MODEL_REGISTRY;

  const cast = selectRandomizedCast(pool, 8, rng);
  const humanSeatId = options.mode === 'player' ? 0 : null;
  const humanRole = options.mode === 'player' ? options.humanRole ?? 'civilian' : null;
  const roles = assignRoles(8, { humanSeatId, humanRole, rng });

  const allTraits = Object.keys(PERSONALITY_ARCHETYPES) as PersonalityArchetypeId[];
  const usedVoices = new Set<string>();

  const characters: MatchCharacter[] = cast.map((tpl, seatId) => {
    const randomizePersonality = rng() < 0.5;
    const shuffledTraits = shuffle(allTraits, rng);
    const primaryPersonality = randomizePersonality
      ? shuffledTraits[0]
      : tpl.defaultPrimaryPersonality;
    const secondaryPersonality = randomizePersonality
      ? shuffledTraits[1]
      : tpl.defaultSecondaryPersonality === primaryPersonality
        ? shuffledTraits[2]
        : tpl.defaultSecondaryPersonality;

    const assigned = assignVoiceAndModels(
      tpl,
      primaryPersonality,
      seatId,
      usedVoices,
      options.settings,
      registry,
      rng,
    );

    const suspicionScores: Record<number, number> = {};
    const trustScores: Record<number, number> = {};
    for (let s = 0; s < 8; s++) {
      if (s !== seatId) {
        suspicionScores[s] = 20 + Math.floor(rng() * 14);
        trustScores[s] = 44 + Math.floor(rng() * 16);
      }
    }

    const isHuman = humanSeatId === seatId;
    return {
      seatId,
      templateId: tpl.id,
      name: isHuman ? `أنت (${tpl.name})` : tpl.name,
      nameEn: isHuman ? `أنت (${tpl.name})` : tpl.name,
      gender: tpl.gender,
      nationality: tpl.nationality || 'مصر',
      countryCode: tpl.countryCode || 'EG',
      nativeLanguage: tpl.nativeLanguage || 'اللهجة المصرية',
      languageCode: tpl.languageCode || 'ar-EG',
      textDirection: 'rtl',
      dialectHint: tpl.dialectHint || 'لهجة عربية محلية طبيعية.',
      role: roles[seatId],
      alive: true,
      isHuman,
      appearance: { ...tpl.appearance },
      primaryPersonality,
      secondaryPersonality,
      aiModel: assigned.aiModel,
      voiceModel: assigned.voiceModel,
      voiceName: assigned.voiceName,
      speakingSpeed: tpl.speakingSpeed,
      volume: tpl.volume,
      expressiveness: tpl.expressiveness,
      currentEmotion: 'calm',
      emotionIntensity: 0.4,
      isSpeaking: false,
      suspicionScores,
      trustScores,
      memories: [],
      strategicMemory: {
        keyEvidence: [],
        contradictions: [],
        alliances: [],
        suspectNotes: {},
      },
      ownClaims: [],
      suspectedKillers: [],
      currentTheory: '',
      privateNotes: [],
    };
  });

  return {
    matchId: `match_${Date.now()}_${Math.floor(rng() * 10000)}`,
    mode: options.mode,
    humanSeatId,
    humanRole,
    round: 1,
    phase: options.mode === 'player' ? 'role_reveal' : 'night_killer_chat',
    characters,
    nightActions: {
      killerProposals: {},
      killerTargetSeatId: null,
      doctorTargetSeatId: null,
      detectiveTargetSeatId: null,
      detectiveResult: null,
    },
    lastDoctorSavedSeatId: null,
    lastNightReport: null,
    discussionQueue: [],
    activeSpeakerSeatId: null,
    currentDialogue: null,
    dialogueLog: [],
    killerChatLog: [],
    matchSummary: '',
    votes: {},
    voteHistory: [],
    revoteCandidates: [],
    lastVoteOutcome: null,
    winner: null,
    winReasonAr: null,
    winReasonEn: null,
    startedAt: Date.now(),
  };
}

export function getAliveCharacters(match: MatchState): MatchCharacter[] {
  return match.characters.filter((c) => c.alive);
}

export function getAliveByRole(match: MatchState, role: Role): MatchCharacter[] {
  return match.characters.filter((c) => c.alive && c.role === role);
}

export function validateNightAction(
  match: MatchState,
  actorSeatId: number,
  targetSeatId: number,
  settings: GameSettings,
): { valid: boolean; reason?: string } {
  const actor = match.characters[actorSeatId];
  const target = match.characters[targetSeatId];
  if (!actor || !actor.alive) return { valid: false, reason: 'Actor is not alive.' };
  if (!target || !target.alive) return { valid: false, reason: 'Target is not alive.' };

  if (actor.role === 'killer') {
    if (target.role === 'killer') {
      return { valid: false, reason: 'Killers cannot target their partner.' };
    }
    return { valid: true };
  }

  if (actor.role === 'doctor') {
    if (!settings.doctorSelfSaveAllowed && actorSeatId === targetSeatId) {
      return { valid: false, reason: 'Self-protection is disabled.' };
    }
    if (
      !settings.doctorConsecutiveSaveAllowed &&
      match.lastDoctorSavedSeatId === targetSeatId
    ) {
      return { valid: false, reason: 'Cannot protect the same person twice in a row.' };
    }
    return { valid: true };
  }

  if (actor.role === 'detective') {
    if (actorSeatId === targetSeatId) {
      return { valid: false, reason: 'Detective cannot investigate themselves.' };
    }
    return { valid: true };
  }

  return { valid: false, reason: 'Civilians do not have a night action.' };
}

function clampScore(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

/**
 * Records a public statement into every surviving character's memory,
 * tracks the speaker's own claims & evolving killer theory, and applies suspicion/trust deltas.
 */
export function recordStatementMemory(
  match: MatchState,
  entry: DialogueEntry,
  options?: {
    stance?: DialogueStance;
    theory?: string;
    suspicionShift?: Array<{ seatId: number; delta: number }>;
  },
): MatchState {
  const stance: DialogueStance = options?.stance ?? entry.stance ?? 'observation';
  const targetChar = entry.targetSeatId !== undefined ? match.characters[entry.targetSeatId] : undefined;
  const targetLabel = targetChar ? ` -> ${targetChar.nameEn}` : '';
  const compactQuote = entry.text.length > 140 ? `${entry.text.slice(0, 137)}...` : entry.text;
  const memoryType =
    stance === 'accuse'
      ? 'accusation'
      : stance === 'defend'
        ? 'defense'
        : stance === 'claim_role'
          ? 'claim'
          : 'statement';

  const characters = match.characters.map((ch) => {
    if (!ch.alive) return ch;

    let updated: MatchCharacter = { ...ch };

    // Speaker records own claim, evolving theory & suspect note
    if (ch.seatId === entry.speakerSeatId) {
      const claimLine = `ج${entry.round} [${stance}${targetLabel}]: "${compactQuote}"`;
      updated.ownClaims = [...ch.ownClaims.slice(-7), claimLine];

      if (options?.theory && options.theory.trim()) {
        updated.currentTheory = options.theory.trim().slice(0, 180);
      }

      if (options?.suspicionShift && options.suspicionShift.length > 0) {
        const nextSusp = { ...ch.suspicionScores };
        const nextTrust = { ...ch.trustScores };
        for (const shift of options.suspicionShift) {
          if (shift.seatId !== ch.seatId && match.characters[shift.seatId]?.alive) {
            nextSusp[shift.seatId] = clampScore((nextSusp[shift.seatId] ?? 30) + shift.delta);
            nextTrust[shift.seatId] = clampScore((nextTrust[shift.seatId] ?? 45) - Math.round(shift.delta * 0.6));
          }
        }
        updated.suspicionScores = nextSusp;
        updated.trustScores = nextTrust;
      }

      const ranked = match.characters
        .filter((other) => other.alive && other.seatId !== ch.seatId)
        .map((other) => ({ seatId: other.seatId, score: updated.suspicionScores[other.seatId] ?? 25 }))
        .sort((a, b) => b.score - a.score);
      updated.suspectedKillers = ranked
        .filter((r) => r.score >= 42)
        .slice(0, 2)
        .map((r) => r.seatId);
    } else if (targetChar && targetChar.seatId === ch.seatId && stance === 'accuse') {
      const nextSusp = { ...ch.suspicionScores };
      const nextTrust = { ...ch.trustScores };
      nextSusp[entry.speakerSeatId] = clampScore((nextSusp[entry.speakerSeatId] ?? 30) + 12);
      nextTrust[entry.speakerSeatId] = clampScore((nextTrust[entry.speakerSeatId] ?? 45) - 10);
      updated.suspicionScores = nextSusp;
      updated.trustScores = nextTrust;
    }

    // Layer 1: Short-term exact dialogue memory (compact rolling window)
    updated.memories = [
      ...ch.memories.slice(-11),
      {
        round: entry.round,
        phase: entry.phase,
        speakerId: String(entry.speakerSeatId),
        speakerName: entry.speakerName,
        targetId: targetChar ? String(targetChar.seatId) : undefined,
        targetName: targetChar?.name,
        stance,
        summary: `ج${entry.round} ${entry.speakerName} [${stance}${targetLabel}]: "${compactQuote}"`,
        type: memoryType,
      },
    ];

    // Layer 2: Strategic memory (detect contradictions, alliances, key evidence!)
    const prevSm = ch.strategicMemory ?? { keyEvidence: [], contradictions: [], alliances: [], suspectNotes: {} };
    const nextSm = {
      keyEvidence: [...prevSm.keyEvidence],
      contradictions: [...prevSm.contradictions],
      alliances: [...prevSm.alliances],
      suspectNotes: { ...prevSm.suspectNotes },
    };

    if (stance === 'claim_role') {
      nextSm.keyEvidence = [...nextSm.keyEvidence.slice(-5), `ج${entry.round}: ${entry.speakerName} لمّح أو أعلن عن دوره: "${compactQuote.slice(0, 80)}"`];
    } else if (stance === 'accuse' && targetChar) {
      nextSm.suspectNotes[entry.speakerSeatId] = `ج${entry.round}: اتهم ${targetChar.name}`;
      // Detect reversal: speaker previously defended target!
      const defendedBefore = ch.memories.some(
        (m) => m.speakerId === String(entry.speakerSeatId) && m.targetId === String(targetChar.seatId) && (m.stance === 'defend' || m.stance === 'agree'),
      );
      if (defendedBefore) {
        nextSm.contradictions = [
          ...nextSm.contradictions.slice(-4),
          `تناقض ج${entry.round}: ${entry.speakerName} دافع عن ${targetChar.name} سابقاً ثم انقلب واتهمه!`,
        ];
      }
    } else if ((stance === 'defend' || stance === 'agree') && targetChar) {
      const accusedBefore = ch.memories.some(
        (m) => m.speakerId === String(entry.speakerSeatId) && m.targetId === String(targetChar.seatId) && m.stance === 'accuse',
      );
      if (accusedBefore) {
        nextSm.contradictions = [
          ...nextSm.contradictions.slice(-4),
          `تناقض ج${entry.round}: ${entry.speakerName} اتهم ${targetChar.name} سابقاً ثم دافع عنه بدون سبب واضح!`,
        ];
      } else {
        const pairNote = `تحالف محتمل ج${entry.round}: ${entry.speakerName} ساند ${targetChar.name}`;
        if (!nextSm.alliances.includes(pairNote)) {
          nextSm.alliances = [...nextSm.alliances.slice(-4), pairNote];
        }
      }
    }

    updated.strategicMemory = nextSm;
    return updated;
  });

  // Update rolling compact matchSummary only on high-signal role claims or strong accusations
  let nextSummary = match.matchSummary;
  if (stance === 'claim_role' || (stance === 'accuse' && targetChar)) {
    const line = stance === 'claim_role'
      ? `ج${entry.round}: ${entry.speakerName} أثار حديثاً عن دوره.`
      : `ج${entry.round}: ${entry.speakerName} وجّه اتهاماً مباشراً لـ ${targetChar?.name}.`;
    const parts = nextSummary ? nextSummary.split(' | ').slice(-5) : [];
    nextSummary = [...parts, line].join(' | ');
  }

  return {
    ...match,
    characters,
    matchSummary: nextSummary,
  };
}

export function summarizeVotingHistory(match: MatchState): string {
  if (match.voteHistory.length === 0) return 'No completed votes yet.';
  return match.voteHistory
    .slice(-4)
    .map((vr) => {
      const pairs = Object.entries(vr.votes).map(([voterStr, targetId]) => {
        const voter = match.characters[Number(voterStr)]?.nameEn ?? `#${voterStr}`;
        const target = match.characters[targetId]?.nameEn ?? `#${targetId}`;
        return `${voter}->${target}`;
      });
      const elim =
        vr.eliminatedSeatId !== null
          ? `Eliminated: ${match.characters[vr.eliminatedSeatId]?.nameEn}`
          : vr.tiedSeatIds.length > 1
            ? `Tie: ${vr.tiedSeatIds.map((id) => match.characters[id]?.nameEn).join('/')}`
            : 'No elimination';
      return `R${vr.round}${vr.isRevote ? ' (Revote)' : ''}: ${pairs.join(', ')} [${elim}]`;
    })
    .join('\n');
}

export function resolveNightPhase(match: MatchState): MatchState {
  const characters = match.characters.map((c) => ({ ...c }));
  const { killerTargetSeatId, doctorTargetSeatId, detectiveTargetSeatId } = match.nightActions;

  let killedSeatId: number | null = null;
  let savedSeatId: number | null = null;
  let textAr = 'عدّت الليلة بهدوء بدون ضحايا.';
  let textEn = 'Dawn breaks quietly. Nobody was killed last night.';

  if (killerTargetSeatId !== null && characters[killerTargetSeatId]?.alive) {
    if (doctorTargetSeatId === killerTargetSeatId) {
      savedSeatId = killerTargetSeatId;
      const savedName = characters[savedSeatId].nameEn;
      textAr = `القاتل هاجم ${characters[savedSeatId].name}، لكن الدكتور أنقذه في اللحظة الأخيرة!`;
      textEn = `A midnight attack hit ${savedName}, but the Doctor intervened just in time!`;
    } else {
      killedSeatId = killerTargetSeatId;
      characters[killedSeatId] = {
        ...characters[killedSeatId],
        alive: false,
        currentEmotion: 'fearful',
        eliminatedRound: match.round,
        eliminatedCause: 'murder',
      };
      textAr = `${characters[killedSeatId].name} اتقتل الليلة اللي فاتت!`;
      textEn = `Morning tragedy: ${characters[killedSeatId].nameEn} was killed during the night.`;
    }
  }

  let detectiveResult = null;
  if (detectiveTargetSeatId !== null && characters[detectiveTargetSeatId]) {
    const t = characters[detectiveTargetSeatId];
    detectiveResult = {
      targetSeatId: t.seatId,
      targetName: t.nameEn,
      isKiller: t.role === 'killer',
      round: match.round,
    };
  }

  for (const ch of characters) {
    const prevSm = ch.strategicMemory ?? { keyEvidence: [], contradictions: [], alliances: [], suspectNotes: {} };
    if (killedSeatId !== null) {
      const evLine = `ج${match.round}: ${characters[killedSeatId].name} اتقتل ليلاً.`;
      ch.memories = [
        ...ch.memories.slice(-11),
        {
          round: match.round,
          phase: 'morning_announcement',
          speakerId: 'system',
          speakerName: 'المضيف',
          targetId: String(killedSeatId),
          targetName: characters[killedSeatId].name,
          summary: evLine,
          type: 'death',
        },
      ];
      ch.strategicMemory = {
        ...prevSm,
        keyEvidence: [...prevSm.keyEvidence.slice(-5), evLine],
      };
    } else if (savedSeatId !== null) {
      const evLine = `ج${match.round}: حدثت محاولة قتل ليلاً لكن الطبيب أنقذ الضحية.`;
      ch.memories = [
        ...ch.memories.slice(-11),
        {
          round: match.round,
          phase: 'morning_announcement',
          speakerId: 'system',
          speakerName: 'المضيف',
          summary: evLine,
          type: 'statement',
        },
      ];
      ch.strategicMemory = {
        ...prevSm,
        keyEvidence: [...prevSm.keyEvidence.slice(-5), evLine],
      };
    }

    if (ch.role === 'detective' && detectiveResult) {
      ch.privateNotes = [
        ...ch.privateNotes,
        detectiveResult.isKiller
          ? `سر خاص (ج${match.round}): فحصت ${detectiveResult.targetName} (مقعد ${detectiveResult.targetSeatId}) ← قاتل مؤكد!`
          : `سر خاص (ج${match.round}): فحصت ${detectiveResult.targetName} (مقعد ${detectiveResult.targetSeatId}) ← بريء.`,
      ];
      ch.suspicionScores = { ...ch.suspicionScores };
      ch.trustScores = { ...ch.trustScores };
      if (detectiveResult.isKiller) {
        ch.suspicionScores[detectiveResult.targetSeatId] = 98;
        ch.trustScores[detectiveResult.targetSeatId] = 2;
        if (!ch.suspectedKillers.includes(detectiveResult.targetSeatId)) {
          ch.suspectedKillers = [detectiveResult.targetSeatId, ...ch.suspectedKillers].slice(0, 2);
        }
      } else {
        ch.suspicionScores[detectiveResult.targetSeatId] = 4;
        ch.trustScores[detectiveResult.targetSeatId] = 94;
      }
    }
  }

  const nightSummaryLine = killedSeatId !== null
    ? `ج${match.round}: قُتل ${characters[killedSeatId].name} ليلاً.`
    : savedSeatId !== null
      ? `ج${match.round}: الطبيب أنقذ هدف القتلة.`
      : `ج${match.round}: ليلة هادئة.`;
  const summaryParts = match.matchSummary ? match.matchSummary.split(' | ').slice(-5) : [];

  const nextState: MatchState = {
    ...match,
    characters,
    matchSummary: [...summaryParts, nightSummaryLine].join(' | '),
    lastDoctorSavedSeatId: doctorTargetSeatId,
    nightActions: {
      ...match.nightActions,
      detectiveResult,
    },
    lastNightReport: {
      killedSeatId,
      savedSeatId,
      textAr,
      textEn,
    },
    phase: 'morning_announcement',
  };

  return applyVictoryCheck(nextState);
}

export function buildDiscussionQueue(match: MatchState, rng: RngFn = Math.random): number[] {
  const alive = getAliveCharacters(match);
  const detective = alive.find((c) => c.role === 'detective');
  const others = shuffle(
    alive.filter((c) => !detective || c.seatId !== detective.seatId),
    rng,
  );
  // Detective opens morning discussion when alive
  return detective ? [detective.seatId, ...others.map((o) => o.seatId)] : others.map((o) => o.seatId);
}

export function tallyVotes(
  match: MatchState,
  votes: Record<number, number>,
  isRevote: boolean,
  tieBreakRule: 'revote' | 'no_elimination',
): VoteRecord {
  const tally: Record<number, number> = {};
  for (const [voterStr, targetSeatId] of Object.entries(votes)) {
    const voter = match.characters[Number(voterStr)];
    const target = match.characters[targetSeatId];
    if (!voter?.alive || !target?.alive) continue;
    tally[targetSeatId] = (tally[targetSeatId] ?? 0) + 1;
  }

  let maxVotes = 0;
  for (const count of Object.values(tally)) {
    if (count > maxVotes) maxVotes = count;
  }

  const leaders = Object.entries(tally)
    .filter(([, count]) => count === maxVotes && maxVotes > 0)
    .map(([seat]) => Number(seat));

  if (leaders.length === 1) {
    return {
      round: match.round,
      isRevote,
      votes: { ...votes },
      tally,
      eliminatedSeatId: leaders[0],
      tiedSeatIds: [],
    };
  }

  if (leaders.length > 1 && !isRevote && tieBreakRule === 'revote') {
    return {
      round: match.round,
      isRevote,
      votes: { ...votes },
      tally,
      eliminatedSeatId: null,
      tiedSeatIds: leaders,
    };
  }

  return {
    round: match.round,
    isRevote,
    votes: { ...votes },
    tally,
    eliminatedSeatId: null,
    tiedSeatIds: leaders,
  };
}

export function applyVoteOutcome(match: MatchState, outcome: VoteRecord): MatchState {
  const characters = match.characters.map((c) => ({ ...c }));
  if (outcome.eliminatedSeatId !== null && characters[outcome.eliminatedSeatId]?.alive) {
    const victim = characters[outcome.eliminatedSeatId];
    characters[outcome.eliminatedSeatId] = {
      ...victim,
      alive: false,
      currentEmotion: 'sad',
      eliminatedRound: match.round,
      eliminatedCause: 'vote',
    };
    const voterNames = Object.entries(outcome.votes)
      .filter(([, targetId]) => targetId === victim.seatId)
      .map(([voterStr]) => match.characters[Number(voterStr)]?.name ?? `#${voterStr}`);
    const voterList = voterNames.join('، ');
    const evLine = `ج${match.round}: خرج ${victim.name} بالتصويت (صوّت ضده: ${voterList}).`;

    for (const ch of characters) {
      const prevSm = ch.strategicMemory ?? { keyEvidence: [], contradictions: [], alliances: [], suspectNotes: {} };
      const extraContradictions = [...prevSm.contradictions];
      const extraAlliances = [...prevSm.alliances];

      // Detect statement-vs-vote contradiction (defended victim then voted against them!)
      for (const [voterStr, tId] of Object.entries(outcome.votes)) {
        const voterName = match.characters[Number(voterStr)]?.name;
        const targetName = match.characters[tId]?.name;
        if (voterName && targetName) {
          const defended = ch.memories.some(
            (m) => m.speakerId === voterStr && m.targetId === String(tId) && (m.stance === 'defend' || m.stance === 'agree'),
          );
          if (defended) {
            extraContradictions.push(`تناقض تصويت ج${match.round}: ${voterName} دافع عن ${targetName} ثم صوّت ضده!`);
          }
        }
      }
      if (voterNames.length >= 2) {
        extraAlliances.push(`تصويت مشترك ج${match.round}: ${voterNames.slice(0, 3).join(' و')} صوّتوا ضد ${victim.name}`);
      }

      ch.memories = [
        ...ch.memories.slice(-11),
        {
          round: match.round,
          phase: 'vote_result',
          speakerId: 'system',
          speakerName: 'التصويت',
          targetId: String(victim.seatId),
          targetName: victim.name,
          summary: evLine,
          type: 'vote',
        },
      ];
      ch.strategicMemory = {
        ...prevSm,
        keyEvidence: [...prevSm.keyEvidence.slice(-5), evLine],
        contradictions: extraContradictions.slice(-5),
        alliances: extraAlliances.slice(-5),
      };
    }
  }

  const voteSummaryLine = outcome.eliminatedSeatId !== null
    ? `ج${match.round}: طرد ${characters[outcome.eliminatedSeatId].name} بالتصويت.`
    : `ج${match.round}: تعادل في التصويت.`;
  const summaryParts = match.matchSummary ? match.matchSummary.split(' | ').slice(-5) : [];

  const nextState: MatchState = {
    ...match,
    characters,
    matchSummary: [...summaryParts, voteSummaryLine].join(' | '),
    voteHistory: [...match.voteHistory, outcome],
    lastVoteOutcome: outcome,
    revoteCandidates: outcome.eliminatedSeatId === null && !outcome.isRevote ? outcome.tiedSeatIds : [],
    phase:
      outcome.eliminatedSeatId === null && outcome.tiedSeatIds.length > 1 && !outcome.isRevote
        ? 'revote'
        : 'vote_result',
  };

  return outcome.eliminatedSeatId !== null ? applyVictoryCheck(nextState) : nextState;
}

export function checkVictoryCondition(match: MatchState): {
  winner: 'civilians' | 'killers' | null;
  reasonAr: string | null;
  reasonEn: string | null;
} {
  const alive = getAliveCharacters(match);
  const aliveKillers = alive.filter((c) => c.role === 'killer');
  const aliveNonKillers = alive.filter((c) => c.role !== 'killer');

  if (aliveKillers.length === 0) {
    return {
      winner: 'civilians',
      reasonAr: 'الأبرياء كشفوا وخرجوا القاتلين الاتنين!',
      reasonEn: 'Civilians win! Both Killers have been uncovered and eliminated.',
    };
  }

  if (aliveKillers.length >= aliveNonKillers.length) {
    return {
      winner: 'killers',
      reasonAr: 'القتلة سيطروا على الترابيزة!',
      reasonEn: 'Killers win! They now equal or outnumber the remaining players.',
    };
  }

  return { winner: null, reasonAr: null, reasonEn: null };
}

export function applyVictoryCheck(match: MatchState): MatchState {
  const check = checkVictoryCondition(match);
  if (check.winner) {
    return {
      ...match,
      winner: check.winner,
      winReasonAr: check.reasonAr,
      winReasonEn: check.reasonEn,
      phase: 'victory',
      endedAt: Date.now(),
      activeSpeakerSeatId: null,
    };
  }
  return match;
}

export function computeContextualReactions(
  match: MatchState,
  speakerSeatId: number,
  targetSeatId: number | undefined,
  speakerEmotion: Emotion,
  rng: RngFn = Math.random,
): Record<number, Emotion> {
  const reactions: Record<number, Emotion> = {};
  for (const ch of match.characters) {
    if (!ch.alive || ch.seatId === speakerSeatId) continue;
    const arch = PERSONALITY_ARCHETYPES[ch.primaryPersonality];

    if (targetSeatId === ch.seatId) {
      if (ch.role === 'killer' && ch.primaryPersonality !== 'aggressive') {
        // Killers try to stay composed or wryly sarcastic when pressured
        reactions[ch.seatId] = rng() < 0.5 ? 'calm' : 'sarcastic';
      } else if (ch.primaryPersonality === 'aggressive' || speakerEmotion === 'angry') {
        reactions[ch.seatId] = 'angry';
      } else if (ch.primaryPersonality === 'funny' || ch.primaryPersonality === 'manipulative') {
        reactions[ch.seatId] = 'sarcastic';
      } else if (ch.primaryPersonality === 'shy') {
        reactions[ch.seatId] = 'nervous';
      } else if (ch.primaryPersonality === 'emotional' || ch.primaryPersonality === 'dramatic') {
        reactions[ch.seatId] = 'surprised';
      } else {
        reactions[ch.seatId] = 'suspicious';
      }
      continue;
    }

    const suspicionOfSpeaker = ch.suspicionScores[speakerSeatId] ?? 25;
    if (speakerEmotion === 'laughing' && arch.aggressiveness < 0.65) {
      reactions[ch.seatId] = rng() < 0.6 ? 'happy' : 'sarcastic';
    } else if (speakerEmotion === 'sarcastic') {
      reactions[ch.seatId] = suspicionOfSpeaker > 55 ? 'suspicious' : rng() < 0.5 ? 'happy' : 'calm';
    } else if (speakerEmotion === 'angry') {
      reactions[ch.seatId] = suspicionOfSpeaker > 55 ? 'suspicious' : 'surprised';
    } else if (speakerEmotion === 'sad' || speakerEmotion === 'fearful') {
      reactions[ch.seatId] = ch.primaryPersonality === 'emotional' ? 'sad' : 'suspicious';
    } else if (suspicionOfSpeaker > 65) {
      reactions[ch.seatId] = 'suspicious';
    } else {
      reactions[ch.seatId] = 'calm';
    }
  }
  return reactions;
}

export function chooseFallbackAiVote(
  match: MatchState,
  voter: MatchCharacter,
  candidates: number[],
  rng: RngFn = Math.random,
): number {
  const validCandidates = candidates.filter((id) => {
    const ch = match.characters[id];
    if (!ch || !ch.alive || id === voter.seatId) return false;
    if (voter.role === 'killer' && ch.role === 'killer') return false;
    return true;
  });
  const fallbackPool =
    validCandidates.length > 0
      ? validCandidates
      : match.characters.filter((c) => c.alive && c.seatId !== voter.seatId).map((c) => c.seatId);

  if (fallbackPool.length === 0) return voter.seatId;

  let best = fallbackPool[0];
  let bestScore = -999;
  for (const targetId of fallbackPool) {
    const noise = rng() * 14;
    const score = (voter.suspicionScores[targetId] ?? 30) - (voter.trustScores[targetId] ?? 40) * 0.4 + noise;
    if (score > bestScore) {
      bestScore = score;
      best = targetId;
    }
  }
  return best;
}

/**
 * Strips private fields so a character's reasoning prompt NEVER sees unauthorized secrets.
 * Keeps context compact and structured for fast, intelligent low-latency streaming.
 */
export function buildAgentPublicAndPrivateContext(
  match: MatchState,
  seatId: number,
) {
  const actor = match.characters[seatId];
  const aliveList = match.characters
    .filter((c) => c.alive)
    .map((c) => ({
      seatId: c.seatId,
      name: c.nameEn,
      nativeName: c.name,
      gender: c.gender,
      nationality: c.nationality,
      nativeLanguage: c.nativeLanguage,
    }));
  const deadList = match.characters
    .filter((c) => !c.alive)
    .map((c) => ({
      seatId: c.seatId,
      name: c.nameEn,
      cause: c.eliminatedCause,
      round: c.eliminatedRound,
    }));

  const partnerKiller =
    actor.role === 'killer'
      ? match.characters.find((c) => c.role === 'killer' && c.seatId !== actor.seatId)
      : undefined;

  return {
    round: match.round,
    phase: match.phase,
    matchSummary: match.matchSummary || 'بداية المباراة — لم تُسجل أدلة حاسمة بعد.',
    self: {
      seatId: actor.seatId,
      name: actor.name,
      nativeName: actor.name,
      gender: actor.gender,
      nationality: actor.nationality,
      countryCode: actor.countryCode,
      nativeLanguage: actor.nativeLanguage,
      languageCode: actor.languageCode,
      textDirection: actor.textDirection,
      dialectHint: actor.dialectHint,
      role: actor.role,
      primaryPersonality: actor.primaryPersonality,
      secondaryPersonality: actor.secondaryPersonality,
      partnerKiller: partnerKiller
        ? { seatId: partnerKiller.seatId, name: partnerKiller.name, alive: partnerKiller.alive }
        : null,
      privateNotes: actor.privateNotes.slice(-6),
      ownClaims: actor.ownClaims.slice(-4),
      suspectedKillers: actor.suspectedKillers.map((id) => ({
        seatId: id,
        name: match.characters[id]?.name ?? `#${id}`,
        suspicion: actor.suspicionScores[id] ?? 50,
      })),
      currentTheory: actor.currentTheory,
      // Layer 1: Compact short-term memories
      memories: actor.memories.slice(-6).map((m) => m.summary),
      // Layer 2: Strategic evidence, contradictions & voting alignments
      strategicMemory: {
        keyEvidence: (actor.strategicMemory?.keyEvidence ?? []).slice(-4),
        contradictions: (actor.strategicMemory?.contradictions ?? []).slice(-4),
        alliances: (actor.strategicMemory?.alliances ?? []).slice(-3),
        suspectNotes: actor.strategicMemory?.suspectNotes ?? {},
      },
      suspicionScores: actor.suspicionScores,
      trustScores: actor.trustScores,
    },
    alivePlayers: aliveList,
    eliminatedPlayers: deadList,
    votingHistorySummary: summarizeVotingHistory(match),
    recentPublicDialogue: match.dialogueLog.slice(-6).map((d) => {
      const sp = match.characters[d.speakerSeatId];
      const tgt = d.targetSeatId !== undefined ? match.characters[d.targetSeatId] : undefined;
      return {
        round: d.round,
        speaker: sp?.name ?? d.speakerName,
        nationality: sp?.nationality ?? '',
        language: sp?.nativeLanguage ?? '',
        seatId: d.speakerSeatId,
        text: d.text,
        emotion: d.speech.emotion,
        stance: d.stance ?? 'observation',
        targetSeatId: d.targetSeatId,
        targetName: tgt?.name,
      };
    }),
    killerPrivateChat:
      actor.role === 'killer'
        ? match.killerChatLog.slice(-4).map((d) => ({
            speaker: match.characters[d.speakerSeatId]?.name ?? d.speakerName,
            text: d.text,
          }))
        : [],
  };
}
