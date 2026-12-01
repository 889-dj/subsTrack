import { USE_MOCK_API } from '@/src/lib/devBypass';
import axios from 'axios';
import { getToken } from '@/src/api/tokenStorage';
import { normalizePath, track } from '@/src/lib/telemetry';

const USE_MOCK = USE_MOCK_API;
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? (USE_MOCK ? 'https://mock.substrack.local/v1' : '');

if (!API_URL) {
  throw new Error('Add EXPO_PUBLIC_API_URL (including /v1) when mock API mode is disabled.');
}

type TokenProvider = () => Promise<string | null>;
let tokenProvider: TokenProvider = getToken;

/** Clerk supplies rotating session JWTs; the mock keeps using SecureStore. */
export function setAuthTokenProvider(provider?: TokenProvider): void {
  tokenProvider = provider ?? getToken;
}

export const http = axios.create({
  baseURL: API_URL,
  timeout: 15000,
});

http.interceptors.request.use(async (config) => {
  const token = await tokenProvider();
  if (token) {
    config.headers = config.headers ?? {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Failed calls are the clearest "what isn't working" signal. Only the method,
// the id-stripped path and the status leave the device — never bodies or headers.
http.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error) && !axios.isCancel(error)) {
      track('api_error', {
        method: (error.config?.method ?? 'get').toUpperCase(),
        path: normalizePath(error.config?.url ?? 'unknown'),
        status: error.response?.status ?? (error.code === 'ECONNABORTED' ? 'timeout' : 'network'),
      });
    }
    return Promise.reject(error);
  },
);
