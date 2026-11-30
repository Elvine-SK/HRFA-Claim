<script setup lang="ts">
// TEMPORARY (until the HRM portal sign-in is live): sign-in with the Weblocal user or EID and the HRM password,
// checked by HRM's login API (POST /auth/hrm/password). Remove with the hrm-password-login API module.
definePageMeta({ layout: 'auth', auth: 'guest', title: 'hrmLogin.title' })

const { t } = useI18n()
const route = useRoute()
const api = useApi()
const session = useSession()
const errors = useFormErrors<'userId' | 'password'>()

const userId = ref('')
const password = ref('')
const busy = ref(false)
const redirect = computed(() => safeRedirect(route.query.redirect))

useHead({ title: () => t('hrmLogin.title') })

async function submit() {
  errors.clear()
  if (!userId.value.trim()) errors.fields.userId = t('hrmLogin.userIdRequired')
  if (!password.value) errors.fields.password = t('hrmLogin.passwordRequired')
  if (errors.fields.userId || errors.fields.password) return
  busy.value = true
  try {
    await api('/auth/hrm/password', { method: 'POST', body: { userId: userId.value.trim(), password: password.value } })
    await session.refresh()
    await navigateTo(redirect.value, { replace: true })
  } catch (error) {
    password.value = ''
    // HRM's own message for a wrong password; the API's text for the other refusals.
    if (isApiError(error) && error.status === 429) errors.message.value = t('errors.rate_limited')
    else errors.apply(error, ['userId', 'password'])
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <PlatformAuthPanel :title="t('hrmLogin.title')" :subtitle="t('hrmLogin.subtitle')" :error="errors.message.value">
    <form class="auth-fields" novalidate @submit.prevent="submit">
      <UFormField :label="t('hrmLogin.userId')" :hint="t('hrmLogin.userIdHint')" :error="errors.fields.userId" name="userId">
        <UInput
          v-model="userId"
          name="userId"
          type="text"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          size="lg"
          class="w-full"
          autofocus
        />
      </UFormField>
      <UFormField :label="t('hrmLogin.password')" :error="errors.fields.password" name="password">
        <PlatformAuthPasswordInput id="password" v-model="password" :invalid="!!errors.fields.password" />
      </UFormField>
      <UButton type="submit" size="xl" block :loading="busy">{{ t('hrmLogin.submit') }}</UButton>
    </form>
    <template #alt>
      <NuxtLink to="/auth/sign-in?local=1" class="lbl-link">{{ t('hrmLogin.adminLink') }}</NuxtLink>
    </template>
  </PlatformAuthPanel>
</template>

<style scoped>
.auth-fields {
  display: grid;
  gap: 16px;
}
.lbl-link {
  color: var(--app-accent);
  font-size: 12.5px;
  font-weight: 600;
  text-decoration: none;
}
.lbl-link:hover {
  text-decoration: underline;
}
</style>
