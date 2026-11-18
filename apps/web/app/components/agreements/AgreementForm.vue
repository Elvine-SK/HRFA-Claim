<script setup lang="ts">
/** Forms 1–4 (spec §8) on one page, used to edit a draft; a new agreement is made with AgreementWizard. */
const props = defineProps<{ agreement?: Agreement; formType?: FormType }>()
const emit = defineEmits<{ saved: [agreement: Agreement] }>()

const { t } = useI18n()
const notify = useNotify()
const { create, update } = useAgreementMutations()
const draft = useAgreementDraft(props.agreement, props.formType)
const form = draft.state

const errors = useFormErrors<string>()
const saving = computed(() => create.isPending.value || update.isPending.value)

async function save() {
  errors.clear()
  const a = props.agreement
  try {
    const saved = a
      ? await update.mutateAsync({ id: a.id, version: a.version, body: draft.body() })
      : await create.mutateAsync(draft.body())
    notify.success(t('agreements.form.saved', { ref: saved.ref }))
    emit('saved', saved)
  } catch (error) {
    errors.apply(error, draft.knownFields())
  }
}
</script>

<template>
  <form class="grid gap-4" novalidate @submit.prevent="save">
    <UAlert v-if="errors.message.value" color="error" variant="subtle" :description="errors.message.value" />

    <UCard>
      <template #header>
        <h2 class="font-medium">{{ t(`agreements.formType.${form.formType}`) }}</h2>
      </template>
      <div class="grid gap-4">
        <AgreementsDocumentFields :draft="draft" :errors="errors.fields" />
        <AgreementsTripFields :draft="draft" :errors="errors.fields" />
      </div>
    </UCard>

    <UCard>
      <template #header>
        <h2 class="font-medium">{{ t('agreements.members.title') }}</h2>
      </template>
      <AgreementsMemberList :draft="draft" :errors="errors.fields" />
    </UCard>

    <div class="flex justify-end gap-2">
      <slot name="actions" />
      <UButton type="submit" :loading="saving" icon="i-lucide-save">{{ t('agreements.form.saveDraft') }}</UButton>
    </div>
  </form>
</template>
