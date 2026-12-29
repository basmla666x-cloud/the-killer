import React, { useEffect, useState } from 'react';
import {
  AudioLines,
  CheckCircle2,
  Cpu,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Volume2,
  X,
  AlertTriangle,
} from 'lucide-react';
import {
  Emotion,
  GameSettings,
  GeminiModelInfo,
  VoiceAssignmentMode,
} from '../game/types';
import { GEMINI_MODEL_REGISTRY, VOICE_PROFILES } from '../game/catalog';
import { discoverModels, testTextModel, testVoiceModel } from '../game/apiClient';
import { audioPlayer } from '../game/audioPlayer';

interface SettingsModalProps {
  settings: GameSettings;
  onUpdate: (next: GameSettings) => void;
  onClose: () => void;
}

type SettingsTab = 'models' | 'voices' | 'gameplay';

export const SettingsModal: React.FC<SettingsModalProps> = ({ settings, onUpdate, onClose }) => {
  const [tab, setTab] = useState<SettingsTab>('voices');
  const [discoveredModels, setDiscoveredModels] = useState<GeminiModelInfo[]>(GEMINI_MODEL_REGISTRY);
  const [discoveryNote, setDiscoveryNote] = useState<string>('Ready to discover Gemini models.');
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [discovering, setDiscovering] = useState(false);

  // Test states
  const [testingTextId, setTestingTextId] = useState<string | null>(null);
  const [textTestResult, setTextTestResult] = useState<Record<string, { ok: boolean; msg: string }>>({});

  const [testVoiceModelId, setTestVoiceModelId] = useState<string>(
    settings.defaultVoiceModel || 'gemini-3.8-flash-lite-tts',
  );
  const [testVoiceName, setTestVoiceName] = useState<string>('Kore');
  const [testEmotion, setTestEmotion] = useState<Emotion>('suspicious');
  const [testingVoice, setTestingVoice] = useState(false);
  const [voiceTestStatus, setVoiceTestStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const runDiscovery = async () => {
    setDiscovering(true);
    try {
      const res = await discoverModels();
      setDiscoveredModels(res.models);
      setDiscoveryNote(res.note);
      setGeminiConfigured(res.geminiConfigured);
    } catch (err) {
      setDiscoveryNote(`Discovery error: ${String(err)}`);
    } finally {
      setDiscovering(false);
    }
  };

  useEffect(() => {
    runDiscovery();
  }, []);

  const toggleTextModel = (id: string) => {
    const exists = settings.enabledTextModels.includes(id);
    const next = exists
      ? settings.enabledTextModels.filter((x) => x !== id)
      : [...settings.enabledTextModels, id];
    if (next.length === 0) return; // keep at least one
    onUpdate({
      ...settings,
      enabledTextModels: next,
      defaultTextModel: next.includes(settings.defaultTextModel) ? settings.defaultTextModel : next[0],
    });
  };

  const toggleVoiceModel = (id: string) => {
    const exists = settings.enabledVoiceModels.includes(id);
    const next = exists
      ? settings.enabledVoiceModels.filter((x) => x !== id)
      : [...settings.enabledVoiceModels, id];
    if (next.length === 0) return; // keep at least one TTS model enabled
    onUpdate({
      ...settings,
      enabledVoiceModels: next,
      defaultVoiceModel: next.includes(settings.defaultVoiceModel) ? settings.defaultVoiceModel : next[0],
    });
  };

  const handleTestText = async (modelId: string) => {
    setTestingTextId(modelId);
    const res = await testTextModel(modelId);
    setTestingTextId(null);
    setTextTestResult((prev) => ({
      ...prev,
      [modelId]: res.ok
        ? { ok: true, msg: `${res.latencyMs}ms · “${res.sampleText}”` }
        : { ok: false, msg: res.error || 'Failed to test model' },
    }));
  };

  const handleTestVoice = async () => {
    setTestingVoice(true);
    setVoiceTestStatus(null);
    const profile = VOICE_PROFILES.find((v) => v.id === testVoiceName);
    const res = await testVoiceModel({
      modelId: testVoiceModelId,
      voiceName: testVoiceName,
      gender: profile?.gender ?? 'female',
      emotion: testEmotion,
    });
    setTestingVoice(false);
    if (res.ok && res.audioBase64) {
      setVoiceTestStatus({
        ok: true,
        msg: `Synthesized via ${testVoiceModelId} (${testVoiceName}) in ${res.latencyMs}ms · “${res.sampleText}”`,
      });
      await audioPlayer.playWavBase64(res.audioBase64, res.mimeType || 'audio/wav', {
        volume: settings.masterVolume,
        playbackRate: 1,
      });
    } else {
      setVoiceTestStatus({
        ok: false,
        msg: res.error || 'Voice test failed.',
      });
    }
  };

  const textModels = discoveredModels.filter((m) => m.family === 'text');
  const ttsModels = discoveredModels.filter((m) => m.family === 'tts');
  const otherAudioModels = discoveredModels.filter((m) => m.family === 'live' || m.family === 'stt');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4"
    >
      <div className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#d4a359]/35 bg-[#100d0d] shadow-[0_32px_90px_rgba(0,0,0,0.92)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div>
            <h2 className="font-display text-xl font-bold tracking-wide text-[#f4efe6]">
              AI, Voice & Gameplay Settings
            </h2>
            <p className="mt-0.5 text-xs text-[#b8a995]">
              Capability-aware Gemini model discovery, multi-voice pooling, and animation controls
            </p>
          </div>
          <button
            type="button"
            aria-label="Close settings"
            onClick={() => {
              audioPlayer.stop();
              onClose();
            }}
            className="rounded-md p-2 text-[#a39684] hover:bg-white/5 hover:text-[#f4efe6] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="flex items-center gap-1 border-b border-white/10 bg-[#161212] px-6 py-2">
          {[
            { id: 'voices' as SettingsTab, label: 'Gemini Voice Models', icon: AudioLines },
            { id: 'models' as SettingsTab, label: 'AI Text Models', icon: Cpu },
            { id: 'gameplay' as SettingsTab, label: 'Gameplay & Animation', icon: SlidersHorizontal },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#2a1919] text-[#e8b878]'
                    : 'text-[#b5a693] hover:text-[#f4efe6]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}

          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              onClick={runDiscovery}
              disabled={discovering}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#d4a359]/35 px-3 py-1.5 text-xs font-medium text-[#e8b878] hover:bg-[#d4a359]/10 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${discovering ? 'animate-spin' : ''}`} />
              <span>Discover Models</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="parlor-scroll flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Status banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#171313] px-4 py-2.5 text-xs">
            <span className="flex items-center gap-2 text-[#d8cab4]">
              {geminiConfigured ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-400" />
              )}
              <span>{discoveryNote}</span>
            </span>
          </div>

          {tab === 'voices' && (
            <>
              {/* Assignment Mode */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#d4a359]">
                    Voice Model Assignment Mode
                  </label>
                  <div className="mt-2 flex gap-1.5 rounded-lg bg-[#181313] p-1">
                    {(
                      [
                        { id: 'personality', label: 'Personality' },
                        { id: 'automatic', label: 'Automatic' },
                        { id: 'manual', label: 'Manual' },
                      ] as Array<{ id: VoiceAssignmentMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onUpdate({ ...settings, voiceAssignmentMode: m.id })}
                        className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          settings.voiceAssignmentMode === m.id
                            ? 'bg-[#b91c1c] text-white'
                            : 'text-[#b5a693] hover:text-[#f4efe6]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-end gap-4">
                  <label className="flex flex-1 items-center justify-between rounded-lg border border-white/10 bg-[#181313] px-4 py-2.5 text-xs">
                    <span className="font-medium text-[#f4efe6]">Enable AI Voice Synthesis</span>
                    <input
                      type="checkbox"
                      checked={settings.voiceEnabled}
                      onChange={(e) => onUpdate({ ...settings, voiceEnabled: e.target.checked })}
                      className="h-4 w-4 accent-[#dc2626]"
                    />
                  </label>
                  <div className="w-36">
                    <label className="block text-[11px] text-[#b5a693]">
                      Volume ({Math.round(settings.masterVolume * 100)}%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={settings.masterVolume}
                      onChange={(e) => onUpdate({ ...settings, masterVolume: Number(e.target.value) })}
                      className="mt-1 w-full accent-[#d4a359]"
                    />
                  </div>
                </div>
              </div>

              {/* Compatible TTS Models */}
              <div>
                <h3 className="text-sm font-semibold text-[#f4efe6]">
                  Compatible Text-to-Speech Models (Select Multiple)
                </h3>
                <p className="mt-0.5 text-xs text-[#a39684]">
                  Only models supporting WAV TTS synthesis can be assigned to speaking characters.
                </p>
                <div className="mt-3 space-y-2.5">
                  {ttsModels.map((m) => {
                    const enabled = settings.enabledVoiceModels.includes(m.id);
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-wrap items-center justify-between gap-4 rounded-lg border px-4 py-3 ${
                          enabled ? 'border-[#d4a359]/45 bg-[#1d1514]' : 'border-white/10 bg-[#141111]'
                        }`}
                      >
                        <div className="min-w-[220px] flex-1">
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              aria-label={`Enable ${m.displayName}`}
                              checked={enabled}
                              onChange={() => toggleVoiceModel(m.id)}
                              className="h-4 w-4 accent-[#dc2626]"
                            />
                            <span className="text-sm font-semibold text-[#f4efe6]">{m.displayName}</span>
                            <span className="text-[11px] text-[#a39684]">{m.id}</span>
                          </div>
                          <p className="mt-1 pl-6 text-xs text-[#b8a995]">{m.description}</p>
                          <p className="mt-1 pl-6 text-[11px] text-[#d4a359]">
                            Capabilities: TTS · Streaming PCM · Emotional Style
                            {m.capabilities.vocalBursts ? ' · Vocal Bursts (<laugh>, <gasp>)' : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onUpdate({ ...settings, defaultVoiceModel: m.id })}
                          className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                            settings.defaultVoiceModel === m.id
                              ? 'bg-[#d4a359]/20 text-[#e8b878] border border-[#d4a359]/50'
                              : 'border border-white/15 text-[#c2b39f] hover:text-white'
                          }`}
                        >
                          {settings.defaultVoiceModel === m.id ? 'Default TTS' : 'Set Default'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Other Discovered Audio Models (Proper Distinction!) */}
              <div>
                <h3 className="text-sm font-semibold text-[#f4efe6]">
                  Other Audio Models (Non-TTS — Automatically Excluded from TTS Slots)
                </h3>
                <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {otherAudioModels.map((m) => (
                    <div key={m.id} className="rounded-lg border border-white/10 bg-[#141111] px-3.5 py-2.5">
                      <p className="text-xs font-semibold text-[#d8cab4]">{m.displayName}</p>
                      <p className="mt-0.5 text-[10px] text-[#9c8e7c]">{m.id}</p>
                      <p className="mt-1 text-[11px] text-[#b8a995] leading-snug">{m.description}</p>
                      <p className="mt-1 text-[10px] text-[#f87171]">
                        {m.family === 'live' ? 'Live WebSocket Audio only' : 'Speech-to-Text only'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Live Voice Test Studio */}
              <div className="rounded-lg border border-[#d4a359]/30 bg-[#181212] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#e8b878]">
                  <Volume2 className="h-4 w-4" />
                  <span>Voice Test Studio (Egyptian Arabic)</span>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <select
                    aria-label="Test TTS Model"
                    value={testVoiceModelId}
                    onChange={(e) => setTestVoiceModelId(e.target.value)}
                    className="rounded-md border border-white/15 bg-[#0e0b0b] px-3 py-2 text-xs text-[#f4efe6]"
                  >
                    {ttsModels.map((m) => (
                      <option key={m.id} value={m.id}>{m.displayName}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Test Voice Identity"
                    value={testVoiceName}
                    onChange={(e) => setTestVoiceName(e.target.value)}
                    className="rounded-md border border-white/15 bg-[#0e0b0b] px-3 py-2 text-xs text-[#f4efe6]"
                  >
                    {VOICE_PROFILES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.gender}) · {v.energy}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Test Emotion"
                    value={testEmotion}
                    onChange={(e) => setTestEmotion(e.target.value as Emotion)}
                    className="rounded-md border border-white/15 bg-[#0e0b0b] px-3 py-2 text-xs text-[#f4efe6]"
                  >
                    {['suspicious', 'angry', 'laughing', 'sarcastic', 'sad', 'nervous', 'calm', 'surprised', 'confident'].map((em) => (
                      <option key={em} value={em}>{em}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={testingVoice}
                    onClick={handleTestVoice}
                    className="inline-flex items-center justify-center gap-2 rounded-md bg-[#b91c1c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#dc2626] disabled:opacity-50 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>{testingVoice ? 'Synthesizing...' : 'Test Voice'}</span>
                  </button>
                </div>
                {voiceTestStatus && (
                  <p
                    className={`mt-3 text-xs font-arabic ${
                      voiceTestStatus.ok ? 'text-emerald-300' : 'text-red-300'
                    }`}
                  >
                    {voiceTestStatus.msg}
                  </p>
                )}
              </div>
            </>
          )}

          {tab === 'models' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#d4a359]">AI Intelligence Level</label>
                  <select
                    aria-label="AI Intelligence Level"
                    value={settings.intelligenceLevel}
                    onChange={(e) => onUpdate({ ...settings, intelligenceLevel: e.target.value as GameSettings['intelligenceLevel'] })}
                    className="mt-1.5 w-full rounded-md border border-white/15 bg-[#171313] px-3 py-2 text-sm text-[#f4efe6]"
                  >
                    <option value="standard">Standard (Fastest turns)</option>
                    <option value="sharp">Sharp (Balanced deduction)</option>
                    <option value="mastermind">Mastermind (Deeper reasoning)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#d4a359]">Fallback Text Model</label>
                  <select
                    aria-label="Fallback Text Model"
                    value={settings.fallbackTextModel}
                    onChange={(e) => onUpdate({ ...settings, fallbackTextModel: e.target.value })}
                    className="mt-1.5 w-full rounded-md border border-white/15 bg-[#171313] px-3 py-2 text-sm text-[#f4efe6]"
                  >
                    {textModels.map((m) => (
                      <option key={m.id} value={m.id}>{m.displayName}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2.5">
                {textModels.map((m) => {
                  const enabled = settings.enabledTextModels.includes(m.id);
                  const testRes = textTestResult[m.id];
                  return (
                    <div
                      key={m.id}
                      className={`rounded-lg border px-4 py-3 ${
                        enabled ? 'border-[#d4a359]/45 bg-[#1d1514]' : 'border-white/10 bg-[#141111]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            aria-label={`Enable ${m.displayName}`}
                            checked={enabled}
                            onChange={() => toggleTextModel(m.id)}
                            className="h-4 w-4 accent-[#dc2626]"
                          />
                          <div>
                            <p className="text-sm font-semibold text-[#f4efe6]">{m.displayName}</p>
                            <p className="text-xs text-[#a39684]">{m.description}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={testingTextId === m.id}
                          onClick={() => handleTestText(m.id)}
                          className="rounded-md border border-[#d4a359]/40 px-3 py-1.5 text-xs font-medium text-[#e8b878] hover:bg-[#d4a359]/10 cursor-pointer disabled:opacity-50"
                        >
                          {testingTextId === m.id ? 'Testing...' : 'Test Model'}
                        </button>
                      </div>
                      {testRes && (
                        <p className={`mt-2 pl-6 text-xs font-arabic ${testRes.ok ? 'text-emerald-300' : 'text-red-300'}`}>
                          {testRes.msg}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'gameplay' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-3 rounded-lg border border-white/10 bg-[#161212] p-4">
                <h3 className="text-xs font-semibold text-[#d4a359]">Match Rules</h3>
                <label className="flex items-center justify-between text-xs text-[#f4efe6]">
                  <span>Discussion Rounds</span>
                  <select
                    value={settings.discussionRounds}
                    onChange={(e) => onUpdate({ ...settings, discussionRounds: Number(e.target.value) as 1 | 2 })}
                    className="rounded border border-white/15 bg-[#0d0a0a] px-2.5 py-1 text-xs"
                  >
                    <option value={1}>1 Round</option>
                    <option value={2}>2 Rounds</option>
                  </select>
                </label>
                <label className="flex items-center justify-between text-xs text-[#f4efe6]">
                  <span>Game Speed</span>
                  <select
                    value={settings.gameSpeed}
                    onChange={(e) => onUpdate({ ...settings, gameSpeed: Number(e.target.value) as GameSettings['gameSpeed'] })}
                    className="rounded border border-white/15 bg-[#0d0a0a] px-2.5 py-1 text-xs"
                  >
                    <option value={0.75}>0.75x (Relaxed)</option>
                    <option value={1}>1.0x (Normal)</option>
                    <option value={1.25}>1.25x (Brisk)</option>
                    <option value={1.5}>1.5x (Fast)</option>
                    <option value={2}>2.0x (Rapid)</option>
                  </select>
                </label>
                <label className="flex items-center justify-between text-xs text-[#f4efe6]">
                  <span>Tie-Break Rule</span>
                  <select
                    value={settings.tieBreakRule}
                    onChange={(e) => onUpdate({ ...settings, tieBreakRule: e.target.value as GameSettings['tieBreakRule'] })}
                    className="rounded border border-white/15 bg-[#0d0a0a] px-2.5 py-1 text-xs"
                  >
                    <option value="revote">Revote</option>
                    <option value="no_elimination">No Elimination</option>
                  </select>
                </label>
                <label className="flex items-center justify-between text-xs text-[#f4efe6]">
                  <span>Doctor Self-Save Allowed</span>
                  <input
                    type="checkbox"
                    checked={settings.doctorSelfSaveAllowed}
                    onChange={(e) => onUpdate({ ...settings, doctorSelfSaveAllowed: e.target.checked })}
                    className="h-4 w-4 accent-[#dc2626]"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#f4efe6]">
                  <span>Doctor Consecutive Save Same Seat</span>
                  <input
                    type="checkbox"
                    checked={settings.doctorConsecutiveSaveAllowed}
                    onChange={(e) => onUpdate({ ...settings, doctorConsecutiveSaveAllowed: e.target.checked })}
                    className="h-4 w-4 accent-[#dc2626]"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#f4efe6]">
                  <span>Show Killer Private Chat (Spectator)</span>
                  <input
                    type="checkbox"
                    checked={settings.showPrivateKillerChatInSpectator}
                    onChange={(e) => onUpdate({ ...settings, showPrivateKillerChatInSpectator: e.target.checked })}
                    className="h-4 w-4 accent-[#dc2626]"
                  />
                </label>
              </div>

              <div className="space-y-3 rounded-lg border border-white/10 bg-[#161212] p-4">
                <h3 className="text-xs font-semibold text-[#d4a359]">Animation & Camera</h3>
                <label className="flex items-center justify-between text-xs text-[#f4efe6]">
                  <span>Lip Synchronization</span>
                  <input
                    type="checkbox"
                    checked={settings.lipSyncEnabled}
                    onChange={(e) => onUpdate({ ...settings, lipSyncEnabled: e.target.checked })}
                    className="h-4 w-4 accent-[#dc2626]"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#f4efe6]">
                  <span>Listening Reactions</span>
                  <input
                    type="checkbox"
                    checked={settings.listeningReactionsEnabled}
                    onChange={(e) => onUpdate({ ...settings, listeningReactionsEnabled: e.target.checked })}
                    className="h-4 w-4 accent-[#dc2626]"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#f4efe6]">
                  <span>Dynamic Camera Focus</span>
                  <input
                    type="checkbox"
                    checked={settings.cameraMovementEnabled}
                    onChange={(e) => onUpdate({ ...settings, cameraMovementEnabled: e.target.checked })}
                    className="h-4 w-4 accent-[#dc2626]"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#f4efe6]">
                  <span>Ambient Dust & Lighting FX</span>
                  <input
                    type="checkbox"
                    checked={settings.visualEffectsEnabled}
                    onChange={(e) => onUpdate({ ...settings, visualEffectsEnabled: e.target.checked })}
                    className="h-4 w-4 accent-[#dc2626]"
                  />
                </label>
                <div>
                  <div className="flex justify-between text-xs text-[#f4efe6]">
                    <span>Facial Expression Intensity</span>
                    <span className="tabular-nums">{Math.round(settings.expressionIntensity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={1}
                    step={0.05}
                    value={settings.expressionIntensity}
                    onChange={(e) => onUpdate({ ...settings, expressionIntensity: Number(e.target.value) })}
                    className="mt-1 w-full accent-[#d4a359]"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-white/10 bg-[#141010] px-6 py-3.5">
          <button
            type="button"
            onClick={() => {
              audioPlayer.stop();
              onClose();
            }}
            className="rounded-md bg-[#b91c1c] px-6 py-2 text-sm font-semibold text-white hover:bg-[#dc2626] cursor-pointer"
          >
            Save & Close
          </button>
        </div>
      </div>
    </div>
  );
};
