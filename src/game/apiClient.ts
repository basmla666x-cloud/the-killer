import {
  Emotion,
  GameSettings,
  GeminiModelInfo,
  MatchCharacter,
  MatchState,
  SpeechMetadata,
  VoiceProfile,
} from './types';
import { buildAgentPublicAndPrivateContext, chooseFallbackAiVote } from './rules';
import { PERSONALITY_ARCHETYPES } from './catalog';

export interface DiscoveryResponse {
  ok: boolean;
  geminiConfigured: boolean;
  liveListSucceeded: boolean;
  note: string;
  models: GeminiModelInfo[];
  voices: VoiceProfile[];
}

export async function fetchHealth(): Promise<{ ok: boolean; geminiConfigured: boolean }> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return { ok: false, geminiConfigured: false };
    return await res.json();
  } catch {
    return { ok: false, geminiConfigured: false };
  }
}

export async function discoverModels(): Promise<DiscoveryResponse> {
  const res = await fetch('/api/models/discover');
  if (!res.ok) {
    throw new Error('Failed to discover models from server.');
  }
  return await res.json();
}

export async function testTextModel(modelId: string): Promise<{
  ok: boolean;
  latencyMs?: number;
  sampleText?: string;
  error?: string;
}> {
  const res = await fetch('/api/ai/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modelId }),
  });
  return await res.json();
}

export async function testVoiceModel(params: {
  modelId: string;
  voiceName: string;
  gender: 'male' | 'female';
  emotion: Emotion;
  text?: string;
}): Promise<{
  ok: boolean;
  latencyMs?: number;
  audioBase64?: string;
  mimeType?: string;
  sampleText?: string;
  voice?: string;
  error?: string;
}> {
  const res = await fetch('/api/voice/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return await res.json();
}

export async function requestAgentDialogue(
  match: MatchState,
  character: MatchCharacter,
  settings: GameSettings,
  phaseLabel: string,
): Promise<{
  dialogue: string;
  speech: SpeechMetadata;
  targetSeatId?: number;
  suspicionShift: Array<{ seatId: number; delta: number }>;
  usedFallback?: boolean;
  error?: string;
}> {
  const context = buildAgentPublicAndPrivateContext(match, character.seatId);

  if (settings.useAiGeneration) {
    try {
      const res = await fetch('/api/agent/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          context,
          primaryPersonality: character.primaryPersonality,
          secondaryPersonality: character.secondaryPersonality,
          modelId: character.aiModel,
          fallbackModelId: settings.fallbackTextModel,
          intelligenceLevel: settings.intelligenceLevel,
          phaseLabel,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && data?.dialogue) {
          return {
            dialogue: data.dialogue,
            speech: data.speech,
            targetSeatId: data.targetSeatId,
            suspicionShift: data.suspicionShift ?? [],
          };
        }
      }
      const errJson = await res.json().catch(() => ({}));
      return buildGracefulEgyptianFallback(match, character, errJson?.error);
    } catch (err) {
      return buildGracefulEgyptianFallback(match, character, String(err));
    }
  }

  return buildGracefulEgyptianFallback(match, character);
}

export async function requestKillerChat(
  match: MatchState,
  killer: MatchCharacter,
  settings: GameSettings,
): Promise<{ message: string; targetSeatId: number; emotion: Emotion }> {
  const validTargets = match.characters
    .filter((c) => c.alive && c.role !== 'killer')
    .map((c) => c.seatId);
  const fallbackTarget = validTargets[Math.floor(Math.random() * validTargets.length)] ?? 0;

  if (settings.useAiGeneration) {
    try {
      const context = buildAgentPublicAndPrivateContext(match, killer.seatId);
      const res = await fetch('/api/agent/killer-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          context,
          modelId: killer.aiModel,
          fallbackModelId: settings.fallbackTextModel,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && data?.message && validTargets.includes(data.targetSeatId)) {
          return {
            message: data.message,
            targetSeatId: data.targetSeatId,
            emotion: data.emotion ?? 'suspicious',
          };
        }
      }
    } catch {
      // fallback below
    }
  }

  const targetName = match.characters[fallbackTarget]?.name ?? 'اللاعب ده';
  return {
    message: `خلينا نخلص على ${targetName} الليلة قبل ما يكشف لعبتنا.`,
    targetSeatId: fallbackTarget,
    emotion: 'suspicious',
  };
}

