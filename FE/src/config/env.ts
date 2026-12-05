/// <reference types="vite/client" />
export type DataSourceMode = 'mock' | 'api';

export interface AppEnv {
  dataSource: DataSourceMode;
  apiBaseUrl: string;
  csrfCookieName: string;
  csrfHeaderName: string;
  enableDevTools: boolean;
  isDev: boolean;
}

const rawMode = import.meta.env.VITE_DATA_SOURCE?.trim().toLowerCase();
const dataSource: DataSourceMode = rawMode === 'mock' ? 'mock' : 'api';
const isDev = import.meta.env.DEV;
const rawDevTools = import.meta.env.VITE_ENABLE_DEV_TOOLS;

export const appEnv: AppEnv = {
  dataSource,
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1').replace(/\/+$/, ''),
  csrfCookieName: import.meta.env.VITE_CSRF_COOKIE_NAME ?? 'csrftoken',
  csrfHeaderName: import.meta.env.VITE_CSRF_HEADER_NAME ?? 'X-CSRFToken',
  enableDevTools: dataSource === 'mock' && (rawDevTools === 'true' || (rawDevTools === undefined && isDev)),
  isDev,
};
