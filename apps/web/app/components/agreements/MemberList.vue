<script setup lang="ts">
/** The members of the trip: one row each, add and remove. */
const props = defineProps<{
  draft: ReturnType<typeof useAgreementDraft>
  errors: Partial<Record<string, string>>
}>()
const { t } = useI18n()
const d = props.draft
const form = d.state
</script>

<template>
  <UFormField name="members" :error="errors.members">
    <div class="grid gap-3">
      <AgreementsMemberRow
        v-for="(m, n) in form.members"
        :key="n"
        v-model="form.members[n]!"
        :index="n"
        :has-advance="form.hasAdvance"
        :errors="errors"
        @remove="form.members.splice(n, 1)"
      />
      <div>
        <UButton size="sm" icon="i-lucide-user-plus" variant="soft" @click="form.members.push(d.blank())">
          {{ t('agreements.members.add') }}
        </UButton>
      </div>
    </div>
  </UFormField>
</template>
