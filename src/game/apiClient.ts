import {
  DialogueStance,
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

export interface AgentDialogueResult {
  dialogue: string;
  speech: SpeechMetadata;
  stance: DialogueStance;
  theory?: string;
  targetSeatId?: number;
  suspicionShift: Array<{ seatId: number; delta: number }>;
  usedFallback?: boolean;
  error?: string;
}

export interface StreamMetaPayload {
  emotion: Emotion;
  stance: DialogueStance;
  targetSeatId?: number;
  intensity: number;
  vocalTag: 'none' | 'laugh' | 'gasp' | 'breath' | 'sigh';
  theory?: string;
  suspicionShift: Array<{ seatId: number; delta: number }>;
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
  if (!res.ok) throw new Error('Failed to discover models from server.');
  return await res.json();
}

export async function testTextModel(
  modelId: string,
  nativeLanguage = 'اللهجة المصرية',
): Promise<{
  ok: boolean;
  latencyMs?: number;
  sampleText?: string;
  error?: string;
}> {
  const res = await fetch('/api/ai/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modelId, nativeLanguage }),
  });
  return await res.json();
}

export async function testVoiceModel(params: {
  modelId: string;
  voiceName: string;
  gender: 'male' | 'female';
  emotion: Emotion;
  languageCode?: string;
  nativeLanguage?: string;
  text?: string;
}): Promise<{
  ok: boolean;
  latencyMs?: number;
  audioBase64?: string;
  mimeType?: string;
  sampleText?: string;
  voice?: string;
  languageCode?: string;
  error?: string;
}> {
  const res = await fetch('/api/voice/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return await res.json();
}

/**
 * Low-latency SSE dialogue stream: invokes onMeta & onTextDelta immediately
 * so the speaker's bubble streams live while TTS stays completely decoupled.
 */
export async function streamAgentDialogue(
  match: MatchState,
  character: MatchCharacter,
  settings: GameSettings,
  phaseLabel: string,
  callbacks: {
    onMeta?: (meta: StreamMetaPayload) => void;
    onTextDelta?: (partialText: string) => void;
    signal?: AbortSignal;
  },
): Promise<AgentDialogueResult> {
  const context = buildAgentPublicAndPrivateContext(match, character.seatId);

  if (!settings.useAiGeneration) {
    const fb = buildMultilingualFallback(match, character);
    callbacks.onMeta?.({
      emotion: fb.speech.emotion,
      stance: fb.stance,
      targetSeatId: fb.targetSeatId,
      intensity: fb.speech.intensity,
      vocalTag: fb.speech.vocalTag === 'none' ? 'none' : 'laugh',
      suspicionShift: fb.suspicionShift,
    });
    callbacks.onTextDelta?.(fb.dialogue);
    return fb;
  }

  try {
    const timeoutController = new AbortController();
    const timer = window.setTimeout(() => timeoutController.abort(), 14000);
    const onExternalAbort = () => timeoutController.abort();
    callbacks.signal?.addEventListener('abort', onExternalAbort, { once: true });

    const res = await fetch('/api/agent/speak-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: timeoutController.signal,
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

    if (!res.ok || !res.body) {
      window.clearTimeout(timer);
      callbacks.signal?.removeEventListener('abort', onExternalAbort);
      const fb = buildMultilingualFallback(match, character, `HTTP ${res.status}`);
      callbacks.onTextDelta?.(fb.dialogue);
      return fb;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let doneResult: AgentDialogueResult | null = null;
    let streamError: string | undefined;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIdx = buffer.indexOf('\n\n');
      while (sepIdx !== -1) {
        const block = buffer.slice(0, sepIdx).trim();
        buffer = buffer.slice(sepIdx + 2);
        sepIdx = buffer.indexOf('\n\n');

        if (!block.startsWith('data:')) continue;
        const jsonStr = block.slice(5).trim();
        if (!jsonStr) continue;

        try {
          const evt = JSON.parse(jsonStr);
          if (evt.type === 'meta') {
            callbacks.onMeta?.({
              emotion: evt.emotion,
              stance: evt.stance,
              targetSeatId: evt.targetSeatId,
              intensity: evt.intensity ?? 0.72,
              vocalTag: evt.vocalTag ?? 'none',
              theory: evt.theory,
              suspicionShift: evt.suspicionShift ?? [],
            });
          } else if (evt.type === 'delta' && typeof evt.text === 'string') {
            accumulated += evt.text;
            const clean = accumulated.replace(/^["'«»“”]+/, '').trimStart();
            callbacks.onTextDelta?.(clean);
          } else if (evt.type === 'done') {
            doneResult = {
              dialogue: evt.dialogue || accumulated.trim(),
              speech: evt.speech,
              stance: evt.stance ?? 'observation',
              theory: evt.theory,
              targetSeatId: evt.targetSeatId,
              suspicionShift: evt.suspicionShift ?? [],
            };
          } else if (evt.type === 'error') {
            streamError = evt.error || 'Stream error';
          }
        } catch {
          // ignore malformed event chunk
        }
      }
    }

    window.clearTimeout(timer);
    callbacks.signal?.removeEventListener('abort', onExternalAbort);

    if (doneResult && doneResult.dialogue) {
      return doneResult;
    }

    if (accumulated.trim().length > 4) {
      return {
        dialogue: accumulated.trim(),
        speech: {
          emotion: 'suspicious',
          intensity: 0.72,
          speed: character.speakingSpeed,
          deliveryStyle: `${character.nativeLanguage} conversational`,
          vocalTag: 'none',
        },
        stance: 'observation',
        suspicionShift: [],
      };
    }

    const fb = buildMultilingualFallback(match, character, streamError);
    callbacks.onTextDelta?.(fb.dialogue);
    return fb;
  } catch (err) {
    const fb = buildMultilingualFallback(match, character, String(err));
    callbacks.onTextDelta?.(fb.dialogue);
    return fb;
  }
}

export async function requestAgentDialogue(
  match: MatchState,
  character: MatchCharacter,
  settings: GameSettings,
  phaseLabel: string,
): Promise<AgentDialogueResult> {
  return streamAgentDialogue(match, character, settings, phaseLabel, {});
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
        signal: AbortSignal.timeout(10000),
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
    message: `خلينا نشيل ${targetName} الليلة قبل ما يربط الخيوط ببعض.`,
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
        signal: AbortSignal.timeout(11000),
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
            reason: data.reason || '',
            emotion: data.emotion ?? 'suspicious',
          };
        }
      }
    } catch {
      // fallback below
    }
  }

  const target = chooseFallbackAiVote(match, voter, candidates);
  const targetName = match.characters[target]?.nameEn ?? '';
  return {
    targetSeatId: target,
    reason: fallbackVoteReason(voter.languageCode, targetName),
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
        signal: AbortSignal.timeout(9000),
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

let ttsClientCooldownUntil = 0;

export async function synthesizeVoice(params: {
  text: string;
  modelId: string;
  fallbackModelId: string;
  voiceName: string;
  gender: 'male' | 'female';
  languageCode: string;
  nativeLanguage: string;
  dialectHint?: string;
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
  rateLimited?: boolean;
  error?: string;
}> {
  if (Date.now() < ttsClientCooldownUntil) {
    return { ok: false, rateLimited: true, error: 'TTS cooling down after rate limit.' };
  }
  try {
    const res = await fetch('/api/voice/synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(9500),
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (res.status === 429 || data?.rateLimited) {
      ttsClientCooldownUntil = Date.now() + 5 * 60 * 1000;
      return { ok: false, rateLimited: true, error: data?.error || 'HTTP 429' };
    }
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return data;
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

function fallbackVoteReason(languageCode: string, targetName: string): string {
  switch (languageCode) {
    case 'ar-EG': return `تغييرات ${targetName} في الكلام من أول الجولة مش مريحاني خالص.`;
    case 'ar-SA': return `كلام ${targetName} وتناقضه هو أوضح شي عندي الحين.`;
    case 'ar-JO': return `حكي ${targetName} متناقض كثير ومش راكب على بعضه بالمرة.`;
    case 'ar-LB': return `لف ودوران ${targetName} أول ما انفتح السؤال خلاني أشك فيه.`;
    case 'ar-SY': return `سكوت ${targetName} وقت الضغط وبعدين تغيير رأيه ما بيطمن.`;
    case 'ar-KW': return `ردود ${targetName} كلها تهرب، صوتي ضده هالجولة.`;
    case 'ar-MA': return `${targetName} ما كانش واضح وبدّل هضرتو، صوتي ضدو دابا.`;
    case 'ar-IQ': return `حجي ${targetName} مو ثابت أبد وكل شوية يغير موقفه.`;
    case 'ar-PS': return `تناقض ${targetName} بين أول الجولة وهلق واضح كثير.`;
    case 'ar-DZ': return `${targetName} راه يتهرب من السؤال، صوتي عليه هاد الدور.`;
    case 'ar-TN': return `${targetName} بدّل رايو في آخر دقيقة وهذا مش منطقي.`;
    case 'ar-AE': return `رمسة ${targetName} ما تطابق اللي قاله قبل، أصوت ضده.`;
    default: return `تغييرات ${targetName} في الكلام وتناقضه واضح جداً.`;
  }
}

function buildMultilingualFallback(
  match: MatchState,
  character: MatchCharacter,
  error?: string,
): AgentDialogueResult {
  const others = match.characters.filter((c) => c.alive && c.seatId !== character.seatId);
  const target = others[Math.floor(Math.random() * others.length)];
  const p = PERSONALITY_ARCHETYPES[character.primaryPersonality];
  const t = target?.name ?? 'يا جماعة';

  const linesByLang: Record<string, string> = {
    'ar-EG': `استنى بس يا ${t}، إنت غيرت كلامك أول ما الناس بدأت تسأل بجد!`,
    'ar-SA': `يا ${t}، وش السالفة؟ ليش صرت تتهرب أول ما جا طاري التصويت؟`,
    'ar-JO': `يا زلمة ${t}، قبل شوي حكيت غير هيك، شو اللي تغير فجأة؟`,
    'ar-LB': `لحظة شوي يا ${t}، ليش عم تلف وتدور كل ما حدا سألك؟`,
    'ar-SY': `لك دقيقة يا ${t}، سكوتك أول الجولة وبعدين هجومك فجأة ما بيطمن!`,
    'ar-KW': `يا معود ${t}، عطنا الصج ولا تقط التهمة على غيرك وانت ساكت.`,
    'ar-MA': `بلاتي أ ${t}، علاش بدلتي هضرتك دابا بالضبط فاش سولناك؟`,
    'ar-IQ': `لك ${t}، هذا الحجي مو مال قبل شوية، شكو غيرت رأيك بهالسرعة؟`,
    'ar-PS': `استنى علي يا ${t}، موقفك قبل دقيقة عكس كلامك هلق تماماً!`,
    'ar-DZ': `اصبر دقيقة يا ${t}، هضرتك فيها إنّ، علاش هربت من الجواب؟`,
    'ar-TN': `استنى شوية يا ${t}، كلامك توا غريب برشا وما يركبش مع قبل.`,
    'ar-AE': `يا ريال ${t}، رمستك الحين غير عن قبل، وضح لنا شو السالفة؟`,
  };

  const emotion: Emotion = p.preferredEmotions[0] ?? 'suspicious';
  return {
    dialogue: linesByLang[character.languageCode] ?? linesByLang['ar-EG'],
    speech: {
      emotion,
      intensity: 0.72,
      speed: character.speakingSpeed,
      emphasis: t,
      pauseMs: 140,
      deliveryStyle: p.toneDescription,
      vocalTag: emotion === 'laughing' ? 'laugh' : 'none',
    },
    stance: 'accuse',
    targetSeatId: target?.seatId,
    suspicionShift: target ? [{ seatId: target.seatId, delta: 10 }] : [],
    usedFallback: true,
    error,
  };
}
