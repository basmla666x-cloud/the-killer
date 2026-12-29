import { DEFAULT_CHARACTER_POOL, DEFAULT_SETTINGS } from './catalog';
import { CharacterTemplate, GameSettings, MatchSummaryRecord } from './types';

const KEYS = {
  settings: 'the_killer_settings_v3',
  characters: 'the_killer_characters_v3',
  history: 'the_killer_history_v1',
};

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(KEYS.settings);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(KEYS.settings, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function loadCharacterPool(): CharacterTemplate[] {
  try {
    const raw = localStorage.getItem(KEYS.characters);
    if (!raw) return DEFAULT_CHARACTER_POOL;
    const parsed = JSON.parse(raw) as CharacterTemplate[];
    return Array.isArray(parsed) && parsed.length >= 8 ? parsed : DEFAULT_CHARACTER_POOL;
  } catch {
    return DEFAULT_CHARACTER_POOL;
  }
}

export function saveCharacterPool(pool: CharacterTemplate[]): void {
  try {
    localStorage.setItem(KEYS.characters, JSON.stringify(pool));
  } catch {
    // ignore
  }
}

export function loadMatchHistory(): MatchSummaryRecord[] {
  try {
    const raw = localStorage.getItem(KEYS.history);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MatchSummaryRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMatchHistory(records: MatchSummaryRecord[]): void {
  try {
    localStorage.setItem(KEYS.history, JSON.stringify(records.slice(0, 30)));
  } catch {
    // ignore
  }
}