export async function requestAgentVote(
  match: MatchState,
  voter: MatchCharacter,
  candidates: number[],
  settings: GameSettings,
): Promise<{ targetSeatId: number; reason: string; emotion: Emotion }> {
  if (settings.useAiGeneration) {
    try {
      const context = buildAgentPublicAndPrivateContext(match, voter.seatId);
      const res = await fetch('/api/agent/vote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          context,
          candidates,
          modelId: voter.aiModel,
          fallbackModelId: settings.fallbackTextModel,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && candidates.includes(data.targetSeatId)) {
          return {
            targetSeatId: data.targetSeatId,
            reason: data.reason || 'كلامه مش مطمني خالص.',
            emotion: data.emotion ?? 'suspicious',
          };
        }
      }
    } catch {
      // fallback below
    }
  }

  const target = chooseFallbackAiVote(match, voter, candidates);
  const targetName = match.characters[target]?.name ?? '';
  return {
    targetSeatId: target,
    reason: `بصراحة أكتر حد شاكك فيه دلوقتي هو ${targetName}.`,
    emotion: 'suspicious',
  };
}

export async function requestNightAction(
  match: MatchState,
  actor: MatchCharacter,
  validTargets: number[],
  settings: GameSettings,
): Promise<number> {
  if (settings.useAiGeneration) {
    try {
      const context = buildAgentPublicAndPrivateContext(match, actor.seatId);
      const res = await fetch('/api/agent/night-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          context,
          validTargets,
          modelId: actor.aiModel,
          fallbackModelId: settings.fallbackTextModel,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && validTargets.includes(data.targetSeatId)) {
          return data.targetSeatId;
        }
      }
    } catch {
      // fallback
    }
  }
  return validTargets[Math.floor(Math.random() * validTargets.length)] ?? actor.seatId;
}

export async function synthesizeVoice(params: {
  text: string;
  modelId: string;
  fallbackModelId: string;
  voiceName: string;
  gender: 'male' | 'female';
  emotion: Emotion;
  intensity: number;
  deliveryStyle: string;
  vocalTag?: string;
}): Promise<{
  ok: boolean;
  audioBase64?: string;
  mimeType?: string;
  modelUsed?: string;
  voiceUsed?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/voice/synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return data;
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

// Emergency Egyptian Arabic line used ONLY when Gemini server call errors out so match never freezes
function buildGracefulEgyptianFallback(
  match: MatchState,
  character: MatchCharacter,
  error?: string,
) {
  const others = match.characters.filter((c) => c.alive && c.seatId !== character.seatId);
  const target = others[Math.floor(Math.random() * others.length)];
  const p = PERSONALITY_ARCHETYPES[character.primaryPersonality];
  const targetName = target?.name ?? 'الكل';

  const linesByTrait: Record<string, string> = {
    analytical: `بصوا يا جماعة، لو ركزنا في كلام ${targetName} هنلاقي فيه حاجة مش راكبة خالص.`,
    funny: `والله أنا لو قاتل كنت هبقى أذكى من كده شوية! إيه رأيك يا ${targetName}؟`,
    aggressive: `بلاش لف ودوران! أنا شاكك في ${targetName} وعايز أعرف هو ساكت ليه!`,
    calm: `خلينا ناخد نفس ونتكلم بهدوء، بس تصرفات ${targetName} محتاجة توضيح.`,
    shy: `مش عايز أظلم حد يعني... بس بصراحة أنا مش مطمن لكلام ${targetName}.`,
    suspicious: `الهدوء ده مش مريحني أبداً... ${targetName} شكله مخبي حاجة.`,
    manipulative: `أنا مش بتهم ${targetName}، بس اسألوا نفسكم مين أكتر حد مستفيد لو خرجنا؟`,
    emotional: `يا جماعة حرام عليكم، أعصابي تعبت! بس فعلاً ${targetName} قلقني أوي النهاردة.`,
    confident: `اسمعوني كويس، الكلام كتير بس الشك واضح جداً حوالين ${targetName}.`,
    observant: `على فكرة أنا كنت ساكت بس واخد بالي إن ${targetName} ما بصش لحد وهو بيتكلم.`,
    dramatic: `يا نهار أبيض! الجو مولع على الترابيزة وأنا عيني على ${targetName} من الأول!`,
    persuasive: `إحنا لازم نشتغل مع بعض بعقل، خلونا نسأل ${targetName} بهدوء ونسمعه.`,
  };

  const emotion: Emotion = p.preferredEmotions[0] ?? 'suspicious';
  return {
    dialogue: linesByTrait[character.primaryPersonality] ?? linesByTrait.calm,
    speech: {
      emotion,
      intensity: 0.72,
      speed: character.speakingSpeed,
      emphasis: targetName,
      pauseMs: 220,
      deliveryStyle: p.toneDescription,
      vocalTag: (emotion === 'laughing' ? 'laugh' : 'none') as 'laugh' | 'none',
    },
    targetSeatId: target?.seatId,
    suspicionShift: target ? [{ seatId: target.seatId, delta: 8 }] : [],
    usedFallback: true,
    error,
  };
}
