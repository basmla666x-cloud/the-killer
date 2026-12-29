export type Role = 'killer' | 'doctor' | 'detective' | 'civilian';

export type Gender = 'male' | 'female';

export type GameMode = 'spectator' | 'player';

export type AppScreen = 'title' | 'mode_select' | 'playing' | 'paused' | 'gameover' | 'settings' | 'characters' | 'history' | 'about';

export type GamePhase =
  | 'role_reveal'
  | 'night_killer_chat'
  | 'night_actions'
  | 'morning_announcement'
  | 'discussion_1'
  | 'discussion_2'
  | 'voting'
  | 'vote_result'
  | 'revote'
  | 'victory';

export type Emotion =
  | 'happy'
  | 'laughing'
  | 'angry'
  | 'sad'
  | 'nervous'
  | 'suspicious'
  | 'confident'
  | 'surprised'
  | 'frustrated'
  | 'sarcastic'
  | 'calm'
  | 'excited'
  | 'fearful'
  | 'confused';

export type PersonalityArchetypeId =
  | 'analytical'
  | 'funny'
  | 'aggressive'
  | 'calm'
  | 'shy'
  | 'suspicious'
  | 'manipulative'
  | 'emotional'
  | 'confident'
  | 'observant'
  | 'dramatic'
  | 'persuasive';

export type VoiceAssignmentMode = 'manual' | 'automatic' | 'personality';

export type TieBreakRule = 'revote' | 'no_elimination';

export type TextDirection = 'ltr' | 'rtl';

export type CameraView =
  | 'wide'
  | 'speaker'
  | 'closeup'
  | 'accusation'
  | 'reaction'
  | 'voting'
  | 'elimination'
  | 'night'
  | 'victory';

export type FaceShape = 'oval' | 'square' | 'round' | 'angular' | 'heart';

export type HairStyle =
  | 'short_neat'
  | 'slick_back'
  | 'curly_short'
  | 'buzz'
  | 'wavy_med'
  | 'hijab_classic'
  | 'hijab_modern'
  | 'bob_sleek'
  | 'long_wavy'
  | 'updo_bun'
  | 'shoulder_curls'
  | 'pixie_chic';

export type ClothingStyle =
  | 'suit_tie'
  | 'turtleneck_blazer'
  | 'vest_shirt'
  | 'leather_jacket'
  | 'linen_shirt'
  | 'silk_blouse'
  | 'embroidered_shawl'
  | 'trench_coat'
  | 'velvet_jacket'
  | 'sweater_scarf';

export type FacialHair = 'none' | 'stubble' | 'beard_trim' | 'mustache' | 'goatee';

export interface CharacterAppearance {
  faceShape: FaceShape;
  skinTone: string;
  hairStyle: HairStyle;
  hairColor: string;
  eyeColor: string;
  facialHair: FacialHair;
  clothingStyle: ClothingStyle;
  clothingColor: string;
  accentColor: string;
  glasses: 'none' | 'round' | 'rectangular' | 'half_rim';
  earrings: boolean;
  scarfColor?: string;
  ageGroup: 'young' | 'adult' | 'mature';
  beautyMark?: boolean;
}

export interface CharacterTemplate {
  id: string;
  name: string;
  nameEn: string;
  gender: Gender;
  nationality: string;
  countryCode: string;
  nativeLanguage: string;
  languageCode: string;
  textDirection: TextDirection;
  dialectHint: string;
  appearance: CharacterAppearance;
  defaultPrimaryPersonality: PersonalityArchetypeId;
  defaultSecondaryPersonality: PersonalityArchetypeId;
  preferredVoice: string;
  preferredAiModel?: string;
  preferredVoiceModel?: string;
  speakingSpeed: number; // 0.8 to 1.25
  volume: number; // 0.2 to 1.0
  expressiveness: number; // 0.2 to 1.0
  bio: string;
  isCustom?: boolean;
}

