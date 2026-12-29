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
import type { Emotion, GeminiModelInfo, PersonalityArchetypeId } from './src/game/types.ts';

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

// Simple LRU audio cache (max 40 synthesized WAVs)
const audioCache = new Map<string, { audioBase64: string; mimeType: string; modelUsed: string; voiceUsed: string }>();
const MAX_CACHE_ENTRIES = 40;

function setAudioCache(key: string, val: { audioBase64: string; mimeType: string; modelUsed: string; voiceUsed: string }) {
  if (audioCache.has(key)) audioCache.delete(key);
  audioCache.set(key, val);
  if (audioCache.size > MAX_CACHE_ENTRIES) {
    const oldest = audioCache.keys().next().value;
    if (oldest) audioCache.delete(oldest);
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

function buildEmotionSpeechStyle(emotion: Emotion, intensity: number, deliveryStyle?: string, gender?: string): string {
  const intensityWord = intensity > 0.75 ? 'strongly' : intensity > 0.45 ? 'moderately' : 'subtly';
  const personaBase = gender === 'female' ? 'Natural Egyptian Arabic female speaker' : 'Natural Egyptian Arabic male speaker';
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
    sarcastic: 'wry, teasing, ironic Egyptian dry humor',
    calm: 'composed, balanced, steady, relaxed cadence',
    excited: 'energetic, animated, brisk enthusiastic delivery',
    fearful: 'uneasy, whispered tension, anxious pauses',
    confused: 'puzzled, questioning rise, thinking mid-sentence',
  };
  const extra = deliveryStyle ? `, ${deliveryStyle}` : '';
  return `${personaBase} speaking Cairo colloquial dialect (${intensityWord} ${emotionMap[emotion] || 'natural conversational tone'})${extra}.`;
}

function formatTextWithVocalBurst(text: string, vocalTag: string | undefined, modelId: string): string {
  if (modelId !== 'gemini-3.8-flash-tts') return text;
  if (!vocalTag || vocalTag === 'none') return text;
  if (vocalTag === 'laugh') return `<laugh> ${text}`;
  if (vocalTag === 'gasp') return `<gasp> ${text}`;
  if (vocalTag === 'breath') return `<breath> ${text}`;
  if (vocalTag === 'sigh') return `<breath> ${text}`;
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
            const clean = item.name.replace(/^models\//, '');
            liveIds.add(clean);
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
    const start = Date.now();
    try {
      const interaction = await ai.interactions.create({
        model: modelId,
        input: 'قول جملة واحدة قصيرة بالمصري العامي كأنك قاعد في لعبة تحقيق وبتشك في واحد صاحبك.',
        system_instruction: 'إنت شخصية مصرية طبيعية في لعبة ذكاء اجتماعي. رد بجملة مصرية عامية قصيرة جداً من غير فصحى.',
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

  // 4. Test a TTS voice model
  app.post('/api/voice/test', async (req, res) => {
    if (!hasApiKey()) {
      return res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured on the server.' });
    }
    const modelId = resolveTtsModel(req.body?.modelId);
    const gender = req.body?.gender === 'female' ? 'female' : 'male';
    const voice = resolveVoice(req.body?.voiceName, gender);
    const emotion: Emotion = EMOTION_LIST.includes(req.body?.emotion) ? req.body.emotion : 'suspicious';
    const sampleText = typeof req.body?.text === 'string' && req.body.text.trim()
      ? req.body.text.trim().slice(0, 240)
      : emotion === 'laughing'
        ? 'والله أنا لو قاتل كنت هبقى أذكى من كده شوية، ده كلام يتقال برضه؟'
        : emotion === 'angry'
          ? 'إنت بتقول إيه يا عم؟ إنت كده بتتهمني من غير أي دليل!'
          : 'استنى بس، أنا لاحظت حاجة غريبة في كلامك من أول الجولة.';

    const style = buildEmotionSpeechStyle(emotion, 0.85, undefined, gender);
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
          speech_config: [{ language: 'ar-EG', voice }],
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

  // 5. Synthesize character dialogue speech (cached WAV)
  app.post('/api/voice/synthesize', async (req, res) => {
    if (!hasApiKey()) {
      return res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured.' });
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 420) : '';
    if (!text) return res.status(400).json({ ok: false, error: 'Text is required.' });

    const modelId = resolveTtsModel(req.body?.modelId, req.body?.fallbackModelId);
    const gender = req.body?.gender === 'female' ? 'female' : 'male';
    const voice = resolveVoice(req.body?.voiceName, gender);
    const emotion: Emotion = EMOTION_LIST.includes(req.body?.emotion) ? req.body.emotion : 'calm';
    const intensity = Math.max(0.2, Math.min(1, Number(req.body?.intensity ?? 0.7)));
    const deliveryStyle = typeof req.body?.deliveryStyle === 'string' ? req.body.deliveryStyle.slice(0, 120) : undefined;
    const vocalTag = typeof req.body?.vocalTag === 'string' ? req.body.vocalTag : 'none';

    const cacheKey = `${modelId}|${voice}|${emotion}|${vocalTag}|${text}`;
    const cached = audioCache.get(cacheKey);
    if (cached) {
      return res.json({ ok: true, ...cached, cached: true });
    }

    const style = buildEmotionSpeechStyle(emotion, intensity, deliveryStyle, gender);
    const formatted = formatTextWithVocalBurst(text, vocalTag, modelId);

    const trySynthesize = async (mId: string) => {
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
          speech_config: [{ language: 'ar-EG', voice }],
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

    try {
      const result = await trySynthesize(modelId);
      setAudioCache(cacheKey, result);
      return res.json({ ok: true, ...result, cached: false });
    } catch (err) {
      const fallbackModel = resolveTtsModel(req.body?.fallbackModelId);
      if (fallbackModel !== modelId) {
        try {
          const result = await trySynthesize(fallbackModel);
          setAudioCache(cacheKey, result);
          return res.json({ ok: true, ...result, cached: false, usedFallback: true });
        } catch (err2) {
          const e2 = extractApiError(err2);
          return res.status(e2.status).json({ ok: false, error: e2.message });
        }
      }
      const e = extractApiError(err);
      return res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  // 6. Generate independent AI character Egyptian Arabic dialogue + emotion + suspicion updates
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

    const p1 = PERSONALITY_ARCHETYPES[primaryPersonality as PersonalityArchetypeId] ?? PERSONALITY_ARCHETYPES.calm;
    const p2 = PERSONALITY_ARCHETYPES[secondaryPersonality as PersonalityArchetypeId] ?? PERSONALITY_ARCHETYPES.observant;
    const chosenModel = resolveTextModel(modelId, fallbackModelId);
    const thinkingLevel =
      intelligenceLevel === 'mastermind'
        ? 'medium'
        : chosenModel === 'gemini-4-hydrogen'
          ? 'low'
          : 'minimal';

    const roleDirective =
      context.self.role === 'killer'
        ? `إنت قاتل سري (معاك شريكك: ${context.self.partnerKiller?.name || 'مش موجود'}). اوعى تكشف نفسك أو شريكك! راوغ ووجه الشك على غيرك بطبيعية وذكاء.`
        : context.self.role === 'detective'
          ? `إنت المحقق السري. استخدم ملاحظاتك الخاصة بحذر وذكاء عشان تقنع الناس، ومش لازم تعلن دورك فوراً لو ده خطر عليك.`
          : context.self.role === 'doctor'
            ? `إنت الدكتور السري اللي بتنقذ الناس بالليل. دافع عن الأبرياء من غير ما تخلي القتلة يعرفوك بسهولة.`
            : `إنت مواطن بريء وعايز تكشف القاتلين الاتنين بالمنطق وملاحظة التناقضات.`;

    const systemInstruction = `إنت "${context.self.name}" (${context.self.gender === 'female' ? 'ست/بنت مصرية' : 'راجل/شاب مصري'}) قاعد على ترابيزة لعبة "القاتل" (مافيا مصرية).
شخصيتك الأساسية: ${p1.labelAr} (${p1.toneDescription})
شخصيتك الثانوية: ${p2.labelAr} (${p2.toneDescription})
أسلوبك في الكلام: ${p1.egyptianHint}
دورك السري (ممنوع تقوله بصراحة لو مش مناسب): ${roleDirective}

قواعد صارمة جداً:
1. اتكلم **مصري عامي طبيعي 100%** كأنك قاعد مع صحابك في القاهرة! ممنوع الفصحى تماماً، وممنوع الترجمة الحرفية.
2. جملة أو جملتين بس (من 12 لـ 32 كلمة بالكتير) عشان الحوار يبقى حيوي وسريع ومؤثر.
3. ما تكررش نفس الكلام اللي اتقال قبلك. رد على آخر كلام أو وجّه اتهام/سؤال/نكتة ساخرة لشخص محدد بالاسم.
4. اختار شعور حقيقي مطابق للمعنى من القائمة دي فقط: ${EMOTION_LIST.join(', ')}.
5. ارجع JSON فقط مطابق للـ schema.`;

    const prompt = `المرحلة الحالية: ${phaseLabel || context.phase} — الجولة رقم ${context.round}.
الأحياء حالياً: ${context.alivePlayers.map((p: { seatId: number; name: string }) => `${p.name} (مقعد ${p.seatId})`).join('، ')}.
اللي خرجوا: ${context.eliminatedPlayers.length ? context.eliminatedPlayers.map((p: { name: string; cause: string }) => `${p.name} (${p.cause === 'murder' ? 'اتقتل' : 'اتصوت ضده'})`).join('، ') : 'لسه مفيش'}.
ملاحظاتك السرية: ${context.self.privateNotes?.join(' | ') || 'مفيش'}.
آخر كلام اتقال على الترابيزة:
${context.recentPublicDialogue.map((d: { speaker: string; text: string; emotion: string }) => `- ${d.speaker} [${d.emotion}]: "${d.text}"`).join('\n') || '(أول كلام في الجولة)'}

قل دورك دلوقتي بالمصري الطبيعي وحدد targetSeatId لو بتوجه كلامك أو اتهامك لشخص معين (أو -1 لو كلامك للكل).`;

    const schema = {
      type: 'object',
      properties: {
        dialogue: { type: 'string' },
        emotion: { type: 'string', enum: EMOTION_LIST },
        intensity: { type: 'number' },
        speed: { type: 'number' },
        emphasis: { type: 'string' },
        pauseMs: { type: 'integer' },
        deliveryStyle: { type: 'string' },
        vocalTag: { type: 'string', enum: ['none', 'laugh', 'gasp', 'breath', 'sigh'] },
        targetSeatId: { type: 'integer' },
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
      required: ['dialogue', 'emotion', 'intensity', 'speed', 'deliveryStyle', 'vocalTag', 'targetSeatId'],
    };

    const callModel = async (mId: string) => {
      const interaction = await ai.interactions.create({
        model: mId,
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: mId === 'gemini-4-hydrogen' ? 'low' : thinkingLevel },
        response_format: { type: 'text', mime_type: 'application/json', schema },
        store: false,
      });
      return safeJsonParse(interaction.output_text, null as null | {
        dialogue: string;
        emotion: Emotion;
        intensity: number;
        speed: number;
        emphasis?: string;
        pauseMs?: number;
        deliveryStyle: string;
        vocalTag: 'none' | 'laugh' | 'gasp' | 'breath' | 'sigh';
        targetSeatId: number;
        suspicionShift?: Array<{ seatId: number; delta: number }>;
      });
    };

    try {
      let data = await callModel(chosenModel);
      if (!data?.dialogue) {
        const fb = resolveTextModel(fallbackModelId);
        data = await callModel(fb);
      }
      if (!data?.dialogue) {
        return res.status(502).json({ ok: false, error: 'Model returned invalid dialogue JSON.' });
      }
      const validEmotion: Emotion = EMOTION_LIST.includes(data.emotion) ? data.emotion : 'calm';
      res.json({
        ok: true,
        modelUsed: chosenModel,
        dialogue: data.dialogue.trim(),
        speech: {
          emotion: validEmotion,
          intensity: Math.max(0.2, Math.min(1, Number(data.intensity) || 0.7)),
          speed: Math.max(0.82, Math.min(1.22, Number(data.speed) || 1.0)),
          emphasis: data.emphasis || '',
          pauseMs: Math.max(0, Math.min(800, Number(data.pauseMs) || 200)),
          deliveryStyle: data.deliveryStyle || 'natural Egyptian colloquial',
          vocalTag: data.vocalTag || 'none',
        },
        targetSeatId: data.targetSeatId >= 0 ? data.targetSeatId : undefined,
        suspicionShift: Array.isArray(data.suspicionShift) ? data.suspicionShift : [],
      });
    } catch (err) {
      const e = extractApiError(err);
      res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  // 7. Private Killer night chat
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
        system_instruction: `إنت القاتل "${context.self.name}" بتهمس لشريكك السري "${context.self.partnerKiller?.name || ''}" بالليل عشان تختاروا ضحية. اتكلم مصري عامي سري وقصير جداً (جملة واحدة). ارجع JSON فقط.`,
        input: `الجولة ${context.round}. الضحايا المتاحين: ${validTargets.map((p: { seatId: number; name: string }) => `${p.name} (مقعد ${p.seatId})`).join('، ')}. كلامكم اللي فات: ${context.killerPrivateChat.map((m: { speaker: string; text: string }) => `${m.speaker}: ${m.text}`).join(' | ') || 'لسه بدأتوا تتكلموا'}. اختار مين نخلص عليه الليلة وليه؟`,
        generation_config: { thinking_level: chosenModel === 'gemini-4-hydrogen' ? 'low' : 'minimal' },
        response_format: { type: 'text', mime_type: 'application/json', schema },
        store: false,
      });
      const data = safeJsonParse(interaction.output_text, null as null | { message: string; targetSeatId: number; emotion: Emotion });
      if (!data?.message) return res.status(502).json({ ok: false, error: 'Invalid killer chat output.' });
      res.json({ ok: true, modelUsed: chosenModel, ...data });
    } catch (err) {
      const e = extractApiError(err);
      res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  // 8. Independent AI vote decision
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
      .map((p: { seatId: number; name: string }) => `${p.name} (مقعد ${p.seatId})`)
      .join('، ');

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
        system_instruction: `إنت "${context.self.name}" ودورك السري هو "${context.self.role}". اختار مين تصوت ضده للخروج من الترابيزة. لو إنت قاتل ماتصوتش ضد شريكك (${context.self.partnerKiller?.name || 'مفيش'}). اكتب سبب مصري عامي قصير جداً (8-16 كلمة).`,
        input: `المرشحين للتصويت: ${candidateNames}.\nملاحظاتك السرية: ${context.self.privateNotes?.join(' | ') || 'مفيش'}.\nآخر كلام: ${context.recentPublicDialogue.slice(-6).map((d: { speaker: string; text: string }) => `${d.speaker}: ${d.text}`).join(' | ')}.`,
        generation_config: { thinking_level: chosenModel === 'gemini-4-hydrogen' ? 'low' : 'minimal' },
        response_format: { type: 'text', mime_type: 'application/json', schema },
        store: false,
      });
      const data = safeJsonParse(interaction.output_text, null as null | { targetSeatId: number; reason: string; emotion: Emotion });
      if (!data) return res.status(502).json({ ok: false, error: 'Invalid vote output.' });
      res.json({
        ok: true,
        targetSeatId: candidates.includes(data.targetSeatId) ? data.targetSeatId : candidates[0],
        reason: data.reason || 'إحساسي بيقول إن هو ورا اللي بيحصل.',
        emotion: EMOTION_LIST.includes(data.emotion) ? data.emotion : 'suspicious',
      });
    } catch (err) {
      const e = extractApiError(err);
      res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  // 9. AI Night action (Doctor save or Detective investigate)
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
      .map((p: { seatId: number; name: string }) => `${p.name} (مقعد ${p.seatId})`)
      .join('، ');
    const roleTask = context.self.role === 'doctor' ? 'اختار شخص تحميه الليلة من القتل' : 'اختار شخص تفحصه وتعرف هو قاتل ولا بريء';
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
        system_instruction: `إنت ${context.self.name} ودورك ${context.self.role}. ${roleTask}. ارجع JSON فقط.`,
        input: `المتاحين: ${listStr}. ملاحظاتك: ${context.self.privateNotes?.join(' | ') || 'مفيش'}.`,
        generation_config: { thinking_level: chosenModel === 'gemini-4-hydrogen' ? 'low' : 'minimal' },
        response_format: { type: 'text', mime_type: 'application/json', schema },
        store: false,
      });
      const data = safeJsonParse(interaction.output_text, null as null | { targetSeatId: number });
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
