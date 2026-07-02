import axios from 'axios';

const defaultApiBaseURL = import.meta.env.DEV ? '' : 'https://rest.well-good.ru';
const apiBaseURL = import.meta.env.VITE_API_BASE_URL || defaultApiBaseURL;

const api = axios.create({
  baseURL: apiBaseURL,
  withCredentials: true,
  xsrfCookieName: 'XSRF-TOKEN',
  xsrfHeaderName: 'X-XSRF-TOKEN'
});

api.interceptors.request.use((config) => {
  if (typeof document !== 'undefined') {
    const match = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/);
    if (match) {
      const headers = config.headers ?? {};
      if (!headers['X-XSRF-TOKEN']) {
        headers['X-XSRF-TOKEN'] = decodeURIComponent(match[1]);
      }
      config.headers = headers;
    }
  }
  return config;
});

export default api;
