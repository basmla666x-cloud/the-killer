import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  GEMINI_MODEL_REGISTRY,
  PERSONALITY_ARCHETYPES,
  VOICE_PROFILES,
} from './src/game/catalog.ts';
import type {
  DialogueStance,
  Emotion,
  GeminiModelInfo,
  PersonalityArchetypeId,
} from './src/game/types.ts';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Shared Gemini client for text/dialogue/reasoning
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for TTS and audio transcription
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_TEXT_MODELS = new Set(
  GEMINI_MODEL_REGISTRY.filter((m) => m.capabilities.textGeneration && !m.capabilities.liveAudio).map((m) => m.id),
);
const ALLOWED_TTS_MODELS = new Set(
  GEMINI_MODEL_REGISTRY.filter((m) => m.capabilities.tts).map((m) => m.id),
);
const ALLOWED_VOICES = new Set(VOICE_PROFILES.map((v) => v.id));

const EMOTION_LIST: Emotion[] = [
  'happy', 'laughing', 'angry', 'sad', 'nervous', 'suspicious', 'confident',
  'surprised', 'frustrated', 'sarcastic', 'calm', 'excited', 'fearful', 'confused',
];

const STANCE_LIST: DialogueStance[] = [
  'accuse', 'defend', 'question', 'agree', 'joke', 'claim_role', 'observation',
];

const ALLOWED_LANGUAGE_CODES = new Set([
  'ar-EG', 'ar-SA', 'ar-JO', 'ar-LB', 'ar-SY', 'ar-KW',
  'ar-MA', 'ar-IQ', 'ar-PS', 'ar-DZ', 'ar-TN', 'ar-AE',
]);

// Simple LRU audio cache (max 60 synthesized WAVs)
const audioCache = new Map<string, { audioBase64: string; mimeType: string; modelUsed: string; voiceUsed: string }>();
const MAX_CACHE_ENTRIES = 60;

function setAudioCache(key: string, val: { audioBase64: string; mimeType: string; modelUsed: string; voiceUsed: string }) {
  if (audioCache.has(key)) audioCache.delete(key);
  audioCache.set(key, val);
  if (audioCache.size > MAX_CACHE_ENTRIES) {
    const oldest = audioCache.keys().next().value;
    if (oldest) audioCache.delete(oldest);
  }
}

// Fast per-model cooldown when a TTS model hits 429 daily/minute quota
const ttsCooldownUntil = new Map<string, number>();

function isTtsInCooldown(modelId: string): boolean {
  const until = ttsCooldownUntil.get(modelId);
  return Boolean(until && Date.now() < until);
}

function recordTtsError(modelId: string, err: unknown) {
  const info = extractApiError(err);
  if (info.status === 429) {
    // Back off for 5 minutes to keep gameplay snappy without wasting retries
    ttsCooldownUntil.set(modelId, Date.now() + 5 * 60 * 1000);
  }
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const trimmed = raw.trim().replace(/^```json\s*/i, '').replace(/```$/, '').trim();
    return JSON.parse(trimmed) as T;
  } catch {
    return fallback;
  }
}

function resolveTextModel(requested?: string, fallback?: string): string {
  if (requested && ALLOWED_TEXT_MODELS.has(requested)) return requested;
  if (fallback && ALLOWED_TEXT_MODELS.has(fallback)) return fallback;
  return 'gemini-3.5-flash-lite';
}

function resolveTtsModel(requested?: string, fallback?: string): string {
  if (requested && ALLOWED_TTS_MODELS.has(requested)) return requested;
  if (fallback && ALLOWED_TTS_MODELS.has(fallback)) return fallback;
  return 'gemini-3.8-flash-lite-tts';
}

function resolveVoice(requested?: string, gender?: string): string {
  if (requested && ALLOWED_VOICES.has(requested)) return requested;
  return gender === 'female' ? 'Kore' : 'Charon';
}

function resolveLanguageCode(code?: string): string {
  if (typeof code === 'string' && ALLOWED_LANGUAGE_CODES.has(code)) return code;
  if (typeof code === 'string' && /^ar-[A-Z]{2}$/.test(code)) return code;
  return 'ar-EG';
}

function getFallbackTtsLanguageCode(code: string): string {
  if (code === 'ar-SA' || code === 'ar-KW' || code === 'ar-AE' || code === 'ar-IQ' || code === 'ar-JO' || code === 'ar-LB' || code === 'ar-SY' || code === 'ar-PS') {
    return 'ar-SA';
  }
  return 'ar-EG';
}

function buildEmotionSpeechStyle(
  emotion: Emotion,
  intensity: number,
  deliveryStyle?: string,
  gender?: string,
  nativeLanguage?: string,
  dialectHint?: string,
): string {
  const intensityWord = intensity > 0.75 ? 'strongly' : intensity > 0.45 ? 'moderately' : 'subtly';
  const langLabel = nativeLanguage || 'natural native';
  const genderWord = gender === 'female' ? 'female' : 'male';
  const emotionMap: Record<Emotion, string> = {
    happy: 'warm, upbeat, smiling tone',
    laughing: 'amused, chuckling, playful sarcastic laughter',
    angry: 'heated, sharp, confronting, raised intensity',
    sad: 'heavy, disappointed, somber, subdued tone',
    nervous: 'hesitant, tense, slightly shaky, hurried pacing',
    suspicious: 'low, probing, skeptical, slow deliberate emphasis',
    confident: 'assured, authoritative, grounded, clear projection',
    surprised: 'shocked, wide-eyed inflection, sudden upward pitch',
    frustrated: 'exasperated, clipped, strained patience',
    sarcastic: 'wry, teasing, ironic dry humor',
    calm: 'composed, balanced, steady, relaxed cadence',
    excited: 'energetic, animated, brisk enthusiastic delivery',
    fearful: 'uneasy, tense, anxious pauses',
    confused: 'puzzled, questioning rise, thinking mid-sentence',
  };
  const extra = deliveryStyle ? `, ${deliveryStyle}` : '';
  const hint = dialectHint ? ` (${dialectHint.slice(0, 80)})` : '';
  return `Authentic ${langLabel} ${genderWord} speaker${hint}, ${intensityWord} ${emotionMap[emotion] || 'natural conversational tone'}${extra}.`;
}

