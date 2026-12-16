import { create } from 'zustand';
import type { AuthTokens, User } from '@workflow-builder/shared';
import { STORAGE_KEYS } from '@/lib/constants';

interface AuthState {
  user: User | null;
  tokens: AuthTokens | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  setAuth: (user: User, tokens: AuthTokens) => void;
  clearAuth: () => void;
  updateUser: (user: Partial<User>) => void;
  initAuth: () => void;
}

const getStoredUser = (): User | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.USER);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
};

const getStoredTokens = (): AuthTokens | null => {
  const accessToken = localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN);
  const refreshToken = localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN);
  if (accessToken && refreshToken) {
    return { accessToken, refreshToken };
  }
  return null;
};

export const useAuth = create<AuthState>((set, get) => ({
  user: getStoredUser(),
  tokens: getStoredTokens(),
  isAuthenticated: !!localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN),
  isLoading: false,

  setAuth: (user: User, tokens: AuthTokens) => {
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, tokens.accessToken);
    localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, tokens.refreshToken);
    set({
      user,
      tokens,
      isAuthenticated: true,
      isLoading: false,
    });
  },

  clearAuth: () => {
    localStorage.removeItem(STORAGE_KEYS.USER);
    localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
    set({
      user: null,
      tokens: null,
      isAuthenticated: false,
      isLoading: false,
    });
  },

  updateUser: (partialUser: Partial<User>) => {
    const current = get().user;
    if (!current) return;
    const updated = { ...current, ...partialUser };
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(updated));
    set({ user: updated });
  },

  initAuth: () => {
    const user = getStoredUser();
    const tokens = getStoredTokens();
    set({
      user,
      tokens,
      isAuthenticated: !!tokens?.accessToken,
      isLoading: false,
    });
  },
}));
