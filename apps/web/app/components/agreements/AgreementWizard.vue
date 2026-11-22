<script setup lang="ts">
import type { WizardStep } from '@elvine-sk/platform-nuxt/utils'
import { z } from 'zod'

/**
 * A new agreement (forms 1–4) in steps: document, trip, members, review. Saving creates the draft; the signed copy
 * and the submission follow on the agreement's page. The checks here only guide: the API decides.
 */
const props = defineProps<{ formType: FormType }>()
const emit = defineEmits<{ saved: [agreement: Agreement]; cancel: [] }>()

const { t } = useI18n()
const notify = useNotify()
const { create } = useAgreementMutations()
const draft = useAgreementDraft(undefined, props.formType)
const form = draft.state
const errors = useFormErrors<string>()
const wizard = useTemplateRef('wizard')
const root = useTemplateRef('root')

// Landing on a step puts the cursor in its first field (the review step has none). When the step opens on an
// error, the wizard focuses the invalid field afterwards and wins.
const route = useRoute()
function focusFirstField() {
  const body = root.value?.querySelector('form')
  const first = body?.querySelector<HTMLElement>(
    'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), button[role="combobox"]:not([disabled])',
  )
  first?.focus()
}
watch(
  () => route.query.step,
  () => nextTick(focusFirstField),
  { flush: 'post' },
)
onMounted(() => nextTick(focusFirstField))

const required = () => z.string().trim().min(1, t('agreements.wizard.required'))
const PLACES: Record<FormType, string[]> = {
  domestic: ['fromProvinceCode', 'toProvinceCode'],
  district: ['provinceCode', 'fromDistrictCode', 'toDistrictCode'],
  overseas: ['countryIso2'],
  border: ['fromProvinceCode'],
}
const schema = computed(() =>
  z.object({
    // DocNoInput gives `NNNN.BCEL.BBBBBB.YYYY`; the message names the part that is wrong.
    docNo: required().superRefine((value, ctx) => {
      const [seq = '', , branch = '', year = ''] = value.split('.')
      const bad = [
        !/^\d{4}$/.test(seq) || seq === '0000' ? t('agreements.wizard.docNoSeq') : null,
        !/^\d{6}$/.test(branch) ? t('agreements.wizard.docNoBranch') : null,
        !/^\d{4}$/.test(year) ? t('agreements.wizard.docNoYear') : null,
      ].filter((m) => m !== null)
      if (bad.length) ctx.addIssue({ code: 'custom', message: bad.join(' · ') })
    }),
    docDate: required(),
    subject: required().max(500),
    title: required().max(500),
    reference: z.string().max(200),
    travelFrom: required(),
    travelTo: required(),
    policyOption: required(),
    ...Object.fromEntries(PLACES[form.formType].map((f) => [f, required()])),
    members: z
      .array(z.looseObject({ eid: z.string().trim().regex(/^\d{5}$/, t('agreements.wizard.eid')), isLeader: z.boolean() }))
      .min(1, t('agreements.wizard.oneLeader'))
      .refine((ms) => ms.filter((m) => m.isLeader).length === 1, t('agreements.wizard.oneLeader')),
  }),
)

const steps = computed<WizardStep[]>(() => [
  {
    key: 'document',
    label: t('agreements.wizard.document.label'),
    caption: t('agreements.wizard.document.caption'),
    help: t('agreements.wizard.document.help'),
    fields: ['docNo', 'docDate', 'subject', 'title', 'reference'],
  },
  {
    key: 'trip',
    label: t('agreements.wizard.trip.label'),
    caption: t('agreements.wizard.trip.caption'),
    help: t('agreements.wizard.trip.help'),
    // Every place field, whatever the form type: the API may name any of them in an error.
    fields: [
      'travelFrom',
      'travelTo',
      'fromProvinceCode',
      'toProvinceCode',
      'provinceCode',
      'fromDistrictCode',
      'toDistrictCode',
      'overnight',
      'sameDayOver50km',
      'countryIso2',
      'borderRouteId',
      'borderRouteOther',
      'policyOption',
      'hasAdvance',
    ],
  },
  {
    key: 'members',
    label: t('agreements.wizard.members.label'),
    caption: t('agreements.wizard.members.caption'),
    help: t('agreements.wizard.members.help'),
    fields: ['members'],
  },
  {
    key: 'files',
    label: t('agreements.wizard.files.label'),
    caption: t('agreements.wizard.files.caption'),
    help: t('agreements.wizard.files.help'),
    fields: ['fileIds'],
  },
  { key: 'review', label: t('agreements.wizard.review.label'), caption: t('agreements.wizard.review.caption'), fields: [] },
])

const yesNo = (v: boolean) => t(v ? 'agreements.form.yes' : 'agreements.form.no')
const dates = (from: string, to: string) => (from || to ? `${formatDayFirst(from)} – ${formatDayFirst(to)}` : '')
const roles = (m: (typeof form.members)[number]) =>
  [
    m.isLeader && t('agreements.member.leader'),
    m.isDeputy && t('agreements.member.deputy'),
    form.hasAdvance && m.isAdvanceHolder && t('agreements.member.holder'),
  ]
    .filter(Boolean)
    .join(', ')

// Signed copies (optional): each file goes up as a draft as soon as it is picked, and the create claims them in
// its transaction. The field stays mounted for the whole wizard (the wizard shows one step at a time) and is
// moved into the files step while that step is on screen, so picked files survive Back and Continue.
const fileIds = ref<string[]>([])
const uploading = ref(false)
const filesTarget = ref<HTMLElement | null>(null)

