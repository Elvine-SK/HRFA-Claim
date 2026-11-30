<script setup lang="ts">
// Temporary (master review): quick correction of one row, or a new row, straight from the review table. Skips the
// rules of the `/master` pages on purpose (sets in effect, GL accounts and posting entries are editable here); the
// API audits every save.
import type { ApiError } from '@elvine-sk/platform-nuxt/utils'
import { useMutation, useQueryClient } from '@tanstack/vue-query'

type Row = Record<string, string | number | boolean | null>

const props = defineProps<{
  section: string
  title: string
  /** `edit`: change `row`; `create`: add a new row. */
  mode: 'edit' | 'create'
  row: Row | null
  /** The columns of the form: the editable ones (edit) or the ones a new row needs (create). */
  columns: string[]
  /** Allowed values of the list columns (case, zone type, …), from the API. */
  options: Record<string, string[] | null>
  /** Column label, as the table shows it. */
  label: (column: string) => string
  /** A value as the table shows it (translated). */
  display: (column: string, value: unknown) => string
  /** Read-only summary of the row (edit) or a hint (create). */
  summary: string
}>()
const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const notify = useNotify()
const api = useApi()
const client = useQueryClient()
const localName = useLocalName()
const ranks = useTravelRanks()
const zones = useTravelZones()

const empty = (c: string) => (c === 'active' ? false : c === 'side' ? 'DR' : c === 'seq' ? '' : '')
const form = ref<Row>({})
const error = ref<string | null>(null)
watch(
  () => [open.value, props.row, props.mode] as const,
  ([isOpen, row, mode]) => {
    if (!isOpen) return
    form.value = Object.fromEntries(
      props.columns.map((c) => [c, mode === 'edit' ? (row?.[c] ?? empty(c)) : (props.options[c]?.[0] ?? empty(c))]),
    )
    error.value = null
    newGl.value = null
  },
  { immediate: true },
)

// Posting entries: GL and SEQ must name a GL account that exists, so they are picked together from the GL list;
// a GL typed that is not in the list can be added as a new GL account first.
const glAccounts = useTravelGlAccounts()
const glItems = computed(() =>
  (glAccounts.data.value ?? []).map((g) => ({ label: `${g.gl} / ${g.seq} · ${localName(g)}`, value: `${g.gl}/${g.seq}` })),
)
const pickGl = computed(() => props.section === 'postingEntries')
const isMember = computed(() => (props.mode === 'create' ? form.value.accountKind : props.row?.accountKind) === 'member')
const glKey = computed({
  get: () => (form.value.gl ? `${form.value.gl}/${form.value.seq}` : undefined),
  set: (v: string | undefined) => {
    const [gl, seq] = (v ?? '').split('/')
    form.value.gl = gl || ''
    form.value.seq = seq || ''
  },
})
const newGl = ref<{ gl: string; seq: string; nameLo: string; nameEn: string } | null>(null)
function onCreateGl(text: string) {
  newGl.value = { gl: text.replace(/\D/g, '').slice(0, 10), seq: '0001', nameLo: '', nameEn: '' }
}
const fieldsShown = computed(() => props.columns.filter((c) => !(pickGl.value && (c === 'gl' || c === 'seq'))))

const rankItems = computed(() => (ranks.data.value ?? []).map((r) => ({ label: `${r.code} · ${localName(r)}`, value: r.code })))
const zoneItems = computed(() => (zones.data.value ?? []).map((z) => ({ label: `${z.code} · ${localName(z)}`, value: z.code })))
const optionItems = (c: string) => (props.options[c] ?? []).map((v) => ({ label: props.display(c, v), value: v }))

const trimmed = (v: unknown) => (typeof v === 'string' ? v.trim() : v)
// Edit: only what changed. Create: every column (a member posting entry has no GL account).
const payload = computed<Row>(() => {
  if (props.mode === 'create') {
    return Object.fromEntries(
      props.columns
        .filter((c) => !(pickGl.value && isMember.value && (c === 'gl' || c === 'seq')))
        .map((c) => [c, trimmed(form.value[c]) as Row[string]]),
    )
  }
  return Object.fromEntries(
    props.columns
      .filter((c) => String(form.value[c] ?? '') !== String(props.row?.[c] ?? empty(c)))
      .map((c) => [c, trimmed(form.value[c]) as Row[string]]),
  )
})
const canSave = computed(() => props.mode === 'create' || !!Object.keys(payload.value).length || !!newGl.value)

