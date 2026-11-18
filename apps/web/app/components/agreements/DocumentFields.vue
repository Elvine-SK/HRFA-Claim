<script setup lang="ts">
/** The paper the trip rests on: Doc.no, its date, subject, title and reference. */
const props = defineProps<{
  draft: ReturnType<typeof useAgreementDraft>
  errors: Partial<Record<string, string>>
}>()
const { t } = useI18n()
const form = props.draft.state
// A new Doc.no starts on the user's HRM branch and the document's year.
const me = useApiItem<{ branchCode: string }>('hrm-me', '/hrm/me', { staleTime: 5 * 60_000, retry: false })
const docYear = computed(() => form.docDate?.slice(0, 4) || null)
</script>

<template>
  <div class="grid gap-4 sm:grid-cols-2">
    <UFormField
      name="docNo"
      :label="t('agreements.field.docNo')"
      :error="errors.docNo"
      :hint="t('agreements.form.docNoHint')"
      required
    >
      <AgreementsDocNoInput v-model="form.docNo" :default-branch="me.data.value?.branchCode" :default-year="docYear" />
    </UFormField>
    <UFormField name="docDate" :label="t('agreements.field.docDate')" :error="errors.docDate" required>
      <AppDateInput v-model="form.docDate" />
    </UFormField>
    <UFormField name="subject" :label="t('agreements.field.subject')" :error="errors.subject" required class="sm:col-span-2">
      <UInput v-model="form.subject" class="w-full" maxlength="500" />
    </UFormField>
    <UFormField name="title" :label="t('agreements.field.title')" :error="errors.title" required class="sm:col-span-2">
      <UTextarea v-model="form.title" class="w-full" :rows="2" maxlength="500" />
    </UFormField>
    <UFormField name="reference" :label="t('agreements.field.reference')" :error="errors.reference" class="sm:col-span-2">
      <UInput v-model="form.reference" class="w-full" maxlength="200" />
    </UFormField>
  </div>
</template>
