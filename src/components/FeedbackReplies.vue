<template>
  <div class="feedback-replies">
    <div class="feedback-header">
      <div>
        <h2 class="title-charts-container">Отзывы</h2>
        <p class="feedback-subtitle">
          Актуальные отзывы с текстом без ответа
          <span v-if="totalUnanswered !== null" class="feedback-total">
            Неотвеченных: {{ totalUnanswered }}
          </span>
        </p>
      </div>
      <div class="feedback-actions">
        <button
          class="feedback-btn feedback-btn--primary"
          type="button"
          :disabled="loading || generating"
          @click="generateTen"
        >
          {{ generating ? 'Генерируем…' : 'Генерировать 10 отзывов' }}
        </button>
        <button
          class="feedback-btn feedback-btn--send"
          type="button"
          :disabled="sending || pendingCount === 0"
          @click="sendAll"
        >
          {{ sending ? 'Отправляем…' : `Отправить ответы (${pendingCount})` }}
        </button>
      </div>
    </div>

    <div v-if="error" class="feedback-state feedback-state--error">{{ error }}</div>
    <div v-else-if="notice" class="feedback-state feedback-state--notice">{{ notice }}</div>
    <div v-if="loading" class="feedback-state">Загружаем отзывы…</div>
    <div v-else-if="feedbacks.length === 0" class="feedback-state">Нет актуальных отзывов с текстом</div>

    <div v-else class="feedback-list">
      <article v-for="fb in feedbacks" :key="fb.feedback_id" class="feedback-card">
        <div class="feedback-card-head">
          <div class="feedback-product">
            {{ fb.product_name || 'Без названия' }}
            <span v-if="fb.supplier_article" class="feedback-article">{{ fb.supplier_article }}</span>
          </div>
          <div class="feedback-meta">
            <span class="feedback-stars" :title="`${fb.rating} из 5`">{{ stars(fb.rating) }}</span>
            <span v-if="fb.created_date" class="feedback-date">{{ formatDate(fb.created_date) }}</span>
          </div>
        </div>

        <div v-if="fb.review_text || fb.review_pros || fb.review_cons || fb.review_bables" class="feedback-review">
          <p v-if="fb.review_text" class="feedback-review-text">{{ fb.review_text }}</p>
          <p v-if="fb.review_bables" class="feedback-review-line"><b>Метки:</b> {{ fb.review_bables }}</p>
          <p v-if="fb.review_pros" class="feedback-review-line"><b>Плюсы:</b> {{ fb.review_pros }}</p>
          <p v-if="fb.review_cons" class="feedback-review-line"><b>Минусы:</b> {{ fb.review_cons }}</p>
        </div>

        <div class="feedback-answer">
          <div class="feedback-answer-head">
            <span class="feedback-answer-label">Ответ</span>
            <span class="feedback-status" :class="statusClass(fb)">{{ statusLabel(fb) }}</span>
            <button
              class="feedback-btn feedback-btn--ghost"
              type="button"
              :disabled="regeneratingId === fb.feedback_id"
              @click="regenerate(fb)"
            >
              {{ regeneratingId === fb.feedback_id ? 'Генерируем…' : 'Перегенерировать' }}
            </button>
          </div>
          <textarea
            v-model="fb.draft_answer"
            class="feedback-textarea"
            rows="3"
            :placeholder="fb.draft_answer ? '' : 'Нажмите «Генерировать 10 отзывов» или «Перегенерировать»'"
          ></textarea>
        </div>
      </article>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import api from '../api';

const feedbacks = ref([]);
const loading = ref(false);
const generating = ref(false);
const sending = ref(false);
const regeneratingId = ref('');
const error = ref('');
const notice = ref('');
const totalUnanswered = ref(null);

const pendingCount = computed(() =>
  feedbacks.value.filter(fb => String(fb.draft_answer || '').trim() !== '' && fb.status !== 'sent').length
);

const errorMessage = (err, fallback) =>
  err?.response?.data?.error || err?.response?.data?.message || fallback;

const load = async () => {
  loading.value = true;
  error.value = '';
  try {
    const response = await api.get('/api/feedbacks');
    feedbacks.value = (response?.data?.feedbacks || []).map(item => ({
      ...item,
      draft_answer: item.draft_answer || ''
    }));
    totalUnanswered.value = Number.isFinite(Number(response?.data?.total_unanswered))
      ? Number(response.data.total_unanswered)
      : null;
  } catch (err) {
    error.value = errorMessage(err, 'Не удалось загрузить отзывы');
  } finally {
    loading.value = false;
  }
};

const mergeItems = (items) => {
  const map = new Map(items.map(item => [item.feedback_id, item]));
  feedbacks.value = feedbacks.value.map(fb => {
    const updated = map.get(fb.feedback_id);
    if (!updated) return fb;
    return {
      ...fb,
      ...updated,
      draft_answer: updated.draft_answer ?? fb.draft_answer
    };
  });
};

const generateTen = async () => {
  generating.value = true;
  error.value = '';
  notice.value = '';
  try {
    await api.get('/sanctum/csrf-cookie');
    const response = await api.post('/api/feedbacks/generate', { limit: 10 });
    mergeItems(response?.data?.items || []);
    const generated = response?.data?.generated || 0;
    const failed = response?.data?.failed || 0;
    notice.value = `Сгенерировано: ${generated}${failed ? `, ошибок: ${failed}` : ''}`;
  } catch (err) {
    error.value = errorMessage(err, 'Не удалось сгенерировать ответы');
  } finally {
    generating.value = false;
  }
};

