import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyVoteOutcome,
  assignRoles,
  buildAgentPublicAndPrivateContext,
  buildDiscussionQueue,
  checkVictoryCondition,
  computeContextualReactions,
  createInitialMatch,
  recordStatementMemory,
  resolveNightPhase,
  selectRandomizedCast,
  summarizeVotingHistory,
  tallyVotes,
  validateNightAction,
} from './rules';
import { DEFAULT_CHARACTER_POOL, DEFAULT_SETTINGS, GEMINI_MODEL_REGISTRY } from './catalog';

const ARAB_COUNTRY_CODES = new Set([
  'EG', 'SA', 'JO', 'LB', 'SY', 'KW', 'MA', 'IQ', 'PS', 'DZ', 'TN', 'AE',
]);

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('character pool contains ONLY Arab countries across 12 Arab dialects with RTL Arabic names', () => {
  assert.ok(DEFAULT_CHARACTER_POOL.length >= 24, `Expected 24 Arab characters, got ${DEFAULT_CHARACTER_POOL.length}`);
  const poolCountries = new Set<string>();
  for (const ch of DEFAULT_CHARACTER_POOL) {
    assert.ok(
      ARAB_COUNTRY_CODES.has(ch.countryCode),
      `Unexpected non-Arab countryCode: ${ch.countryCode} (${ch.name})`,
    );
    assert.ok(ch.languageCode.startsWith('ar-'), `Expected Arabic BCP-47 code for ${ch.name}, got ${ch.languageCode}`);
    assert.equal(ch.textDirection, 'rtl', `Expected RTL direction for ${ch.name}`);
    poolCountries.add(ch.countryCode);
  }
  assert.equal(poolCountries.size, 12, `Expected 12 distinct Arab countries, got ${poolCountries.size}`);
});

test('random Pan-Arab cast selects 8 distinct Arab countries with balanced M/F mix across matches', () => {
  const seenDistributions = new Set<string>();
  const seenCountries = new Set<string>();
  for (let i = 1; i <= 25; i++) {
    const cast = selectRandomizedCast(DEFAULT_CHARACTER_POOL, 8, seededRng(i * 1337));
    assert.equal(cast.length, 8);
    const countries = new Set(cast.map((c) => c.countryCode));
    assert.equal(countries.size, 8, `Expected 8 unique Arab countries, got ${[...countries].join(', ')}`);
    for (const cc of countries) {
      assert.ok(ARAB_COUNTRY_CODES.has(cc), `Foreign country slipped into cast: ${cc}`);
      seenCountries.add(cc);
    }

    const males = cast.filter((c) => c.gender === 'male').length;
    const females = cast.filter((c) => c.gender === 'female').length;
    assert.ok(males >= 2, `Expected at least 2 males, got ${males}`);
    assert.ok(females >= 2, `Expected at least 2 females, got ${females}`);
    seenDistributions.add(`${males}M/${females}F`);
  }
  assert.ok(seenDistributions.size >= 3, `Expected varied gender mixes, got ${[...seenDistributions].join(', ')}`);
  assert.ok(seenCountries.size >= 11, `Expected rich Arab country rotation, got ${[...seenCountries].join(', ')}`);
});

test('roles are always 2 killers, 1 doctor, 1 detective, 4 civilians and respect human role choice', () => {
  const roles = assignRoles(8, { humanSeatId: 0, humanRole: 'detective', rng: seededRng(42) });
  assert.equal(roles[0], 'detective');
  assert.equal(roles.filter((r) => r === 'killer').length, 2);
  assert.equal(roles.filter((r) => r === 'doctor').length, 1);
  assert.equal(roles.filter((r) => r === 'detective').length, 1);
  assert.equal(roles.filter((r) => r === 'civilian').length, 4);
});

test('capability-aware assignment never assigns live-only or STT-only models to TTS or text slots', () => {
  const badSettings = {
    ...DEFAULT_SETTINGS,
    enabledVoiceModels: ['gemini-4-live', 'gemini-3.5-transcribe', 'gemini-3.8-flash-tts'],
    enabledTextModels: ['gemini-3.5-transcribe', 'gemini-helium'],
  };
  const match = createInitialMatch({
    mode: 'spectator',
    settings: badSettings,
    registry: GEMINI_MODEL_REGISTRY,
    rng: seededRng(7),
  });
  for (const ch of match.characters) {
    assert.equal(ch.voiceModel, 'gemini-3.8-flash-tts');
    assert.equal(ch.aiModel, 'gemini-helium');
  }
});