function formatTextWithVocalBurst(text: string, vocalTag: string | undefined, modelId: string): string {
  if (modelId !== 'gemini-3.8-flash-tts') return text;
  if (!vocalTag || vocalTag === 'none') return text;
  if (vocalTag === 'laugh') return `<laugh> ${text}`;
  if (vocalTag === 'gasp') return `<gasp> ${text}`;
  if (vocalTag === 'breath' || vocalTag === 'sigh') return `<breath> ${text}`;
  return text;
}

function extractApiError(err: unknown): { status: number; message: string; code?: string } {
  const anyErr = err as { status?: number; message?: string; code?: string };
  const msg = anyErr?.message || 'Unexpected Gemini API error';
  const status = typeof anyErr?.status === 'number' && anyErr.status >= 400 && anyErr.status < 600
    ? anyErr.status
    : msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
      ? 429
      : msg.includes('403') || msg.includes('PERMISSION_DENIED')
        ? 403
        : msg.includes('404') || msg.includes('NOT_FOUND')
          ? 404
          : 500;
  return { status, message: msg, code: anyErr?.code };
}

function hasApiKey(): boolean {
  const k = process.env.GEMINI_API_KEY;
  return Boolean(k && k.trim().length > 10 && !k.includes('MY_GEMINI_API_KEY'));
}

function buildMultilingualDialoguePrompts(params: {
  context: any;
  primaryPersonality: PersonalityArchetypeId;
  secondaryPersonality: PersonalityArchetypeId;
  phaseLabel?: string;
}) {
  const { context, primaryPersonality, secondaryPersonality, phaseLabel } = params;
  const self = context.self;
  const p1 = PERSONALITY_ARCHETYPES[primaryPersonality] ?? PERSONALITY_ARCHETYPES.calm;
  const p2 = PERSONALITY_ARCHETYPES[secondaryPersonality] ?? PERSONALITY_ARCHETYPES.observant;

  const roleDirective =
    self.role === 'killer'
      ? `You are a SECRET KILLER (partner: ${self.partnerKiller?.name || 'none remaining'}). NEVER expose yourself or your partner! Deflect intelligently, blend in with believable deductions, and subtly steer suspicion toward an innocent player using real evidence or contradictions from the table.`
      : self.role === 'detective'
        ? `You are the SECRET DETECTIVE. Use your private investigation notes strategically. Do NOT automatically reveal your identity unless you are accusing a confirmed killer with strong support OR defending yourself from elimination; otherwise steer the table with razor-sharp questions.`
        : self.role === 'doctor'
          ? `You are the SECRET DOCTOR who protects one player each night. Defend sharp town players and deduce killers carefully without making yourself an obvious night target.`
          : `You are an INNOCENT CIVILIAN. You do NOT know who the killers are. Deduce honestly from statements, contradictions, alliances, and voting history.`;

  const nativeLang = self.nativeLanguage || 'اللهجة المصرية';
  const dialectHint = self.dialectHint || 'تكلم بلهجة بلدك اليومية الطبيعية، بدون فصحى رسمية ولا ترجمة حرفية.';
  const country = self.nationality || 'مصر';

  const systemInstruction = `You are "${self.name}" (${self.gender}) from ${country}, playing the high-stakes Arabic social deduction game "THE KILLER" with 7 other Arab players from different Arab countries. Everyone around the table understands all Arab dialects naturally.

NATIVE ARAB DIALECT (CRITICAL — STRICTLY OBEY):
- Speak EXCLUSIVELY in authentic colloquial **${nativeLang}** (${self.languageCode || 'ar-EG'}) from **${country}**.
- Dialect guide: ${dialectHint}
- NEVER speak formal Modern Standard Arabic (الفصحى)!
- NEVER default to Egyptian Arabic unless your country IS Egypt!
- Sound like a real, witty, observant Arab person from ${country} — zero stereotypes, zero literal translation, zero robotic phrasing.

PERSONALITY & HUMOR:
- Primary: ${p1.label} (${p1.toneDescription})
- Secondary: ${p2.label} (${p2.toneDescription})
- Balance clever teasing, dry humor, sarcasm, and genuine deduction matching the exact tension of the moment.

SECRET ROLE (strictly obey):
${roleDirective}

TWO-LAYER INTELLIGENCE & ANTI-FILLER RULES:
1. Respond DIRECTLY to what was just said AND use Layer 2 Strategic Memory (contradictions, alliances, role hints, voting reversals). Call out contradictions by player name!
2. NEVER say generic filler like "أظن إنه مريب", "لازم نكون حذرين", "ما أثق بأحد", or "هو مش مريحني" without citing a specific statement, contradiction, silence, or vote.
3. Stay consistent with YOUR own previous claims. If you change your mind about someone, give a believable reason why.
4. Keep length natural and varied: 1 crisp punchy sentence for a joke/reaction/jab, or up to 2 sharp sentences (10–30 Arabic words max) for an accusation or defense.
5. NEVER say seat numbers (like "مقعد 0" or "seat 0") aloud — address players strictly by name!
6. Choose a realistic emotion from: ${EMOTION_LIST.join(', ')}.
7. Choose a stance from: ${STANCE_LIST.join(', ')}.`;

  const recentDialogue = (context.recentPublicDialogue ?? [])
    .map(
      (d: any) =>
        `  - [ج${d.round}] ${d.speaker} (${d.nationality || d.language}) [${d.emotion}/${d.stance}${d.targetName ? ` -> ${d.targetName}` : ''}]: "${d.text}"`,
    )
    .join('\n') || '  (بداية الجولة — أول متحدث.)';

  const ownClaims = (self.ownClaims ?? []).join('\n  - ') || 'لا توجد تصريحات سابقة لك.';
  const memories = (self.memories ?? []).slice(-6).join('\n  - ') || 'المباراة بدأت للتو.';
  const notes = (self.privateNotes ?? []).join(' | ') || 'لا توجد ملاحظات سرية.';
  const suspects = (self.suspectedKillers ?? [])
    .map((s: any) => `${s.name} (${s.suspicion}%)`)
    .join(', ') || 'لم تتضح بعد';

  const sm = self.strategicMemory ?? {};
  const keyEvidence = (sm.keyEvidence ?? []).join('\n  - ') || 'لا توجد أدلة أدوار معلنة بعد.';
  const contradictions = (sm.contradictions ?? []).join('\n  - ') || 'لم يُرصد تناقض صريح حتى الآن.';
  const alliances = (sm.alliances ?? []).join('\n  - ') || 'لا توجد تحالفات واضحة بعد.';

  const userPrompt = `Phase: ${phaseLabel || context.phase} | Round ${context.round}.
Alive: ${context.alivePlayers.map((p: any) => `${p.nativeName || p.name} (seat ${p.seatId}, ${p.nationality})`).join(', ')}.
Eliminated: ${context.eliminatedPlayers.length ? context.eliminatedPlayers.map((p: any) => `${p.name} (${p.cause} R${p.round})`).join(', ') : 'None yet'}.
Global Match Summary: ${context.matchSummary || 'بداية المباراة.'}
Your private role notes (STRICTLY SECRET — never leak directly unless justified!): ${notes}
Your current theory: ${self.currentTheory || 'أكوّن انطباعي الأولي.'}
Your top suspects: ${suspects}
Your previous claims (stay consistent!):
  - ${ownClaims}
[LAYER 2 — STRATEGIC MEMORY]
Key role evidence:
  - ${keyEvidence}
Detected contradictions (goldmine for sharp arguments!):
  - ${contradictions}
Observed alliances / mutual votes:
  - ${alliances}
Voting history:
${context.votingHistorySummary || 'No completed votes yet.'}
[LAYER 1 — SHORT-TERM MEMORY]
  - ${memories}
Latest statements (react directly to what was just said!):
${recentDialogue}`;

  return { systemInstruction, userPrompt };
}

