import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyVoteOutcome,
  assignRoles,
  buildAgentPublicAndPrivateContext,
  checkVictoryCondition,
  computeContextualReactions,
  createInitialMatch,
  resolveNightPhase,
  selectRandomizedCast,
  tallyVotes,
  validateNightAction,
} from './rules';
import { DEFAULT_CHARACTER_POOL, DEFAULT_SETTINGS, GEMINI_MODEL_REGISTRY } from './catalog';

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('random character cast always includes both male and female characters across matches', () => {
  const seenDistributions = new Set<string>();
  for (let i = 1; i <= 25; i++) {
    const cast = selectRandomizedCast(DEFAULT_CHARACTER_POOL, 8, seededRng(i * 1337));
    assert.equal(cast.length, 8);
    const males = cast.filter((c) => c.gender === 'male').length;
    const females = cast.filter((c) => c.gender === 'female').length;
    assert.ok(males >= 2, `Expected at least 2 males, got ${males}`);
    assert.ok(females >= 2, `Expected at least 2 females, got ${females}`);
    seenDistributions.add(`${males}M/${females}F`);
  }
  assert.ok(seenDistributions.size >= 3, `Expected varied gender mixes, got ${[...seenDistributions].join(', ')}`);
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

test('night resolution handles doctor save vs successful murder and updates detective private notes only', () => {
  let match = createInitialMatch({ mode: 'spectator', settings: DEFAULT_SETTINGS, rng: seededRng(99) });
  const killers = match.characters.filter((c) => c.role === 'killer');
  const doctor = match.characters.find((c) => c.role === 'doctor')!;
  const detective = match.characters.find((c) => c.role === 'detective')!;
  const civilian = match.characters.find((c) => c.role === 'civilian')!;

  // Doctor saves killer's target
  match.nightActions.killerTargetSeatId = civilian.seatId;
  match.nightActions.doctorTargetSeatId = civilian.seatId;
  match.nightActions.detectiveTargetSeatId = killers[0].seatId;

  const savedResult = resolveNightPhase(match);
  assert.equal(savedResult.characters[civilian.seatId].alive, true);
  assert.equal(savedResult.lastNightReport?.savedSeatId, civilian.seatId);
  assert.equal(savedResult.lastNightReport?.killedSeatId, null);
  assert.equal(savedResult.nightActions.detectiveResult?.isKiller, true);

  // Secret isolation: civilian context never sees detective notes or killer chat
  const civCtx = buildAgentPublicAndPrivateContext(savedResult, civilian.seatId);
  assert.equal(civCtx.self.partnerKiller, null);
  assert.equal(civCtx.self.privateNotes.length, 0);
  assert.equal(civCtx.killerPrivateChat.length, 0);

  // Detective context sees own investigation note
  const detCtx = buildAgentPublicAndPrivateContext(savedResult, detective.seatId);
  assert.equal(detCtx.self.privateNotes.length, 1);

  // Doctor self-save validation check
  const noSelf = validateNightAction(match, doctor.seatId, doctor.seatId, {
    ...DEFAULT_SETTINGS,
    doctorSelfSaveAllowed: false,
  });
  assert.equal(noSelf.valid, false);
});

test('voting tie triggers revote and victory conditions trigger accurately', () => {
  let match = createInitialMatch({ mode: 'spectator', settings: DEFAULT_SETTINGS, rng: seededRng(123) });
  const tieVotes: Record<number, number> = { 0: 2, 1: 2, 3: 4, 5: 4 };
  const tieOutcome = tallyVotes(match, tieVotes, false, 'revote');
  assert.equal(tieOutcome.eliminatedSeatId, null);
  assert.deepEqual(tieOutcome.tiedSeatIds.sort(), [2, 4]);

  const afterTie = applyVoteOutcome(match, tieOutcome);
  assert.equal(afterTie.phase, 'revote');

  // Civilians win when both killers eliminated
  const allKillersDead = {
    ...match,
    characters: match.characters.map((c) => (c.role === 'killer' ? { ...c, alive: false } : c)),
  };
  assert.equal(checkVictoryCondition(allKillersDead).winner, 'civilians');

  // Killers win when killers >= non-killers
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
  assert.equal(reactions[0], undefined); // speaker excluded
  assert.ok(reactions[2] !== undefined); // accused reacts
  assert.equal(Object.keys(reactions).length, 7);
});