const save = useMutation<void, ApiError, void>({
  mutationFn: async () => {
    if (newGl.value) {
      const g = newGl.value
      await api('/master-review/gl-accounts', { method: 'POST', body: g })
      form.value.gl = g.gl
      form.value.seq = g.seq
      newGl.value = null
    }
    const section = encodeURIComponent(props.section)
    if (props.mode === 'create') {
      await api(`/master-review/${section}/rows`, { method: 'POST', body: { values: payload.value } })
    } else {
      const key = encodeURIComponent(String(props.row?._key ?? ''))
      await api(`/master-review/${section}/rows/${key}`, { method: 'PATCH', body: { values: payload.value } })
    }
  },
  onSuccess: async () => {
    await client.invalidateQueries({ queryKey: [TRAVEL_MASTER_KEY] })
    notify.success(t('master.saved'))
    open.value = false
  },
  onError: (e) => (error.value = notify.messageOf(e)),
})
</script>

<template>
  <UModal v-model:open="open" :title="title" :description="summary">
    <template #body>
      <form id="review-row-form" class="grid gap-4" novalidate @submit.prevent="save.mutate()">
        <UAlert color="warning" variant="subtle" icon="i-lucide-triangle-alert" :description="t('master.review.quickEditWarning')" />
        <UAlert v-if="error" color="error" variant="subtle" :description="error" />
        <UFormField v-for="c in fieldsShown" :key="c" :label="label(c)">
          <USwitch v-if="c === 'active'" v-model="form[c] as boolean" />
          <USelect v-else-if="c === 'side'" v-model="form[c] as string" :items="['DR', 'CR']" class="w-full" />
          <USelect v-else-if="options[c]" v-model="form[c] as string" :items="optionItems(c)" class="w-full" />
          <USelectMenu
            v-else-if="c === 'rankCode'"
            v-model="form[c] as string"
            :items="rankItems"
            value-key="value"
            class="w-full"
          />
          <USelectMenu
            v-else-if="c === 'zoneCode'"
            v-model="form[c] as string"
            :items="zoneItems"
            value-key="value"
            class="w-full"
          />
          <AppDateInput v-else-if="c === 'effectiveFrom'" v-model="form[c] as string" class="w-full" />
          <UInput
            v-else
            :model-value="form[c] === null ? '' : String(form[c])"
            class="w-full"
            @update:model-value="(v: string | number) => (form[c] = String(v))"
          />
        </UFormField>
        <template v-if="pickGl">
          <UAlert v-if="isMember" color="neutral" variant="subtle" :description="t('master.review.memberNoGl')" />
          <UFormField v-else :label="`${label('gl')} / ${label('seq')}`" :hint="t('master.review.glPickHint')">
            <USelectMenu
              v-model="glKey"
              :items="glItems"
              value-key="value"
              create-item
              class="w-full"
              :disabled="!!newGl"
              @create="onCreateGl"
            >
              <template #create-item-label="{ item }">{{ t('master.review.addGl', { gl: item }) }}</template>
            </USelectMenu>
          </UFormField>
          <!-- A GL that is not in the list: added to the GL accounts first, then used here. -->
          <div v-if="newGl && !isMember" class="grid gap-3 rounded-md border border-default p-3">
            <p class="text-[13px] font-medium">{{ t('master.review.newGl') }}</p>
            <div class="grid grid-cols-[1fr_6rem] gap-3">
              <UFormField :label="label('gl')"><UInput v-model="newGl.gl" class="w-full" maxlength="10" /></UFormField>
              <UFormField :label="label('seq')"><UInput v-model="newGl.seq" class="w-full" maxlength="4" /></UFormField>
            </div>
            <UFormField :label="label('nameLo')"><UInput v-model="newGl.nameLo" class="w-full" /></UFormField>
            <UFormField :label="label('nameEn')"><UInput v-model="newGl.nameEn" class="w-full" /></UFormField>
            <div class="flex justify-end">
              <UButton size="xs" variant="ghost" color="neutral" :label="t('platform.actions.cancel')" @click="newGl = null" />
            </div>
          </div>
        </template>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('platform.actions.cancel')" @click="open = false" />
        <UButton
          type="submit"
          form="review-row-form"
          :label="mode === 'create' ? t('master.review.addRow') : t('platform.actions.save')"
          :loading="save.isPending.value"
          :disabled="!canSave"
        />
      </div>
    </template>
  </UModal>
</template>
