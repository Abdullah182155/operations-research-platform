export type ApiMode = 'mock' | 'live';

export interface AppEnv {
  apiMode: ApiMode;
  apiBaseUrl: string;
  enableAiDrafts: boolean;
}

const rawMode = (import.meta.env.VITE_API_MODE ?? 'mock').toString().toLowerCase();

export const APP_ENV: AppEnv = {
  apiMode: rawMode === 'live' ? 'live' : 'mock',
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL ?? '').toString().replace(/\/$/, ''),
  enableAiDrafts: (import.meta.env.VITE_ENABLE_AI_DRAFTS ?? 'false').toString().toLowerCase() === 'true',
};
