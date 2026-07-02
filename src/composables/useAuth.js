import {ref} from 'vue';
import api from '../api';
import Webpass from '@laragear/webpass';

const getWebpassBaseURL = () => {
  if (api.defaults.baseURL) {
    return api.defaults.baseURL;
  }
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return undefined;
};

const webpass = Webpass.create({
  baseURL: getWebpassBaseURL(),
  credentials: 'include',
  findXsrfToken: true,
  routes: {
    attestOptions: '/webauthn/register/options',
    attest: '/webauthn/register',
    assertOptions: '/webauthn/login/options',
    assert: '/webauthn/login',
  },
});

const isPasskeyCancelledError = (error) => {
  const name = error?.name;
  return name === 'AssertionCancelled' || name === 'AttestationCancelled' || name === 'NotAllowedError' || name === 'AbortError';
};

const getPasskeyErrorMessage = (error, defaultMessage) => {
  const status = error?.statusCode ?? error?.response?.status;
  if (isPasskeyCancelledError(error)) {
    return 'Операция отменена';
  }
  if (status === 422) {
    return 'Passkey не найден или не подходит для этого аккаунта';
  }
  if (status === 403) {
    return 'Сначала войдите по email и паролю, чтобы подключить Touch ID';
  }
  return defaultMessage;
};

export const useAuth = ({onAuthenticated} = {}) => {
  const authChecked = ref(false);
  const isAuthenticated = ref(false);
  const authLoading = ref(false);
  const authError = ref('');
  const hasPasskey = ref(false);
  const showPasskeySetupCta = ref(false);
  const passkeySupported = ref(false);
  const passkeyLoading = ref(false);
  const passkeyMessage = ref('');
  const passkeyError = ref('');

  const detectPasskeySupport = () => {
    try {
      passkeySupported.value = Webpass.isSupported();
    } catch (error) {
      passkeySupported.value = false;
    }
  };

  const ensureCsrfCookie = async () => {
    await api.get('/sanctum/csrf-cookie');
  };

  const syncCurrentUser = async () => {
    const response = await api.get('/api/user');
    hasPasskey.value = Boolean(response?.data?.has_passkey);
    return response.data;
  };

  const checkAuth = async () => {
    authChecked.value = false;
    detectPasskeySupport();
    try {
      await syncCurrentUser();
      isAuthenticated.value = true;
      showPasskeySetupCta.value = false;
      if (typeof onAuthenticated === 'function') {
        onAuthenticated();
      }
    } catch (error) {
      isAuthenticated.value = false;
      hasPasskey.value = false;
      showPasskeySetupCta.value = false;
    } finally {
      authChecked.value = true;
    }
  };

  const login = async ({email, password} = {}) => {
    authLoading.value = true;
    authError.value = '';
    try {
      await ensureCsrfCookie();
      await api.post('/login', {
        email,
        password
      });
      await syncCurrentUser();
      isAuthenticated.value = true;
      authChecked.value = true;
      showPasskeySetupCta.value = passkeySupported.value && !hasPasskey.value;
      if (typeof onAuthenticated === 'function') {
        onAuthenticated();
      }
    } catch (error) {
      const status = error.response?.status;
      authError.value = status === 422 ? 'Неверный email или пароль' : 'Не удалось войти';
      isAuthenticated.value = false;
    } finally {
      authLoading.value = false;
    }
  };

  const loginWithPasskey = async ({email} = {}) => {
    authLoading.value = true;
    authError.value = '';
    try {
      await ensureCsrfCookie();

      const trimmedEmail = typeof email === 'string' ? email.trim() : '';
      const options = trimmedEmail ? {body: {email: trimmedEmail}} : undefined;
      const result = await webpass.assert(options);

      if (!result.success) {
        throw result.error ?? new Error('Passkey login failed');
      }

      await syncCurrentUser();
      isAuthenticated.value = true;
      authChecked.value = true;
      showPasskeySetupCta.value = false;
      if (typeof onAuthenticated === 'function') {
        onAuthenticated();
      }
    } catch (error) {
      authError.value = getPasskeyErrorMessage(error, 'Не удалось войти через Touch ID / Passkey');
      isAuthenticated.value = false;
    } finally {
      authLoading.value = false;
    }
  };

  const registerPasskey = async () => {
    passkeyLoading.value = true;
    passkeyMessage.value = '';
    passkeyError.value = '';
    try {
      await ensureCsrfCookie();
      const result = await webpass.attest();

      if (!result.success) {
        throw result.error ?? new Error('Passkey registration failed');
      }

      passkeyMessage.value = 'Touch ID успешно подключен';
      hasPasskey.value = true;
      showPasskeySetupCta.value = false;
    } catch (error) {
      passkeyError.value = getPasskeyErrorMessage(error, 'Не удалось подключить Touch ID / Passkey');
    } finally {
      passkeyLoading.value = false;
    }
  };

  const logout = async () => {
    try {
      await api.post('/logout');
    } catch (error) {
      console.warn('Ошибка при выходе:', error);
    }
    isAuthenticated.value = false;
    hasPasskey.value = false;
    showPasskeySetupCta.value = false;
    passkeyMessage.value = '';
    passkeyError.value = '';
  };

  return {
    authChecked,
    isAuthenticated,
    authLoading,
    authError,
    hasPasskey,
    showPasskeySetupCta,
    passkeySupported,
    passkeyLoading,
    passkeyMessage,
    passkeyError,
    checkAuth,
    login,
    loginWithPasskey,
    registerPasskey,
    logout
  };
};