test('two-layer memory tracks own claims, contradictions, alliances, role evidence, and matchSummary', () => {
  let match = createInitialMatch({ mode: 'spectator', settings: DEFAULT_SETTINGS, rng: seededRng(101) });
  const speaker = match.characters[1];
  const target = match.characters[3];
  const ally = match.characters[2];

  // 1) Speaker defends target first (should log alliance note)
  match = recordStatementMemory(
    match,
    {
      id: 'd0',
      round: 1,
      phase: 'discussion_1',
      speakerSeatId: speaker.seatId,
      speakerName: speaker.name,
      speakerGender: speaker.gender,
      targetSeatId: target.seatId,
      text: `أنا مقتنع إن ${target.name} بريء وكلامه واضح.`,
      textDirection: 'rtl',
      speech: {
        emotion: 'calm',
        intensity: 0.6,
        speed: 1,
        deliveryStyle: 'supportive',
        vocalTag: 'none',
      },
      stance: 'defend',
      isPrivate: false,
      visibility: 'public',
      timestamp: Date.now(),
    },
    { stance: 'defend' },
  );

  assert.ok(
    match.characters[ally.seatId].strategicMemory.alliances.length >= 1,
    'Expected defending another player to record a strategic alliance note',
  );

  // 2) Speaker reverses and accuses the exact same target (should detect statement reversal contradiction!)
  match = recordStatementMemory(
    match,
    {
      id: 'd1',
      round: 1,
      phase: 'discussion_2',
      speakerSeatId: speaker.seatId,
      speakerName: speaker.name,
      speakerGender: speaker.gender,
      targetSeatId: target.seatId,
      text: `${target.name} تهرب من السؤال وغير كلامه تماماً!`,
      textDirection: 'rtl',
      speech: {
        emotion: 'suspicious',
        intensity: 0.75,
        speed: 1,
        deliveryStyle: 'probing',
        vocalTag: 'none',
      },
      stance: 'accuse',
      isPrivate: false,
      visibility: 'public',
      timestamp: Date.now(),
    },
    {
      stance: 'accuse',
      theory: `${target.name} is deflecting.`,
      suspicionShift: [{ seatId: target.seatId, delta: 28 }],
    },
  );

  assert.equal(match.characters[speaker.seatId].ownClaims.length, 2);
  assert.equal(match.characters[speaker.seatId].currentTheory, `${target.name} is deflecting.`);
  assert.ok(match.characters[speaker.seatId].suspicionScores[target.seatId] >= 48);
  assert.ok(match.characters[target.seatId].memories.length === 2);
  assert.ok(
    match.characters[ally.seatId].strategicMemory.contradictions.length >= 1,
    'Expected defend->accuse reversal to be flagged in strategicMemory.contradictions',
  );
  assert.ok(match.matchSummary.length > 0, 'Expected compact matchSummary to update on accusation');

  // 3) Role claim enters keyEvidence
  match = recordStatementMemory(
    match,
    {
      id: 'd2',
      round: 1,
      phase: 'discussion_2',
      speakerSeatId: ally.seatId,
      speakerName: ally.name,
      speakerGender: ally.gender,
      text: 'عندي دليل مهم من الليلة الماضية.',
      textDirection: 'rtl',
      speech: { emotion: 'confident', intensity: 0.8, speed: 1, deliveryStyle: 'calm', vocalTag: 'none' },
      stance: 'claim_role',
      isPrivate: false,
      visibility: 'public',
      timestamp: Date.now(),
    },
    { stance: 'claim_role' },
  );
  assert.ok(match.characters[0].strategicMemory.keyEvidence.length >= 1);

  // 4) Vote outcome populates votingHistorySummary and detects statement-vs-vote contradiction
  const voteRec = tallyVotes(match, { 0: 3, 1: 3, 2: 3, 4: 1 }, false, 'revote');
  match = applyVoteOutcome(match, voteRec);
  const summary = summarizeVotingHistory(match);
  assert.ok(summary.includes('R1:'));
  assert.ok(summary.includes(`Eliminated: ${match.characters[3].nameEn}`));

  const ctx = buildAgentPublicAndPrivateContext(match, 1);
  assert.equal(ctx.self.ownClaims.length, 2);
  assert.ok(ctx.self.strategicMemory.contradictions.length >= 1);
  assert.ok(ctx.matchSummary.length > 0);
  assert.ok(ctx.votingHistorySummary.includes('R1:'));
});

