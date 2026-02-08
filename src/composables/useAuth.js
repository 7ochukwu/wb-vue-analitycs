import {ref} from 'vue';
import api from '../api';

export const useAuth = ({onAuthenticated} = {}) => {
  const authChecked = ref(false);
  const isAuthenticated = ref(false);
  const authLoading = ref(false);
  const authError = ref('');

  const checkAuth = async () => {
    authChecked.value = false;
    try {
      await api.get('/api/user');
      isAuthenticated.value = true;
      if (typeof onAuthenticated === 'function') {
        onAuthenticated();
      }
    } catch (error) {
      isAuthenticated.value = false;
    } finally {
      authChecked.value = true;
    }
  };

  const login = async ({email, password} = {}) => {
    authLoading.value = true;
    authError.value = '';
    try {
      await api.get('/sanctum/csrf-cookie');
      await api.post('/login', {
        email,
        password
      });
      await api.get('/api/user');
      isAuthenticated.value = true;
      authChecked.value = true;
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

  const logout = async () => {
    try {
      await api.post('/logout');
    } catch (error) {
      console.warn('Ошибка при выходе:', error);
    }
    isAuthenticated.value = false;
  };

  return {
    authChecked,
    isAuthenticated,
    authLoading,
    authError,
    checkAuth,
    login,
    logout
  };
};
