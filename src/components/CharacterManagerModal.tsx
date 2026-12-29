import React, { useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import {
  CharacterTemplate,
  Emotion,
  Gender,
  PersonalityArchetypeId,
} from '../game/types';
import {
  DEFAULT_CHARACTER_POOL,
  GEMINI_MODEL_REGISTRY,
  PERSONALITY_ARCHETYPES,
  VOICE_PROFILES,
} from '../game/catalog';
import { CharacterAvatar } from './CharacterAvatar';

interface CharacterManagerModalProps {
  pool: CharacterTemplate[];
  onUpdatePool: (next: CharacterTemplate[]) => void;
  onClose: () => void;
}

export const CharacterManagerModal: React.FC<CharacterManagerModalProps> = ({
  pool,
  onUpdatePool,
  onClose,
}) => {
  const [selectedId, setSelectedId] = useState<string>(pool[0]?.id ?? '');
  const [previewEmotion, setPreviewEmotion] = useState<Emotion>('calm');
  const [previewSpeaking, setPreviewSpeaking] = useState<boolean>(false);

  const selected = pool.find((c) => c.id === selectedId) ?? pool[0];
  const males = pool.filter((c) => c.gender === 'male').length;
  const females = pool.filter((c) => c.gender === 'female').length;

  const updateSelected = (patch: Partial<CharacterTemplate>) => {
    if (!selected) return;
    onUpdatePool(pool.map((c) => (c.id === selected.id ? { ...c, ...patch } : c)));
  };

  const textModels = GEMINI_MODEL_REGISTRY.filter((m) => m.family === 'text');
  const ttsModels = GEMINI_MODEL_REGISTRY.filter((m) => m.family === 'tts');
  const traitIds = Object.keys(PERSONALITY_ARCHETYPES) as PersonalityArchetypeId[];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Character Pool Management"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4"
    >
      <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#d4a359]/35 bg-[#100d0d] shadow-[0_32px_90px_rgba(0,0,0,0.92)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div>
            <h2 className="font-display text-xl font-bold tracking-wide text-[#f4efe6]">
              Character Pool Manager
            </h2>
            <p className="mt-0.5 text-xs text-[#b8a995]">
              {pool.length} Characters · {males} Male · {females} Female — Random mix generated every match
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onUpdatePool(DEFAULT_CHARACTER_POOL)}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/15 px-3 py-1.5 text-xs text-[#c2b39f] hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              aria-label="Close character manager"
              onClick={onClose}
              className="rounded-md p-2 text-[#a39684] hover:bg-white/5 hover:text-[#f4efe6] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Two-column body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left roster */}
          <div className="parlor-scroll w-64 sm:w-72 overflow-y-auto border-r border-white/10 bg-[#141010] p-3 space-y-1.5">
            {pool.map((ch) => {
              const active = selected?.id === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setSelectedId(ch.id)}
                  className={`flex w-full items-center gap-3 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[#e8b878]/65 bg-[#231815]'
                      : 'border-transparent hover:bg-white/5'
                  }`}
                >
                  <CharacterAvatar appearance={ch.appearance} gender={ch.gender} emotion="calm" size={40} showExpressionAnim={false} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-arabic text-sm font-bold text-[#f4efe6]">{ch.name}</p>
                    <p className="truncate text-[11px] text-[#a39684]">
                      {ch.nameEn} · {ch.gender === 'female' ? 'F' : 'M'} · {ch.preferredVoice}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right editor */}
          {selected && (
            <div className="parlor-scroll flex-1 overflow-y-auto p-6 space-y-6">
              {/* Live Rig Preview */}
              <div className="flex flex-wrap items-center gap-6 rounded-xl border border-white/10 bg-[#161212] p-5">
                <CharacterAvatar
                  appearance={selected.appearance}
                  gender={selected.gender}
                  emotion={previewEmotion}
                  isSpeaking={previewSpeaking}
                  amplitude={previewSpeaking ? 0.65 : 0}
                  size={128}
                  name={selected.name}
                />
                <div className="flex-1 min-w-[220px]">
                  <h3 className="font-arabic text-xl font-bold text-[#f4efe6]">
                    {selected.name} <span className="font-sans text-sm font-normal text-[#b8a995]">({selected.nameEn})</span>
                  </h3>
                  <p dir="rtl" className="mt-1 text-right font-arabic text-xs text-[#c2b39f]">{selected.bio}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(['calm', 'happy', 'laughing', 'angry', 'suspicious', 'surprised', 'sad', 'nervous', 'sarcastic'] as Emotion[]).map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => setPreviewEmotion(em)}
                        className={`rounded px-2 py-1 text-[11px] cursor-pointer ${
                          previewEmotion === em
                            ? 'bg-[#b91c1c] text-white'
                            : 'bg-white/5 text-[#c2b39f] hover:text-white'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setPreviewSpeaking((s) => !s)}
                      className={`rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                        previewSpeaking ? 'bg-[#d4a359] text-black' : 'bg-white/10 text-[#f4efe6]'
                      }`}
                    >
                      {previewSpeaking ? 'Stop Talk' : 'Preview Talk'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Fields */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#d4a359]">Arabic Name</label>
                  <input
                    type="text"
                    dir="rtl"
                    value={selected.name}
                    onChange={(e) => updateSelected({ name: e.target.value })}
                    className="mt-1 w-full rounded-md border border-white/15 bg-[#0c0909] px-3 py-2 font-arabic text-sm text-[#f4efe6]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#d4a359]">English Label</label>
                  <input
                    type="text"
                    value={selected.nameEn}
                    onChange={(e) => updateSelected({ nameEn: e.target.value })}
                    className="mt-1 w-full rounded-md border border-white/15 bg-[#0c0909] px-3 py-2 text-sm text-[#f4efe6]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#d4a359]">Gender</label>
                  <select
                    value={selected.gender}
                    onChange={(e) => updateSelected({ gender: e.target.value as Gender })}
                    className="mt-1 w-full rounded-md border border-white/15 bg-[#0c0909] px-3 py-2 text-sm text-[#f4efe6]"
                  >
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#d4a359]">Preferred Voice</label>
                  <select
                    value={selected.preferredVoice}
                    onChange={(e) => updateSelected({ preferredVoice: e.target.value })}
                    className="mt-1 w-full rounded-md border border-white/15 bg-[#0c0909] px-3 py-2 text-sm text-[#f4efe6]"
                  >
                    {VOICE_PROFILES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.gender}) · {v.tone}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#d4a359]">Primary Personality</label>
                  <select
                    value={selected.defaultPrimaryPersonality}
                    onChange={(e) => updateSelected({ defaultPrimaryPersonality: e.target.value as PersonalityArchetypeId })}
                    className="mt-1 w-full rounded-md border border-white/15 bg-[#0c0909] px-3 py-2 text-sm text-[#f4efe6]"
                  >
                    {traitIds.map((t) => (
                      <option key={t} value={t}>
                        {PERSONALITY_ARCHETYPES[t].label} — {PERSONALITY_ARCHETYPES[t].labelAr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#d4a359]">Secondary Personality</label>
                  <select
                    value={selected.defaultSecondaryPersonality}
                    onChange={(e) => updateSelected({ defaultSecondaryPersonality: e.target.value as PersonalityArchetypeId })}
                    className="mt-1 w-full rounded-md border border-white/15 bg-[#0c0909] px-3 py-2 text-sm text-[#f4efe6]"
                  >
                    {traitIds.map((t) => (
                      <option key={t} value={t}>
                        {PERSONALITY_ARCHETYPES[t].label} — {PERSONALITY_ARCHETYPES[t].labelAr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#d4a359]">Preferred AI Text Model</label>
                  <select
                    value={selected.preferredAiModel || ''}
                    onChange={(e) => updateSelected({ preferredAiModel: e.target.value || undefined })}
                    className="mt-1 w-full rounded-md border border-white/15 bg-[#0c0909] px-3 py-2 text-sm text-[#f4efe6]"
                  >
                    <option value="">Auto-assign from enabled pool</option>
                    {textModels.map((m) => (
                      <option key={m.id} value={m.id}>{m.displayName}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#d4a359]">Preferred TTS Voice Model</label>
                  <select
                    value={selected.preferredVoiceModel || ''}
                    onChange={(e) => updateSelected({ preferredVoiceModel: e.target.value || undefined })}
                    className="mt-1 w-full rounded-md border border-white/15 bg-[#0c0909] px-3 py-2 text-sm text-[#f4efe6]"
                  >
                    <option value="">Auto-assign from enabled TTS pool</option>
                    {ttsModels.map((m) => (
                      <option key={m.id} value={m.id}>{m.displayName}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Speed / Volume */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <div className="flex justify-between text-xs text-[#d8cab4]">
                    <span>Speaking Speed</span>
                    <span className="tabular-nums">{selected.speakingSpeed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.8}
                    max={1.25}
                    step={0.02}
                    value={selected.speakingSpeed}
                    onChange={(e) => updateSelected({ speakingSpeed: Number(e.target.value) })}
                    className="mt-1 w-full accent-[#d4a359]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs text-[#d8cab4]">
                    <span>Expressiveness</span>
                    <span className="tabular-nums">{Math.round(selected.expressiveness * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={selected.expressiveness}
                    onChange={(e) => updateSelected({ expressiveness: Number(e.target.value) })}
                    className="mt-1 w-full accent-[#d4a359]"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