test('detective opens morning discussion when alive and night secrets stay strictly isolated', () => {
  let match = createInitialMatch({ mode: 'spectator', settings: DEFAULT_SETTINGS, rng: seededRng(99) });
  const killers = match.characters.filter((c) => c.role === 'killer');
  const doctor = match.characters.find((c) => c.role === 'doctor')!;
  const detective = match.characters.find((c) => c.role === 'detective')!;
  const civilian = match.characters.find((c) => c.role === 'civilian')!;

  match.nightActions.killerTargetSeatId = civilian.seatId;
  match.nightActions.doctorTargetSeatId = civilian.seatId;
  match.nightActions.detectiveTargetSeatId = killers[0].seatId;

  const savedResult = resolveNightPhase(match);
  assert.equal(savedResult.characters[civilian.seatId].alive, true);
  assert.equal(savedResult.lastNightReport?.savedSeatId, civilian.seatId);
  assert.equal(savedResult.lastNightReport?.killedSeatId, null);
  assert.equal(savedResult.nightActions.detectiveResult?.isKiller, true);

  const queue = buildDiscussionQueue(savedResult, seededRng(3));
  assert.equal(queue[0], detective.seatId, 'Detective should open morning discussion when alive');

  const civCtx = buildAgentPublicAndPrivateContext(savedResult, civilian.seatId);
  assert.equal(civCtx.self.partnerKiller, null);
  assert.equal(civCtx.self.privateNotes.length, 0);
  assert.equal(civCtx.killerPrivateChat.length, 0);
  assert.ok(
    !JSON.stringify(civCtx.self.strategicMemory).includes(killers[0].name) ||
      !JSON.stringify(civCtx.self.strategicMemory).includes('قاتل'),
    'Civilian strategicMemory must never leak detective investigation result',
  );

  const detCtx = buildAgentPublicAndPrivateContext(savedResult, detective.seatId);
  assert.equal(detCtx.self.privateNotes.length, 1);

  const noSelf = validateNightAction(match, doctor.seatId, doctor.seatId, {
    ...DEFAULT_SETTINGS,
    doctorSelfSaveAllowed: false,
  });
  assert.equal(noSelf.valid, false);
});

test('voting tie triggers revote and victory conditions trigger accurately', () => {
  const match = createInitialMatch({ mode: 'spectator', settings: DEFAULT_SETTINGS, rng: seededRng(123) });
  const tieVotes: Record<number, number> = { 0: 2, 1: 2, 3: 4, 5: 4 };
  const tieOutcome = tallyVotes(match, tieVotes, false, 'revote');
  assert.equal(tieOutcome.eliminatedSeatId, null);
  assert.deepEqual(tieOutcome.tiedSeatIds.sort(), [2, 4]);

  const afterTie = applyVoteOutcome(match, tieOutcome);
  assert.equal(afterTie.phase, 'revote');

  const allKillersDead = {
    ...match,
    characters: match.characters.map((c) => (c.role === 'killer' ? { ...c, alive: false } : c)),
  };
  assert.equal(checkVictoryCondition(allKillersDead).winner, 'civilians');

  const killerSeats = match.characters.filter((c) => c.role === 'killer').map((c) => c.seatId);
  const nonKillers = match.characters.filter((c) => c.role !== 'killer').map((c) => c.seatId);
  const endgame = {
    ...match,
    characters: match.characters.map((c) =>
      killerSeats.includes(c.seatId) || c.seatId === nonKillers[0] || c.seatId === nonKillers[1]
        ? { ...c, alive: true }
        : { ...c, alive: false },
    ),
  };
  assert.equal(checkVictoryCondition(endgame).winner, 'killers');
});

test('contextual listening reactions produce distinct reactions for accused vs observers', () => {
  const match = createInitialMatch({ mode: 'spectator', settings: DEFAULT_SETTINGS, rng: seededRng(55) });
  const reactions = computeContextualReactions(match, 0, 2, 'angry', seededRng(12));
  assert.equal(reactions[0], undefined);
  assert.ok(reactions[2] !== undefined);
  assert.equal(Object.keys(reactions).length, 7);
});