function cleanDialogueOutput(raw: string): string {
  return raw
    .replace(/^["'«»“”]+/, '')
    .replace(/["'«»“”]+$/, '')
    .replace(/\s*\(\s*(?:مقعد|المقعد|seat)\s*\d+\s*\)/gi, '')
    .replace(/\s+([؟?!.،,])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // 1. Health & configuration status (boolean only, never leaks API key)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: hasApiKey(),
      defaultTextModel: 'gemini-3.5-flash-lite',
      defaultVoiceModel: 'gemini-3.8-flash-lite-tts',
      supportedTextModels: [...ALLOWED_TEXT_MODELS],
      supportedTtsModels: [...ALLOWED_TTS_MODELS],
    });
  });

  // 2. Capability-aware Gemini model discovery
  app.get('/api/models/discover', async (_req, res) => {
    const models: GeminiModelInfo[] = GEMINI_MODEL_REGISTRY.map((m) => ({
      ...m,
      available: hasApiKey(),
      source: 'registry',
    }));

    let liveListSucceeded = false;
    let discoveryNote = hasApiKey()
      ? 'Verified capability registry active.'
      : 'Gemini API key not configured on server; showing capability registry.';

    if (hasApiKey()) {
      try {
        const pager = await ai.models.list({ config: { pageSize: 50 } });
        const liveIds = new Set<string>();
        for await (const item of pager) {
          if (item?.name) {
            liveIds.add(item.name.replace(/^models\//, ''));
          }
          if (liveIds.size >= 80) break;
        }
        liveListSucceeded = true;
        discoveryNote = `Discovered ${liveIds.size} API models and cross-referenced verified capability profiles.`;
        for (const m of models) {
          if (liveIds.has(m.id)) {
            m.source = 'discovered';
            m.available = true;
          }
        }
      } catch (err) {
        const info = extractApiError(err);
        discoveryNote = `Using verified capability registry (live list returned ${info.status}).`;
      }
    }

    res.json({
      ok: true,
      geminiConfigured: hasApiKey(),
      liveListSucceeded,
      note: discoveryNote,
      models,
      voices: VOICE_PROFILES,
    });
  });

  // 3. Test a text model
  app.post('/api/ai/test', async (req, res) => {
    if (!hasApiKey()) {
      return res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured on the server.' });
    }
    const modelId = resolveTextModel(req.body?.modelId);
    const languageLabel = typeof req.body?.nativeLanguage === 'string' ? req.body.nativeLanguage : 'اللهجة المصرية';
    const start = Date.now();
    try {
      const interaction = await ai.interactions.create({
        model: modelId,
        input: `قل جملة واحدة ذكية ومضحكة ومريبة (أقل من 18 كلمة) بـ ${languageLabel} العامية الطبيعية كأحد اللاعبين في لعبة كشف القاتل.`,
        system_instruction: `You are a sharp, natural speaker of ${languageLabel}. Never use formal Fusha. Output only the spoken Arabic line.`,
        generation_config: { thinking_level: modelId === 'gemini-4-hydrogen' ? 'low' : 'minimal' },
        store: false,
      });
      res.json({
        ok: true,
        modelId,
        latencyMs: Date.now() - start,
        sampleText: interaction.output_text?.trim() || '',
      });
    } catch (err) {
      const e = extractApiError(err);
      res.status(e.status).json({ ok: false, modelId, error: e.message });
    }
  });

  // 4. Test a TTS voice model (supports dynamic languageCode!)
  app.post('/api/voice/test', async (req, res) => {
    if (!hasApiKey()) {
      return res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured on the server.' });
    }
    const modelId = resolveTtsModel(req.body?.modelId);
    const gender = req.body?.gender === 'female' ? 'female' : 'male';
    const voice = resolveVoice(req.body?.voiceName, gender);
    const languageCode = resolveLanguageCode(req.body?.languageCode || 'ar-EG');
    const nativeLanguage = typeof req.body?.nativeLanguage === 'string' ? req.body.nativeLanguage : 'اللهجة المصرية';
    const emotion: Emotion = EMOTION_LIST.includes(req.body?.emotion) ? req.body.emotion : 'suspicious';
    const defaultSamples: Record<string, string> = {
      'ar-EG': 'استنى بس يا عم، أنا لاحظت حاجة غريبة جداً في كلامك من أول الجولة.',
      'ar-SA': 'ياخي كلامك فيه شي مو مريحني أبد، وضح لنا ليش سكت وقت الاتهام؟',
      'ar-JO': 'يا زلمة إشي غريب والله، قبل شوي حكيت غير هيك بالمرة!',
      'ar-LB': 'لحظة شوي، ليش حسّيتك عم تلف وتدور أول ما انفتح موضوع التصويت؟',
      'ar-SY': 'لك دقيقة بس، كلامك هلأ ما عم يركب مع اللي قلته أول الجولة!',
      'ar-KW': 'يا معود صج إنك تتهرب، عطنا الصج ولا تلف وتدور علينا.',
      'ar-MA': 'بلاتي شوية، راه كلامك ما دخلش ليا لراسي، علاش بدلتي رأيك دابا؟',
      'ar-IQ': 'لك عيني لحظة، هذا الحجي مو مال قبل شوية، شكو غيرت رأيك فجأة؟',
      'ar-PS': 'استنى علي شوي، إنت قبل دقيقة حكيت إشي وهلق بتحكي عكسه!',
      'ar-DZ': 'اصبر دقيقة خويا، هضرتك هادي فيها إنّ، علاش سكت كي سقسيناك؟',
      'ar-TN': 'استنى شوية، كلامك توا مش كيف قبل، شكون اللي خلاك تبدل رايك؟',
      'ar-AE': 'يا ريال لحظة، رمستك الحين غير عن اللي قلته في البداية، شو السالفة؟',
    };
    const sampleText = typeof req.body?.text === 'string' && req.body.text.trim()
      ? req.body.text.trim().slice(0, 240)
      : defaultSamples[languageCode] ?? defaultSamples['ar-EG'];

    const style = buildEmotionSpeechStyle(emotion, 0.85, undefined, gender, nativeLanguage);
    const finalText = formatTextWithVocalBurst(sampleText, emotion === 'laughing' ? 'laugh' : 'none', modelId);
    const start = Date.now();
    try {
      const interaction = await audioAi.interactions.create({
        model: modelId,
        input: [
          {
            type: 'text',
            text: finalText,
            annotations: [{ type: 'speech_metadata', style }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: languageCode, voice }],
        },
        store: false,
      });
      const audio = interaction.output_audio;
      if (!audio?.data) {
        return res.status(502).json({ ok: false, error: 'TTS model returned no audio payload.' });
      }
      res.json({
        ok: true,
        modelId,
        voice,
        languageCode,
        emotion,
        latencyMs: Date.now() - start,
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
        sampleText,
      });
    } catch (err) {
      const e = extractApiError(err);
      res.status(e.status).json({ ok: false, modelId, voice, error: e.message });
    }
  });

  // 5. Synthesize character dialogue speech (cached WAV, nationality-matched languageCode)
  app.post('/api/voice/synthesize', async (req, res) => {
    if (!hasApiKey()) {
      return res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured.' });
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 420) : '';
    if (!text) return res.status(400).json({ ok: false, error: 'Text is required.' });

    const modelId = resolveTtsModel(req.body?.modelId, req.body?.fallbackModelId);
    const gender = req.body?.gender === 'female' ? 'female' : 'male';
    const voice = resolveVoice(req.body?.voiceName, gender);
    const languageCode = resolveLanguageCode(req.body?.languageCode);
    const nativeLanguage = typeof req.body?.nativeLanguage === 'string' ? req.body.nativeLanguage : undefined;
    const dialectHint = typeof req.body?.dialectHint === 'string' ? req.body.dialectHint : undefined;
    const emotion: Emotion = EMOTION_LIST.includes(req.body?.emotion) ? req.body.emotion : 'calm';
    const intensity = Math.max(0.2, Math.min(1, Number(req.body?.intensity ?? 0.7)));
    const deliveryStyle = typeof req.body?.deliveryStyle === 'string' ? req.body.deliveryStyle.slice(0, 120) : undefined;
    const vocalTag = typeof req.body?.vocalTag === 'string' ? req.body.vocalTag : 'none';

    const cacheKey = `${modelId}|${languageCode}|${voice}|${emotion}|${vocalTag}|${text}`;
    const cached = audioCache.get(cacheKey);
    if (cached) {
      return res.json({ ok: true, ...cached, cached: true });
    }

    const style = buildEmotionSpeechStyle(emotion, intensity, deliveryStyle, gender, nativeLanguage, dialectHint);
    const formatted = formatTextWithVocalBurst(text, vocalTag, modelId);

    const trySynthesize = async (mId: string, langOverride?: string) => {
      const targetLang = langOverride || languageCode;
      const interaction = await audioAi.interactions.create({
        model: mId,
        input: [
          {
            type: 'text',
            text: mId === 'gemini-3.8-flash-tts' ? formatted : text,
            annotations: [{ type: 'speech_metadata', style }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: targetLang, voice }],
        },
        store: false,
      });
      if (!interaction.output_audio?.data) {
        throw new Error(`Model ${mId} returned empty audio.`);
      }
      return {
        audioBase64: interaction.output_audio.data,
        mimeType: interaction.output_audio.mime_type || 'audio/wav',
        modelUsed: mId,
        voiceUsed: voice,
      };
    };

    const tryModels = [modelId];
    const fallbackModel = resolveTtsModel(req.body?.fallbackModelId);
    if (fallbackModel !== modelId) tryModels.push(fallbackModel);

    const activeCandidates = tryModels.filter((m) => !isTtsInCooldown(m));
    if (activeCandidates.length === 0) {
      return res.status(429).json({
        ok: false,
        rateLimited: true,
        error: 'TTS quota temporarily exhausted; continuing with instant streaming text.',
      });
    }

    let lastErr: unknown = null;
    for (let i = 0; i < activeCandidates.length; i++) {
      const mId = activeCandidates[i];
      try {
        const result = await trySynthesize(mId);
        setAudioCache(cacheKey, result);
        return res.json({ ok: true, ...result, cached: false, usedFallback: i > 0 });
      } catch (err) {
        const info = extractApiError(err);
        const fbLang = getFallbackTtsLanguageCode(languageCode);
        if (info.status === 400 && fbLang !== languageCode) {
          try {
            const result = await trySynthesize(mId, fbLang);
            setAudioCache(cacheKey, result);
            return res.json({ ok: true, ...result, cached: false, usedFallback: true });
          } catch (innerErr) {
            recordTtsError(mId, innerErr);
            lastErr = innerErr;
            continue;
          }
        }
        recordTtsError(mId, err);
        lastErr = err;
      }
    }
    const e = extractApiError(lastErr);
    return res.status(e.status).json({ ok: false, rateLimited: e.status === 429, error: e.message });
  });

  // 6. LOW-LATENCY SSE STREAMING DIALOGUE (decouples text display from TTS synthesis!)
  app.post('/api/agent/speak-stream', async (req, res) => {
    if (!hasApiKey()) {
      return res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured.' });
    }
    const {
      context,
      primaryPersonality,
      secondaryPersonality,
      modelId,
      fallbackModelId,
      intelligenceLevel,
      phaseLabel,
    } = req.body ?? {};

    if (!context?.self) {
      return res.status(400).json({ ok: false, error: 'Missing character context.' });
    }

    const chosenModel = resolveTextModel(modelId, fallbackModelId);
    const thinkingLevel =
      intelligenceLevel === 'mastermind'
        ? 'medium'
        : chosenModel === 'gemini-4-hydrogen'
          ? 'low'
          : 'minimal';

    const { systemInstruction, userPrompt } = buildMultilingualDialoguePrompts({
      context,
      primaryPersonality: primaryPersonality as PersonalityArchetypeId,
      secondaryPersonality: secondaryPersonality as PersonalityArchetypeId,
      phaseLabel,
    });

    const streamingPrompt = `${userPrompt}

OUTPUT FORMAT (STRICT — follow exactly!):
Line 1: META: {"emotion":"<emotion>","stance":"<stance>","targetSeatId":<int or -1>,"intensity":<0.3-1.0>,"vocalTag":"none","theory":"<short internal theory under 14 words>","suspicionDelta":<int -15 to 25>}
Line 2: <ONLY your natural spoken dialogue in ${context.self.nativeLanguage || 'اللهجة المصرية'} (NO Fusha!), zero quotes, zero labels, zero markdown>`;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) clientClosed = true;
    });

    const parseMetaLine = (line: string) => {
      const cleaned = line.replace(/^META:\s*/i, '').trim();
      const parsed = safeJsonParse<Record<string, any>>(cleaned, {});
      const emotion: Emotion = EMOTION_LIST.includes(parsed.emotion) ? parsed.emotion : 'suspicious';
      const stance: DialogueStance = STANCE_LIST.includes(parsed.stance) ? parsed.stance : 'observation';
      const targetSeatId =
        typeof parsed.targetSeatId === 'number' && parsed.targetSeatId >= 0 ? parsed.targetSeatId : undefined;
      const intensity = Math.max(0.25, Math.min(1, Number(parsed.intensity) || 0.72));
      const vocalTag = ['none', 'laugh', 'gasp', 'breath', 'sigh'].includes(parsed.vocalTag)
        ? parsed.vocalTag
        : emotion === 'laughing'
          ? 'laugh'
          : 'none';
      const theory = typeof parsed.theory === 'string' ? parsed.theory.trim().slice(0, 140) : '';
      const suspicionDelta =
        typeof parsed.suspicionDelta === 'number'
          ? Math.max(-15, Math.min(25, Math.round(parsed.suspicionDelta)))
          : stance === 'accuse'
            ? 14
            : stance === 'defend'
              ? -8
              : 0;

      return {
        emotion,
        stance,
        targetSeatId,
        intensity,
        vocalTag,
        theory,
        suspicionShift:
          targetSeatId !== undefined && suspicionDelta !== 0
            ? [{ seatId: targetSeatId, delta: suspicionDelta }]
            : [],
      };
    };

    const runStream = async (mId: string) => {
      const stream = await ai.interactions.create({
        model: mId,
        input: streamingPrompt,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: mId === 'gemini-4-hydrogen' ? 'low' : thinkingLevel,
        },
        stream: true,
        store: false,
      });

      let headerBuffer = '';
      let headerParsed = false;
      let dialogueAcc = '';
      let parsedMeta = parseMetaLine('{}');

      for await (const event of stream as AsyncIterable<any>) {
        if (clientClosed) break;

        if (
          (event?.event_type === 'step.delta' || event?.event_type === 'content.delta') &&
          event?.delta?.type === 'text' &&
          event.delta.text
        ) {
          const piece: string = event.delta.text;

          if (!headerParsed) {
            headerBuffer += piece;
            const nlIndex = headerBuffer.indexOf('\n');
            if (nlIndex !== -1) {
              const metaLine = headerBuffer.slice(0, nlIndex).trim();
              const rest = headerBuffer.slice(nlIndex + 1);
              if (metaLine.startsWith('META:') || metaLine.startsWith('{')) {
                parsedMeta = parseMetaLine(metaLine);
                headerParsed = true;
                sendEvent({ type: 'meta', modelUsed: mId, ...parsedMeta });
                if (rest) {
                  dialogueAcc += rest;
                  sendEvent({ type: 'delta', text: rest });
                }
              } else {
                // Model skipped META line — stream directly!
                headerParsed = true;
                sendEvent({ type: 'meta', modelUsed: mId, ...parsedMeta });
                dialogueAcc += headerBuffer;
                sendEvent({ type: 'delta', text: headerBuffer });
              }
            } else if (headerBuffer.length > 260) {
              // Safety valve if model never prints newline
              headerParsed = true;
              sendEvent({ type: 'meta', modelUsed: mId, ...parsedMeta });
              dialogueAcc += headerBuffer;
              sendEvent({ type: 'delta', text: headerBuffer });
            }
          } else {
            dialogueAcc += piece;
            sendEvent({ type: 'delta', text: piece });
          }
        }
      }

      if (!headerParsed && headerBuffer.trim()) {
        // Handle single-line response gracefully
        const cleanedLine = headerBuffer.replace(/^META:\s*\{[^}]*\}\s*/i, '').trim();
        dialogueAcc = cleanedLine || headerBuffer.trim();
        sendEvent({ type: 'meta', modelUsed: mId, ...parsedMeta });
        sendEvent({ type: 'delta', text: dialogueAcc });
      }

      const finalText = cleanDialogueOutput(dialogueAcc);
      return { finalText, parsedMeta, modelUsed: mId };
    };

    try {
      const result = await runStream(chosenModel);
      if (!clientClosed) {
        sendEvent({
          type: 'done',
          modelUsed: result.modelUsed,
          dialogue: result.finalText,
          speech: {
            emotion: result.parsedMeta.emotion,
            intensity: result.parsedMeta.intensity,
            speed: 1.0,
            emphasis: '',
            pauseMs: 140,
            deliveryStyle: `${context.self.nativeLanguage || 'native'} conversational`,
            vocalTag: result.parsedMeta.vocalTag,
          },
          stance: result.parsedMeta.stance,
          targetSeatId: result.parsedMeta.targetSeatId,
          theory: result.parsedMeta.theory,
          suspicionShift: result.parsedMeta.suspicionShift,
        });
      }
      res.end();
    } catch (err) {
      const e = extractApiError(err);
      if (!clientClosed) {
        sendEvent({ type: 'error', status: e.status, error: e.message });
      }
      res.end();
    }
  });

  // 7. Non-streaming structured dialogue backup
  app.post('/api/agent/speak', async (req, res) => {
    if (!hasApiKey()) {
      return res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured.' });
    }
    const {
      context,
      primaryPersonality,
      secondaryPersonality,
      modelId,
      fallbackModelId,
      intelligenceLevel,
      phaseLabel,
    } = req.body ?? {};

    if (!context?.self) {
      return res.status(400).json({ ok: false, error: 'Missing character context.' });
    }

    const chosenModel = resolveTextModel(modelId, fallbackModelId);
    const thinkingLevel =
      intelligenceLevel === 'mastermind'
        ? 'medium'
        : chosenModel === 'gemini-4-hydrogen'
          ? 'low'
          : 'minimal';

    const { systemInstruction, userPrompt } = buildMultilingualDialoguePrompts({
      context,
      primaryPersonality: primaryPersonality as PersonalityArchetypeId,
      secondaryPersonality: secondaryPersonality as PersonalityArchetypeId,
      phaseLabel,
    });

    const schema = {
      type: 'object',
      properties: {
        dialogue: { type: 'string' },
        emotion: { type: 'string', enum: EMOTION_LIST },
        stance: { type: 'string', enum: STANCE_LIST },
        intensity: { type: 'number' },
        speed: { type: 'number' },
        deliveryStyle: { type: 'string' },
        vocalTag: { type: 'string', enum: ['none', 'laugh', 'gasp', 'breath', 'sigh'] },
        targetSeatId: { type: 'integer' },
        theory: { type: 'string' },
        suspicionShift: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              seatId: { type: 'integer' },
              delta: { type: 'integer' },
            },
            required: ['seatId', 'delta'],
          },
        },
      },
      required: ['dialogue', 'emotion', 'stance', 'intensity', 'speed', 'deliveryStyle', 'vocalTag', 'targetSeatId'],
    };

    try {
      const interaction = await ai.interactions.create({
        model: chosenModel,
        input: userPrompt,
        system_instruction: `${systemInstruction}\nReturn valid JSON matching the schema.`,
        generation_config: { thinking_level: chosenModel === 'gemini-4-hydrogen' ? 'low' : thinkingLevel },
        response_format: { type: 'text', mime_type: 'application/json', schema },
        store: false,
      });
      const data = safeJsonParse<any>(interaction.output_text, null);
      if (!data?.dialogue) {
        return res.status(502).json({ ok: false, error: 'Model returned invalid dialogue JSON.' });
      }
      const validEmotion: Emotion = EMOTION_LIST.includes(data.emotion) ? data.emotion : 'calm';
      const validStance: DialogueStance = STANCE_LIST.includes(data.stance) ? data.stance : 'observation';
      res.json({
        ok: true,
        modelUsed: chosenModel,
        dialogue: cleanDialogueOutput(data.dialogue),
        speech: {
          emotion: validEmotion,
          intensity: Math.max(0.2, Math.min(1, Number(data.intensity) || 0.7)),
          speed: Math.max(0.85, Math.min(1.2, Number(data.speed) || 1.0)),
          emphasis: '',
          pauseMs: 140,
          deliveryStyle: data.deliveryStyle || 'natural native conversational',
          vocalTag: data.vocalTag || 'none',
        },
        stance: validStance,
        theory: typeof data.theory === 'string' ? data.theory.slice(0, 140) : '',
        targetSeatId: data.targetSeatId >= 0 ? data.targetSeatId : undefined,
        suspicionShift: Array.isArray(data.suspicionShift) ? data.suspicionShift : [],
      });
    } catch (err) {
      const e = extractApiError(err);
      res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  // 8. Private Killer night chat (multilingual & strategic)
  app.post('/api/agent/killer-chat', async (req, res) => {
    if (!hasApiKey()) {
      return res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured.' });
    }
    const { context, modelId, fallbackModelId } = req.body ?? {};
    if (!context?.self || context.self.role !== 'killer') {
      return res.status(400).json({ ok: false, error: 'Invalid killer context.' });
    }
    const validTargets = context.alivePlayers.filter(
      (p: { seatId: number }) => p.seatId !== context.self.seatId && p.seatId !== context.self.partnerKiller?.seatId,
    );
    const chosenModel = resolveTextModel(modelId, fallbackModelId);
    const schema = {
      type: 'object',
      properties: {
        message: { type: 'string' },
        targetSeatId: { type: 'integer' },
        emotion: { type: 'string', enum: ['suspicious', 'confident', 'calm', 'sarcastic', 'excited'] },
      },
      required: ['message', 'targetSeatId', 'emotion'],
    };
    try {
      const interaction = await ai.interactions.create({
        model: chosenModel,
        system_instruction: `You are SECRET KILLER "${context.self.name}" (${context.self.nationality}) whispering privately to your partner "${context.self.partnerKiller?.name || ''}" at night. Speak 1 very short natural colloquial sentence in ${context.self.nativeLanguage || 'اللهجة المصرية'} (NO Fusha!). Dialect: ${context.self.dialectHint || ''}. Return JSON only.`,
        input: `Round ${context.round}. Valid targets: ${validTargets.map((p: any) => `${p.nativeName || p.name} (seat ${p.seatId})`).join(', ')}. Match summary: ${context.matchSummary || ''}. Key evidence: ${(context.self.strategicMemory?.keyEvidence ?? []).join(' | ') || 'None'}. Recent public talk: ${(context.recentPublicDialogue ?? []).slice(-4).map((d: any) => `${d.speaker}: ${d.text}`).join(' | ') || 'Night 1 opening'}. Partner whispers: ${(context.killerPrivateChat ?? []).map((m: any) => `${m.speaker}: ${m.text}`).join(' | ') || 'None yet'}. Pick the smartest player to eliminate (e.g. suspected Detective/Doctor or sharp voice) and briefly say why.`,
        generation_config: { thinking_level: chosenModel === 'gemini-4-hydrogen' ? 'low' : 'minimal' },
        response_format: { type: 'text', mime_type: 'application/json', schema },
        store: false,
      });
      const data = safeJsonParse<any>(interaction.output_text, null);
      if (!data?.message) return res.status(502).json({ ok: false, error: 'Invalid killer chat output.' });
      res.json({ ok: true, modelUsed: chosenModel, ...data });
    } catch (err) {
      const e = extractApiError(err);
      res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  // 9. Independent AI vote decision (secret vote grounded in full memory!)
  app.post('/api/agent/vote', async (req, res) => {
    if (!hasApiKey()) {
      return res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured.' });
    }
    const { context, candidates, modelId, fallbackModelId } = req.body ?? {};
    if (!context?.self || !Array.isArray(candidates) || candidates.length === 0) {
      return res.status(400).json({ ok: false, error: 'Invalid vote request.' });
    }
    const chosenModel = resolveTextModel(modelId, fallbackModelId);
    const candidateNames = context.alivePlayers
      .filter((p: { seatId: number }) => candidates.includes(p.seatId))
      .map((p: { seatId: number; name: string }) => `${p.name} (seat ${p.seatId})`)
      .join(', ');

    const schema = {
      type: 'object',
      properties: {
        targetSeatId: { type: 'integer' },
        reason: { type: 'string' },
        emotion: { type: 'string', enum: EMOTION_LIST },
      },
      required: ['targetSeatId', 'reason', 'emotion'],
    };
    try {
      const interaction = await ai.interactions.create({
        model: chosenModel,
        system_instruction: `You are "${context.self.name}" (${context.self.nationality}), secret role "${context.self.role}". Cast your SECRET elimination vote. If you are a killer, NEVER vote for your partner (${context.self.partnerKiller?.name || 'none'}). Give a sharp 8–16 word reason in natural colloquial ${context.self.nativeLanguage || 'اللهجة المصرية'} (NO Fusha!) referencing actual contradictions, votes, or behavior.`,
        input: `Candidates: ${candidateNames}.
Match summary: ${context.matchSummary || 'None'}.
Private notes: ${(context.self.privateNotes ?? []).join(' | ') || 'None'}.
Contradictions: ${(context.self.strategicMemory?.contradictions ?? []).join(' | ') || 'None'}.
Alliances: ${(context.self.strategicMemory?.alliances ?? []).join(' | ') || 'None'}.
Your theory: ${context.self.currentTheory || 'None'}.
Voting history: ${context.votingHistorySummary || 'None'}.
Recent claims: ${(context.recentPublicDialogue ?? []).slice(-6).map((d: any) => `${d.speaker}: ${d.text}`).join(' | ')}.`,
        generation_config: { thinking_level: chosenModel === 'gemini-4-hydrogen' ? 'low' : 'minimal' },
        response_format: { type: 'text', mime_type: 'application/json', schema },
        store: false,
      });
      const data = safeJsonParse<any>(interaction.output_text, null);
      if (!data) return res.status(502).json({ ok: false, error: 'Invalid vote output.' });
      res.json({
        ok: true,
        targetSeatId: candidates.includes(data.targetSeatId) ? data.targetSeatId : candidates[0],
        reason: cleanDialogueOutput(data.reason || ''),
        emotion: EMOTION_LIST.includes(data.emotion) ? data.emotion : 'suspicious',
      });
    } catch (err) {
      const e = extractApiError(err);
      res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  // 10. AI Night action (Doctor save or Detective investigate)
  app.post('/api/agent/night-action', async (req, res) => {
    if (!hasApiKey()) {
      return res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured.' });
    }
    const { context, validTargets, modelId, fallbackModelId } = req.body ?? {};
    if (!context?.self || !Array.isArray(validTargets) || validTargets.length === 0) {
      return res.status(400).json({ ok: false, error: 'Invalid night action request.' });
    }
    const chosenModel = resolveTextModel(modelId, fallbackModelId);
    const listStr = context.alivePlayers
      .filter((p: { seatId: number }) => validTargets.includes(p.seatId))
      .map((p: { seatId: number; name: string }) => `${p.name} (seat ${p.seatId})`)
      .join(', ');
    const roleTask =
      context.self.role === 'doctor'
        ? 'Choose one player to save tonight (prioritize vocal town players or likely killer targets).'
        : 'Choose one player to investigate tonight (prioritize suspicious or influential players you have not checked).';
    const schema = {
      type: 'object',
      properties: {
        targetSeatId: { type: 'integer' },
      },
      required: ['targetSeatId'],
    };
    try {
      const interaction = await ai.interactions.create({
        model: chosenModel,
        system_instruction: `You are ${context.self.name} (${context.self.nationality}), role ${context.self.role}. ${roleTask} Return JSON only.`,
        input: `Valid targets: ${listStr}. Match summary: ${context.matchSummary || 'Round 1'}. Contradictions: ${(context.self.strategicMemory?.contradictions ?? []).join(' | ') || 'None'}. Notes: ${(context.self.privateNotes ?? []).join(' | ') || 'None'}. Recent talk: ${(context.recentPublicDialogue ?? []).slice(-4).map((d: any) => `${d.speaker}: ${d.text}`).join(' | ') || 'Round 1'}.`,
        generation_config: { thinking_level: chosenModel === 'gemini-4-hydrogen' ? 'low' : 'minimal' },
        response_format: { type: 'text', mime_type: 'application/json', schema },
        store: false,
      });
      const data = safeJsonParse<any>(interaction.output_text, null);
      const pick = data && validTargets.includes(data.targetSeatId) ? data.targetSeatId : validTargets[0];
      res.json({ ok: true, targetSeatId: pick });
    } catch (err) {
      const e = extractApiError(err);
      res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  // Frontend mounting (Vite middleware in dev, dist in prod)
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`THE KILLER server running on http://localhost:${PORT} (Gemini key configured: ${hasApiKey()})`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
