<script setup lang="ts">
/**
 * Doc.no typed in its parts: number, the fixed BCEL (ທຄຕລ), the six-digit HRM branch and the year. The model is
 * the whole `NNNN.BCEL.BBBBBB.YYYY` (number padded to four digits), or '' while the number is empty. Pasting a whole
 * Doc.no in any part (`.` or `/`, BCEL or ທຄຕລ, three- or six-digit branch) fills all of them.
 */
const props = defineProps<{ defaultBranch?: string | null; defaultYear?: string | null }>()
const model = defineModel<string>({ required: true })
const { t, locale } = useI18n()

const DOC_NO = /^(\d{1,4})([./])(BCEL|ທຄຕລ)\2(\d{6}|\d{3})\2(\d{4})$/iu
function split(value: string) {
  const m = DOC_NO.exec(value.trim())
  if (!m) return null
  return { seq: m[1]!, branch: m[4]!.length === 3 ? `888${m[4]}` : m[4]!, year: m[5]! }
}

const initial = split(model.value)
const seq = ref(initial?.seq ?? '')
const branch = ref(initial?.branch ?? props.defaultBranch ?? '')
const year = ref(initial?.year ?? props.defaultYear ?? '')
const yearTouched = ref(!!initial)

// A new Doc.no follows the user's branch and the document's year until the user types those parts.
watch(
  () => props.defaultBranch,
  (b) => {
    if (!branch.value && b) branch.value = b
  },
)
watch(
  () => props.defaultYear,
  (y) => {
    if (!yearTouched.value && y) year.value = y
  },
)

const valid = {
  seq: (v: string) => /^\d{1,4}$/.test(v) && Number(v) > 0,
  branch: (v: string) => /^\d{6}$/.test(v),
  year: (v: string) => /^\d{4}$/.test(v),
}
const touched = reactive({ seq: false, branch: false, year: false })
const bad = (part: 'seq' | 'branch' | 'year', v: string) => touched[part] && !valid[part](v)

watch(
  [seq, branch, year],
  ([s, b, y]) => {
    // Empty until a number is typed: the pre-filled branch and year alone are not a Doc.no (nor a change).
    model.value = !s ? '' : `${valid.seq(s) ? s.padStart(4, '0') : s}.BCEL.${b}.${y}`
  },
)

function onPaste(event: ClipboardEvent) {
  const parts = split(event.clipboardData?.getData('text') ?? '')
  if (!parts) return
  event.preventDefault()
  seq.value = parts.seq
  branch.value = parts.branch
  year.value = parts.year
  yearTouched.value = true
}
const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const label = computed(() => (locale.value === 'lo' ? 'ທຄຕລ' : 'BCEL'))
</script>

<template>
  <div class="grid gap-1.5">
  <div class="docno flex flex-wrap items-stretch gap-1.5">
    <UInput
      :model-value="seq"
      class="w-20"
      inputmode="numeric"
      maxlength="4"
      placeholder="0001"
      :color="bad('seq', seq) ? 'error' : undefined"
      :highlight="bad('seq', seq)"
      :aria-label="t('agreements.docNo.seq')"
      @update:model-value="(v) => (seq = digits(v))"
      @blur="
        () => {
          touched.seq = true
          if (valid.seq(seq)) seq = seq.padStart(4, '0')
        }
      "
      @paste="onPaste"
    />
    <span class="self-center text-muted">.</span>
    <span class="docno-label">{{ label }}</span>
    <span class="self-center text-muted">.</span>
    <UInput
      :model-value="branch"
      class="w-24"
      inputmode="numeric"
      maxlength="6"
      placeholder="888010"
      :color="bad('branch', branch) ? 'error' : undefined"
      :highlight="bad('branch', branch)"
      :aria-label="t('agreements.docNo.branch')"
      @update:model-value="(v) => (branch = digits(v))"
      @blur="touched.branch = true"
      @paste="onPaste"
    />
    <span class="self-center text-muted">.</span>
    <UInput
      :model-value="year"
      class="w-20"
      inputmode="numeric"
      maxlength="4"
      placeholder="2026"
      :color="bad('year', year) ? 'error' : undefined"
      :highlight="bad('year', year)"
      :aria-label="t('agreements.docNo.year')"
      @update:model-value="
        (v) => {
          year = digits(v)
          yearTouched = true
        }
      "
      @blur="touched.year = true"
      @paste="onPaste"
    />
  </div>
  <p class="docno-preview">
    <span class="text-muted">{{ t('agreements.docNo.preview') }}:</span>
    <span class="mono">
      <span :class="{ 'text-dimmed': !seq }">{{ seq ? (valid.seq(seq) ? seq.padStart(4, '0') : seq) : 'NNNN' }}</span>.{{ label }}.<span
        :class="{ 'text-dimmed': !branch }"
        >{{ branch || 'BBBBBB' }}</span
      >.<span :class="{ 'text-dimmed': !year }">{{ year || 'YYYY' }}</span>
    </span>
  </p>
  </div>
</template>

<style scoped>
.docno-label {
  display: inline-flex;
  align-items: center;
  padding: 0 10px;
  border: 1px solid var(--ui-border);
  border-radius: var(--ui-radius);
  background: var(--ui-bg-elevated);
  font-size: 13px;
}
.docno-preview {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12.5px;
}
</style>