export interface PersonalityArchetype {
  id: PersonalityArchetypeId;
  label: string;
  labelAr: string;
  toneDescription: string;
  egyptianHint: string;
  preferredEmotions: Emotion[];
  preferredVoiceTraits: string[];
  suspicionVolatility: number; // 0.5 - 1.5
  aggressiveness: number; // 0 - 1
  deceptiveness: number; // 0 - 1
}

export interface ModelCapabilities {
  textGeneration: boolean;
  structuredJson: boolean;
  tts: boolean;
  streamingTts: boolean;
  emotionalControl: boolean;
  liveAudio: boolean;
  speechToText: boolean;
  vocalBursts: boolean;
}

export interface GeminiModelInfo {
  id: string;
  displayName: string;
  family: 'text' | 'tts' | 'live' | 'stt';
  description: string;
  capabilities: ModelCapabilities;
  paidTierOnly?: boolean;
  enabledByDefault: boolean;
  available?: boolean;
  source?: 'discovered' | 'registry';
}

export interface VoiceProfile {
  id: string;
  name: string;
  gender: Gender;
  tone: string;
  arabicSuitability: string;
  matchedPersonalities: PersonalityArchetypeId[];
  energy: 'calm' | 'moderate' | 'lively' | 'intense';
}

export interface SpeechMetadata {
  emotion: Emotion;
  intensity: number; // 0.1 - 1.0
  speed: number; // 0.8 - 1.25
  emphasis?: string;
  pauseMs?: number;
  deliveryStyle: string;
  vocalTag?: 'laugh' | 'gasp' | 'breath' | 'sigh' | 'none';
}

export type DialogueStance =
  | 'accuse'
  | 'defend'
  | 'question'
  | 'theory'
  | 'joke'
  | 'agree'
  | 'claim_role'
  | 'observation'
  | 'reveal'
  | 'neutral';

export interface CharacterMemoryItem {
  round: number;
  phase: GamePhase;
  speakerId: string;
  speakerName: string;
  targetId?: string;
  targetName?: string;
  stance?: DialogueStance;
  summary: string;
  type: 'statement' | 'accusation' | 'defense' | 'claim' | 'vote' | 'death' | 'investigation' | 'killer_plan' | 'contradiction';
  privateTo?: Role | 'killers';
}

export interface StrategicMemory {
  keyEvidence: string[]; // High-signal facts (e.g. R1 kill, doctor save, major claim)
  contradictions: string[]; // Detected inconsistencies/reversals between statements and votes
  alliances: string[]; // Observed voting alignments or mutual defenses
  suspectNotes: Record<number, string>; // Per-seat concise assessment
}

export interface MatchCharacter {
  seatId: number; // 0..7
  templateId: string;
  name: string;
  nameEn: string;
  gender: Gender;
  nationality: string;
  countryCode: string;
  nativeLanguage: string;
  languageCode: string;
  textDirection: TextDirection;
  dialectHint: string;
  role: Role;
  alive: boolean;
  isHuman: boolean;
  appearance: CharacterAppearance;
  primaryPersonality: PersonalityArchetypeId;
  secondaryPersonality: PersonalityArchetypeId;
  aiModel: string;
  voiceModel: string;
  voiceName: string;
  speakingSpeed: number;
  volume: number;
  expressiveness: number;
  currentEmotion: Emotion;
  emotionIntensity: number;
  isSpeaking: boolean;
  lastReaction?: {
    emotion: Emotion;
    reason?: string;
    at: number;
  };
  suspicionScores: Record<number, number>; // seatId -> 0..100
  trustScores: Record<number, number>; // seatId -> 0..100
  ownClaims: string[]; // What this character said previously for self-consistency
  suspectedKillers: number[]; // Current working theory
  currentTheory: string; // Evolving private theory summary
  memories: CharacterMemoryItem[]; // Layer 1: Short-term exact dialogue/event memory
  strategicMemory: StrategicMemory; // Layer 2: Compact strategic evidence, contradictions & relationships
  privateNotes: string[];
  eliminatedRound?: number;
  eliminatedCause?: 'murder' | 'vote';
}