const regenerate = async (feedback) => {
  regeneratingId.value = feedback.feedback_id;
  error.value = '';
  notice.value = '';
  try {
    await api.get('/sanctum/csrf-cookie');
    const response = await api.post(`/api/feedbacks/${encodeURIComponent(feedback.feedback_id)}/regenerate`);
    mergeItems([response?.data?.feedback].filter(Boolean));
  } catch (err) {
    error.value = errorMessage(err, 'Не удалось перегенерировать ответ');
  } finally {
    regeneratingId.value = '';
  }
};

const sendAll = async () => {
  const targets = feedbacks.value.filter(
    fb => String(fb.draft_answer || '').trim() !== '' && fb.status !== 'sent'
  );
  if (targets.length === 0) return;

  sending.value = true;
  error.value = '';
  notice.value = '';
  try {
    await api.get('/sanctum/csrf-cookie');
    const answers = {};
    targets.forEach(fb => {
      answers[fb.feedback_id] = fb.draft_answer;
    });

    const response = await api.post('/api/feedbacks/send', {
      ids: targets.map(fb => fb.feedback_id),
      answers
    });

    const resultItems = response?.data?.items || [];
    const sentIds = new Set(
      resultItems.filter(item => item.status === 'sent').map(item => item.feedback_id)
    );
    feedbacks.value = feedbacks.value.filter(fb => !sentIds.has(fb.feedback_id));

    const sent = response?.data?.sent || 0;
    const failed = response?.data?.failed || 0;
    notice.value = `Отправлено: ${sent}${failed ? `, ошибок: ${failed}` : ''}`;
    if (failed > 0) {
      await load();
    }
  } catch (err) {
    error.value = errorMessage(err, 'Не удалось отправить ответы');
  } finally {
    sending.value = false;
  }
};

const stars = (rating) => {
  const value = Math.max(0, Math.min(5, Number(rating) || 0));
  return '★'.repeat(value) + '☆'.repeat(5 - value);
};

const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const statusLabel = (feedback) => {
  if (feedback.status === 'sent') return 'Отправлен';
  if (String(feedback.draft_answer || '').trim() !== '') return 'Черновик';
  return 'Нет ответа';
};

const statusClass = (feedback) => {
  if (feedback.status === 'sent') return 'feedback-status--sent';
  if (String(feedback.draft_answer || '').trim() !== '') return 'feedback-status--draft';
  return 'feedback-status--empty';
};

onMounted(load);
</script>

<style scoped>
.feedback-replies {
  padding: 16px 20px 40px;
}

.feedback-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}

.feedback-subtitle {
  margin: 4px 0 0;
  font-size: 12px;
  color: #5a5a5a;
}

.feedback-total {
  display: inline-block;
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: 10px;
  background: #eef3fb;
  color: #094684;
  font-size: 11px;
  font-weight: 600;
}

.feedback-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.feedback-btn {
  border-radius: 4px;
  padding: 8px 12px;
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  border: 1px solid transparent;
}

.feedback-btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.feedback-btn--primary {
  background: #0169cc;
  color: #fff;
}

.feedback-btn--send {
  background: #1f8f4e;
  color: #fff;
}

.feedback-btn--ghost {
  background: #f3f8ff;
  border-color: #b8d4f3;
  color: #094684;
  padding: 4px 10px;
  font-size: 12px;
}

.feedback-state {
  background: #fff;
  border: 1px solid #d8d8d8;
  border-radius: 6px;
  padding: 12px 14px;
  font-size: 13px;
  color: #3b3b3b;
  margin-bottom: 12px;
}

.feedback-state--error {
  border-color: #e2a4a4;
  background: #fdecec;
  color: #8a1f1f;
}

.feedback-state--notice {
  border-color: #a9d8b8;
  background: #eefaf2;
  color: #1f6b3d;
}

.feedback-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 600px;
}

.feedback-card {
  background: #fff;
  border: 1px solid #d8d8d8;
  border-radius: 6px;
  padding: 14px 16px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
}

.feedback-card-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}

.feedback-product {
  font-size: 14px;
  font-weight: 600;
  color: #1c1c1c;
}

.feedback-article {
  font-weight: 400;
  font-size: 12px;
  color: #7a7a7a;
  margin-left: 6px;
}

.feedback-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
}

.feedback-stars {
  color: #f2a900;
  letter-spacing: 1px;
}

.feedback-date {
  color: #7a7a7a;
}

.feedback-review {
  margin: 10px 0;
  padding: 10px 12px;
  background: #f7f7f7;
  border-radius: 4px;
  font-size: 13px;
  color: #2f2f2f;
}

.feedback-review-text {
  margin: 0 0 4px;
}

.feedback-review-line {
  margin: 2px 0;
  font-size: 12px;
  color: #4a4a4a;
}

.feedback-answer-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 6px;
}

.feedback-answer-label {
  font-size: 12px;
  font-weight: 600;
  color: #3b3b3b;
}

.feedback-status {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 10px;
}

.feedback-status--sent {
  background: #e6f6ec;
  color: #1f6b3d;
}

.feedback-status--draft {
  background: #eef3fb;
  color: #094684;
}

.feedback-status--empty {
  background: #f0f0f0;
  color: #6a6a6a;
}

.feedback-answer-head .feedback-btn--ghost {
  margin-left: auto;
}

.feedback-textarea {
  width: 100%;
  resize: vertical;
  border: 1px solid #d2d2d2;
  border-radius: 4px;
  padding: 8px 10px;
  font-size: 13px;
  font-family: inherit;
  line-height: 1.5;
  color: #1c1c1c;
}

.feedback-textarea:focus {
  outline: none;
  border-color: #0169cc;
}
</style>