const review = computed(() => ({
  document: [
    { label: t('agreements.field.docNo'), value: form.docNo },
    { label: t('agreements.field.docDate'), value: formatDayFirst(form.docDate) },
    { label: t('agreements.field.subject'), value: form.subject },
    { label: t('agreements.field.title'), value: form.title },
    { label: t('agreements.field.reference'), value: form.reference },
  ],
  trip: [
    { label: t('agreements.field.travel'), value: dates(form.travelFrom, form.travelTo) },
    { label: t('agreements.field.where'), value: draft.placeText.value },
    ...(form.formType === 'district'
      ? [
          { label: t('agreements.field.overnight'), value: yesNo(form.overnight) },
          ...(form.overnight || form.sameDayOver50km === null
            ? []
            : [{ label: t('agreements.field.sameDayOver50km'), value: yesNo(form.sameDayOver50km) }]),
        ]
      : []),
    { label: t('agreements.field.policy'), value: t(`agreements.policy.${form.policyOption}`) },
    { label: t('agreements.field.hasAdvance'), value: yesNo(form.hasAdvance) },
  ],
  members: form.members.map((m) => ({
    label: m.name ? `${m.eid} · ${m.name}` : m.eid,
    value: [roles(m), dates(m.departureDate, m.returnDate)].filter(Boolean).join(' · '),
  })),
  files: [
    {
      label: t('agreements.wizard.files.label'),
      value: fileIds.value.length ? t('agreements.wizard.files.count', { n: fileIds.value.length }, fileIds.value.length) : t('agreements.wizard.files.none'),
    },
  ],
}))

async function save(validateAll: () => Promise<boolean>) {
  errors.clear()
  if (!(await validateAll())) return
  try {
    const saved = await create.mutateAsync({ ...draft.body(), fileIds: fileIds.value })
    wizard.value?.markSaved()
    notify.success(t('agreements.form.saved', { ref: saved.ref }))
    emit('saved', saved)
  } catch (error) {
    errors.apply(error, draft.knownFields())
    if (!isApiError(error)) return
    const fieldErrors = fieldErrorsOf(error).map((f) => ({ path: f.path, message: errors.translate(f.code, f.message) }))
    // A Doc.no in use is a conflict without a field: put it on the Doc.no field of the first step.
    if (error.code === 'agreements.doc_no_taken') {
      fieldErrors.push({ path: 'docNo', message: errors.message.value ?? error.message })
      errors.fields.docNo = errors.message.value ?? error.message
      errors.message.value = null
    }
    wizard.value?.setServerErrors(fieldErrors)
  }
}
</script>

<template>
  <div ref="root" class="grid gap-4">
    <UAlert v-if="errors.message.value" color="error" variant="subtle" :description="errors.message.value" />
    <PlatformFormWizard
      ref="wizard"
      :steps="steps"
      :state="form"
      :schema="schema"
      :review="review"
      :busy="create.isPending.value"
      @cancel="emit('cancel')"
    >
      <template #step-document>
        <AgreementsDocumentFields :draft="draft" :errors="errors.fields" />
      </template>
      <template #step-trip>
        <AgreementsTripFields :draft="draft" :errors="errors.fields" />
      </template>
      <template #step-members>
        <AgreementsMemberList :draft="draft" :errors="errors.fields" />
      </template>
      <template #step-files>
        <div :ref="(el) => (filesTarget = el as HTMLElement | null)" />
        <p v-if="errors.fields['fileIds.0']" class="text-sm text-error">{{ errors.fields['fileIds.0'] }}</p>
      </template>

      <template #summary>
        <dl class="agw-summary">
          <dt>{{ t('agreements.field.formType') }}</dt>
          <dd>{{ t(`agreements.formType.${form.formType}`) }}</dd>
          <dt>{{ t('agreements.field.docNo') }}</dt>
          <dd class="mono">{{ form.docNo || '—' }}</dd>
          <dt>{{ t('agreements.field.travel') }}</dt>
          <dd class="mono">{{ dates(form.travelFrom, form.travelTo) || '—' }}</dd>
          <dt>{{ t('agreements.field.where') }}</dt>
          <dd>{{ draft.placeText.value || '—' }}</dd>
          <dt>{{ t('agreements.field.members') }}</dt>
          <dd>{{ form.members.filter((m) => m.eid.trim()).length }}</dd>
        </dl>
      </template>
      <template #next>
        <p class="text-[13px]">{{ t('agreements.wizard.next') }}</p>
      </template>
      <template #actions="{ validateAll }">
        <UButton icon="i-lucide-save" :loading="create.isPending.value" :disabled="uploading" @click="save(validateAll)">
          {{ t('agreements.form.saveDraft') }}
        </UButton>
      </template>
    </PlatformFormWizard>
    <div hidden>
      <Teleport :to="filesTarget ?? 'body'" :disabled="!filesTarget">
        <PlatformFilesDraftAttachments
          v-model="fileIds"
          entity-type="agreement"
          upload="auto"
          :disabled="create.isPending.value"
          @uploading="(busy: boolean) => (uploading = busy)"
        />
      </Teleport>
    </div>
  </div>
</template>

<style scoped>
.agw-summary {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 6px 12px;
  font-size: 13px;
}
.agw-summary dt {
  color: var(--ui-text-muted);
}
.agw-summary dd {
  overflow-wrap: anywhere;
}
</style>