export interface DialogueEntry {
  id: string;
  round: number;
  phase: GamePhase;
  speakerSeatId: number;
  speakerName: string;
  speakerGender: Gender;
  textDirection?: TextDirection;
  languageCode?: string;
  stance?: DialogueStance;
  text: string;
  speech: SpeechMetadata;
  targetSeatId?: number;
  isPrivate: boolean;
  visibility: 'public' | 'killers' | 'detective' | 'system';
  audioModelUsed?: string;
  voiceUsed?: string;
  audioFallback?: boolean;
  timestamp: number;
  reactions?: Record<number, Emotion>;
}

export interface NightActionState {
  killerProposals: Record<number, number>; // killerSeatId -> victimSeatId
  killerTargetSeatId: number | null;
  doctorTargetSeatId: number | null;
  detectiveTargetSeatId: number | null;
  detectiveResult?: {
    targetSeatId: number;
    targetName: string;
    isKiller: boolean;
    round: number;
  } | null;
}

export interface VoteRecord {
  round: number;
  isRevote: boolean;
  votes: Record<number, number>; // voterSeatId -> targetSeatId
  tally: Record<number, number>;
  eliminatedSeatId: number | null;
  tiedSeatIds: number[];
}

export interface GameSettings {
  // AI Model settings
  defaultTextModel: string;
  fallbackTextModel: string;
  enabledTextModels: string[];
  intelligenceLevel: 'standard' | 'sharp' | 'mastermind';
  // Voice Model settings
  voiceEnabled: boolean;
  voiceAssignmentMode: VoiceAssignmentMode;
  enabledVoiceModels: string[];
  defaultVoiceModel: string;
  fallbackVoiceModel: string;
  masterVolume: number;
  // Animation & Camera
  animationQuality: 'high' | 'balanced';
  expressionIntensity: number; // 0.3..1.0
  lipSyncEnabled: boolean;
  listeningReactionsEnabled: boolean;
  cameraMovementEnabled: boolean;
  visualEffectsEnabled: boolean;
  // Gameplay rules
  discussionRounds: 1 | 2;
  gameSpeed: 0.75 | 1 | 1.25 | 1.5 | 2;
  doctorSelfSaveAllowed: boolean;
  doctorConsecutiveSaveAllowed: boolean;
  tieBreakRule: TieBreakRule;
  showPrivateKillerChatInSpectator: boolean;
  autoAdvance: boolean;
  // Customizations
  allowDuplicateVoicesIfNeeded: boolean;
  useAiGeneration: boolean;
}

export interface MatchSummaryRecord {
  id: string;
  playedAt: string;
  mode: GameMode;
  humanRole?: Role;
  winner: 'civilians' | 'killers';
  roundsPlayed: number;
  genderDistribution: { male: number; female: number };
  characters: Array<{
    name: string;
    gender: Gender;
    nationality?: string;
    nativeLanguage?: string;
    role: Role;
    alive: boolean;
    voiceModel: string;
    voiceName: string;
    aiModel: string;
  }>;
  dialogueCount: number;
  eliminatedOrder: Array<{
    name: string;
    role: Role;
    cause: 'murder' | 'vote';
    round: number;
  }>;
}

export interface MatchState {
  matchId: string;
  mode: GameMode;
  humanSeatId: number | null;
  humanRole: Role | null;
  round: number;
  phase: GamePhase;
  characters: MatchCharacter[];
  nightActions: NightActionState;
  lastDoctorSavedSeatId: number | null;
  lastNightReport: {
    killedSeatId: number | null;
    savedSeatId: number | null;
    textAr: string;
    textEn: string;
  } | null;
  discussionQueue: number[];
  activeSpeakerSeatId: number | null;
  currentDialogue: DialogueEntry | null;
  dialogueLog: DialogueEntry[];
  killerChatLog: DialogueEntry[];
  matchSummary: string; // Compact rolling public match summary shared across rounds
  votes: Record<number, number>;
  voteHistory: VoteRecord[];
  revoteCandidates: number[];
  lastVoteOutcome: VoteRecord | null;
  winner: 'civilians' | 'killers' | null;
  winReasonAr: string | null;
  winReasonEn: string | null;
  startedAt: number;
  endedAt?: number;
}
