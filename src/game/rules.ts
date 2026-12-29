import {
  DEFAULT_CHARACTER_POOL,
  GEMINI_MODEL_REGISTRY,
  PERSONALITY_ARCHETYPES,
  VOICE_PROFILES,
} from './catalog';
import {
  CharacterTemplate,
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
 * Picks 8 characters ensuring a randomized male/female mix that NEVER excludes either gender.
 * Distribution varies across matches between 2M/6F, 3M/5F, 4M/4F, 5M/3F, 6M/2F.
 */
export function selectRandomizedCast(
  pool: CharacterTemplate[],
  count = 8,
  rng: RngFn = Math.random,
): CharacterTemplate[] {
  const males = shuffle(pool.filter((c) => c.gender === 'male'), rng);
  const females = shuffle(pool.filter((c) => c.gender === 'female'), rng);

  if (males.length === 0 || females.length === 0 || pool.length <= count) {
    return shuffle(pool, rng).slice(0, count);
  }

  // Randomize male count between max(2, count - females.length) and min(count - 2, males.length)
  const minMales = Math.max(1, Math.min(2, males.length), count - females.length);
  const maxMales = Math.min(males.length, Math.max(count - 2, count - females.length), count - 1);
  const maleCount = minMales + Math.floor(rng() * Math.max(1, maxMales - minMales + 1));
  const femaleCount = count - maleCount;

  const picked = [...males.slice(0, maleCount), ...females.slice(0, femaleCount)];
  // Fill any remainder if pool was skewed
  if (picked.length < count) {
    const usedIds = new Set(picked.map((p) => p.id));
    const leftovers = shuffle(pool.filter((c) => !usedIds.has(c.id)), rng);
    picked.push(...leftovers.slice(0, count - picked.length));
  }

  return shuffle(picked, rng);
}

/**
 * Assigns standard 8-player Mafia roles: 2 Killers, 1 Doctor, 1 Detective, 4 Civilians.
 * Completely independent of gender and personality.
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

  // Choose AI text model (strict capability check)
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

  // Choose TTS voice model (strict capability check: never assign live-only or STT-only!)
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
    // Personality-based: expressive personalities prefer gemini-3.8-flash-tts (vocal bursts)
    const expressiveSet: PersonalityArchetypeId[] = [
      'funny',
      'dramatic',
      'emotional',
      'aggressive',
      'sarcastic' as PersonalityArchetypeId,
    ];
    const expressiveModel = ttsModels.find((m) => m.capabilities.vocalBursts);
    const fastModel = ttsModels.find((m) => m.id === 'gemini-3.8-flash-lite-tts');
    if (expressiveSet.includes(primaryPersonality) && expressiveModel) {
      voiceModel = expressiveModel.id;
    } else if (fastModel) {
      voiceModel = fastModel.id;
    }
  }

  // Choose voice identity (distinct per character when possible, respecting gender fit)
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
    // Keep character's default personality 50% of time or randomize for fresh variety
    const randomizePersonality = rng() < 0.55;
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
        suspicionScores[s] = 20 + Math.floor(rng() * 16);
        trustScores[s] = 42 + Math.floor(rng() * 18);
      }
    }

    const isHuman = humanSeatId === seatId;
    return {
      seatId,
      templateId: tpl.id,
      name: isHuman ? `أنت (${tpl.name})` : tpl.name,
      nameEn: isHuman ? `You (${tpl.nameEn})` : tpl.nameEn,
      gender: tpl.gender,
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

export function resolveNightPhase(match: MatchState): MatchState {
  const characters = match.characters.map((c) => ({ ...c }));
  const { killerTargetSeatId, doctorTargetSeatId, detectiveTargetSeatId } = match.nightActions;

  let killedSeatId: number | null = null;
  let savedSeatId: number | null = null;
  let textAr = 'الليل عدّى بهدوء من غير ما حد يتأذي.';
  let textEn = 'The night passed quietly without any casualties.';

  if (killerTargetSeatId !== null && characters[killerTargetSeatId]?.alive) {
    if (doctorTargetSeatId === killerTargetSeatId) {
      savedSeatId = killerTargetSeatId;
      const savedName = characters[savedSeatId].name;
      textAr = `القاتل حاول يخلص على ${savedName} بالليل، لكن الدكتور لحقه وأنقذه في آخر لحظة!`;
      textEn = `The killer attacked ${characters[savedSeatId].nameEn}, but the Doctor saved them just in time!`;
    } else {
      killedSeatId = killerTargetSeatId;
      characters[killedSeatId] = {
        ...characters[killedSeatId],
        alive: false,
        currentEmotion: 'fearful',
        eliminatedRound: match.round,
        eliminatedCause: 'murder',
      };
      textAr = `للأسف صحينا الصبح على خبر وحش... ${characters[killedSeatId].name} اتقتل الليلة اللي فاتت!`;
      textEn = `Tragic morning news... ${characters[killedSeatId].nameEn} was killed last night!`;
    }
  }

  let detectiveResult = null;
  if (detectiveTargetSeatId !== null && characters[detectiveTargetSeatId]) {
    const t = characters[detectiveTargetSeatId];
    detectiveResult = {
      targetSeatId: t.seatId,
      targetName: t.name,
      isKiller: t.role === 'killer',
      round: match.round,
    };
  }

  // Record public death memory (never revealing killer identity!)
  for (const ch of characters) {
    if (killedSeatId !== null) {
      ch.memories = [
        ...ch.memories,
        {
          round: match.round,
          phase: 'morning_announcement',
          speakerId: 'system',
          speakerName: 'الراوي',
          targetId: String(killedSeatId),
          summary: `${characters[killedSeatId].name} اتقتل في الجولة ${match.round}`,
          type: 'death',
        },
      ];
    }
    if (ch.role === 'detective' && detectiveResult) {
      ch.privateNotes = [
        ...ch.privateNotes,
        detectiveResult.isKiller
          ? `سر (الجولة ${match.round}): فحصت ${detectiveResult.targetName} وطلع قاتل!`
          : `سر (الجولة ${match.round}): فحصت ${detectiveResult.targetName} وطلع بريء.`,
      ];
      ch.suspicionScores = { ...ch.suspicionScores };
      ch.trustScores = { ...ch.trustScores };
      if (detectiveResult.isKiller) {
        ch.suspicionScores[detectiveResult.targetSeatId] = 98;
        ch.trustScores[detectiveResult.targetSeatId] = 2;
      } else {
        ch.suspicionScores[detectiveResult.targetSeatId] = 5;
        ch.trustScores[detectiveResult.targetSeatId] = 92;
      }
    }
  }

  const nextState: MatchState = {
    ...match,
    characters,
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
  // Detective can initiate discussion when alive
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

  // Tie case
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
    for (const ch of characters) {
      ch.memories = [
        ...ch.memories,
        {
          round: match.round,
          phase: 'vote_result',
          speakerId: 'system',
          speakerName: 'التصويت',
          targetId: String(victim.seatId),
          summary: `الأغلبية صوتت ضد ${victim.name} واتطرد في الجولة ${match.round}`,
          type: 'vote',
        },
      ];
    }
  }

  const nextState: MatchState = {
    ...match,
    characters,
    voteHistory: [...match.voteHistory, outcome],
    lastVoteOutcome: outcome,
    revoteCandidates: outcome.eliminatedSeatId === null && !outcome.isRevote ? outcome.tiedSeatIds : [],
    phase: outcome.eliminatedSeatId === null && outcome.tiedSeatIds.length > 1 && !outcome.isRevote ? 'revote' : 'vote_result',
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
      reasonAr: 'مبروك! الأبرياء قدروا يكشفوا ويخرجوا القاتلين الاتنين!',
      reasonEn: 'Civilians win! Both Killers have been eliminated.',
    };
  }

  if (aliveKillers.length >= aliveNonKillers.length) {
    return {
      winner: 'killers',
      reasonAr: 'القتلة سيطروا على الترابيزة! عددهم بقى قد أو أكتر من الباقيين!',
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
      // Directly accused/targeted!
      if (ch.primaryPersonality === 'aggressive' || speakerEmotion === 'angry') {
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
    if (speakerEmotion === 'laughing' && arch.aggressiveness < 0.6) {
      reactions[ch.seatId] = rng() < 0.55 ? 'happy' : 'confused';
    } else if (speakerEmotion === 'angry') {
      reactions[ch.seatId] = suspicionOfSpeaker > 55 ? 'suspicious' : 'surprised';
    } else if (speakerEmotion === 'sad' || speakerEmotion === 'fearful') {
      reactions[ch.seatId] = ch.primaryPersonality === 'emotional' ? 'sad' : 'suspicious';
    } else if (suspicionOfSpeaker > 65) {
      reactions[ch.seatId] = 'suspicious';
    } else if (ch.primaryPersonality === 'funny' && rng() < 0.35) {
      reactions[ch.seatId] = 'sarcastic';
    } else if (ch.primaryPersonality === 'observant') {
      reactions[ch.seatId] = 'calm';
    } else {
      const pick = arch.preferredEmotions[Math.floor(rng() * arch.preferredEmotions.length)];
      reactions[ch.seatId] = pick ?? 'calm';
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
  const fallbackPool = validCandidates.length > 0
    ? validCandidates
    : match.characters.filter((c) => c.alive && c.seatId !== voter.seatId).map((c) => c.seatId);

  if (fallbackPool.length === 0) return voter.seatId;

  let best = fallbackPool[0];
  let bestScore = -999;
  for (const targetId of fallbackPool) {
    const noise = rng() * 20;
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
 */
export function buildAgentPublicAndPrivateContext(
  match: MatchState,
  seatId: number,
) {
  const actor = match.characters[seatId];
  const aliveList = match.characters
    .filter((c) => c.alive)
    .map((c) => ({ seatId: c.seatId, name: c.name, gender: c.gender }));
  const deadList = match.characters
    .filter((c) => !c.alive)
    .map((c) => ({ seatId: c.seatId, name: c.name, cause: c.eliminatedCause, round: c.eliminatedRound }));

  const partnerKiller =
    actor.role === 'killer'
      ? match.characters.find((c) => c.role === 'killer' && c.seatId !== actor.seatId)
      : undefined;

  return {
    round: match.round,
    phase: match.phase,
    self: {
      seatId: actor.seatId,
      name: actor.name,
      gender: actor.gender,
      role: actor.role,
      primaryPersonality: actor.primaryPersonality,
      secondaryPersonality: actor.secondaryPersonality,
      partnerKiller: partnerKiller
        ? { seatId: partnerKiller.seatId, name: partnerKiller.name, alive: partnerKiller.alive }
        : null,
      privateNotes: actor.privateNotes,
      memories: actor.memories.slice(-12),
      suspicionScores: actor.suspicionScores,
      trustScores: actor.trustScores,
    },
    alivePlayers: aliveList,
    eliminatedPlayers: deadList,
    recentPublicDialogue: match.dialogueLog.slice(-10).map((d) => ({
      speaker: d.speakerName,
      seatId: d.speakerSeatId,
      text: d.text,
      emotion: d.speech.emotion,
      targetSeatId: d.targetSeatId,
    })),
    killerPrivateChat:
      actor.role === 'killer'
        ? match.killerChatLog.slice(-6).map((d) => ({ speaker: d.speakerName, text: d.text }))
        : [],
  };
}
