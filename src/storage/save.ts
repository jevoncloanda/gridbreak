export interface SaveData { highScore: number; bestWave: number; muted: boolean; shake: boolean }
export const SAVE_KEY = 'gridbreak_save_v1';
const defaults: SaveData = { highScore: 0, bestWave: 0, muted: false, shake: true };
const record = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;

export function loadSave(): SaveData {
  try {
    const value: Partial<SaveData> | null = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
    return {
      highScore: record(value?.highScore), bestWave: record(value?.bestWave),
      muted: value?.muted === true, shake: value?.shake !== false,
    };
  } catch { return { ...defaults }; }
}

export function writeSave(save: SaveData): void {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* Storage may be unavailable. */ }
}
