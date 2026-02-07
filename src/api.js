import axios from 'axios';

const api = axios.create({
  baseURL: 'https://rest.well-good.ru',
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
