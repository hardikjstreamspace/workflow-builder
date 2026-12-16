export const API_BASE_URL = '/api/v1';

export const APP_CONFIG = {
  name: 'Workflow Builder',
  description: 'Visual automation builder and workflow orchestrator',
  version: '1.0.0',
} as const;

export const ROUTES = {
  HOME: '/',
  LOGIN: '/login',
  REGISTER: '/register',
  WORKFLOWS: '/workflows',
  WORKFLOW_CREATE: '/workflows/new',
  WORKFLOW_EDIT: (id: string) => `/workflows/${id}/edit`,
  SETTINGS: '/settings',
  NOT_FOUND: '/404',
} as const;

export const STORAGE_KEYS = {
  THEME: 'wb_theme',
  ACCESS_TOKEN: 'wb_access_token',
  REFRESH_TOKEN: 'wb_refresh_token',
  USER: 'wb_user',
} as const;
