<template>
  <div class="auth-screen">
    <div v-if="!authChecked" class="auth-card">Проверяем авторизацию...</div>
    <form v-else ref="loginForm" class="auth-card" @submit.prevent="emitLogin" @keydown.enter.prevent="submitLoginForm">
      <h2>Вход</h2>
      <label class="auth-field">
        <span>Email</span>
        <input v-model.trim="email" type="email" autocomplete="username" required />
      </label>
      <label class="auth-field">
        <span>Пароль</span>
        <input v-model="password" type="password" autocomplete="current-password" required />
      </label>
      <button class="auth-button" type="submit" :disabled="authLoading">
        {{ authLoading ? 'Вход...' : 'Войти' }}
      </button>
      <p v-if="authError" class="auth-error">{{ authError }}</p>
    </form>
  </div>
</template>

<script setup>
import {ref} from 'vue';

const props = defineProps({
  authChecked: {type: Boolean, default: false},
  authLoading: {type: Boolean, default: false},
  authError: {type: String, default: ''}
});

const emit = defineEmits(['login']);

const email = ref('');
const password = ref('');
const loginForm = ref(null);

const emitLogin = () => {
  if (props.authLoading) return;
  emit('login', {email: email.value, password: password.value});
};

const submitLoginForm = () => {
  if (props.authLoading) return;
  const form = loginForm.value;
  if (form && typeof form.requestSubmit === 'function') {
    form.requestSubmit();
  } else {
    emitLogin();
  }
};
</script>
