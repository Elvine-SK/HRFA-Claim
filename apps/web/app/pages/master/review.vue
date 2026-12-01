<script setup lang="ts">
// Temporary: one page where HR, FA and the auditor check every master data section and confirm it.
import type { ApiError } from '@elvine-sk/platform-nuxt/utils'
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import type { components } from '~/types/api'

definePageMeta({ title: 'master.review.title' })

type Section = components['schemas']['MasterReviewSection']

const { t } = useI18n()
const { date, dateTime } = useDates()
const notify = useNotify()
const api = useApi()
const client = useQueryClient()
type Overview = { sections: Section[]; general: Section['comments'] }
const overview = useApiItem<Overview>(TRAVEL_MASTER_KEY, '/master-review')
const openGeneral = computed(() => (overview.data.value?.general ?? []).filter((c) => !c.resolved).length)
const open = ref<Record<string, boolean>>({})

// Export of everything collected (data, votes, comments) as one JSON file: administrators only.
const access = useAccess()
const canExport = computed(() => access.canSome('master_review.export'))
const exporting = ref(false)
async function exportJson() {
  exporting.value = true
  try {
    const data = await api<{ exportedAt: string }>('/master-review/export')
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `master-review-${data.exportedAt.slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(link.href)
  } catch (error) {
    notify.error(error)
  } finally {
    exporting.value = false
  }
}

// Names for the codes, so a reviewer reads "P3 · ຫົວໜ້າພະແນກ" instead of "P3".
const localName = useLocalName()
const ranks = useTravelRanks()
const zones = useTravelZones()
const glAccounts = useTravelGlAccounts()
const positions = useTravelPositionRanks()
const rankName = computed(() => new Map((ranks.data.value ?? []).map((r) => [r.code, localName(r)])))
const zoneName = computed(() => new Map((zones.data.value ?? []).map((z) => [z.code, localName(z)])))
const glName = computed(() => new Map((glAccounts.data.value ?? []).map((g) => [`${g.gl}/${g.seq}`, localName(g)])))
const positionName = computed(() => new Map((positions.data.value ?? []).map((p) => [p.postId, p.name])))
const withName = (code: string, name: string | undefined) => (name ? `${code} · ${name}` : code)

// Columns of each section in the order of its own page; `position` and `glName` are added from the lookups.
const ORDER: Record<string, string[]> = {
  rankMap: ['postId', 'position', 'rankCode'],
  zones: ['code', 'nameLo', 'nameEn', 'kind', 'currency'],
  countries: ['iso2', 'nameLo', 'nameEn', 'zoneCode'],
  borderRoutes: ['nameLo', 'nameEn', 'active'],
  rates: ['zoneCode', 'rankCode', 'effectiveFrom', 'daily', 'accommodation', 'personal'],
  flatRates: ['key', 'effectiveFrom', 'amount'],
  advanceBands: ['kind', 'effectiveFrom', 'minCount', 'maxCount', 'amount'],
  glAccounts: ['gl', 'seq', 'nameLo', 'nameEn'],
  postingEntries: ['caseKey', 'zoneKind', 'component', 'side', 'accountKind', 'gl', 'seq', 'glName'],
}
const VIRTUAL = new Set(['position', 'glName'])
// Rows sorted by the leading columns, numbers by value (PostID 2 before 10).
const SORT_BY: Record<string, string[]> = {
  rankMap: ['rankCode', 'postId'],
  zones: ['sortOrder'],
  countries: ['iso2'],
  rates: ['zoneCode', 'rankCode', 'effectiveFrom'],
  flatRates: ['key', 'effectiveFrom'],
  advanceBands: ['kind', 'effectiveFrom', 'minCount'],
  glAccounts: ['gl', 'seq'],
}
const compare = (a: unknown, b: unknown) =>
  String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true })
const rowsOf = (s: Section) => {
  const keys = SORT_BY[s.key]
  if (!keys) return s.rows
  return [...s.rows].sort((a, b) => {
    for (const k of keys) {
      const d = compare(a[k], b[k])
      if (d) return d
    }
    return 0
  })
}

const refresh = () => client.invalidateQueries({ queryKey: [TRAVEL_MASTER_KEY] })
const toggleVote = useMutation<void, ApiError, Section>({
  mutationFn: async (s) => {
    const url = `/master-review/${encodeURIComponent(s.key)}/vote`
    await api(url, s.votedByMe ? { method: 'DELETE' } : { method: 'POST', body: { hash: s.hash } })
  },
  onSuccess: () => refresh(),
  onError: (error) => {
    notify.error(error)
    void refresh()
  },
})

// Column headers and values in the words of the section's own page (keys of `app.*.json`).
const HEADERS: Record<string, string> = {
  postId: 'master.rankMap.postId',
  rankCode: 'master.rankMap.rank',
  iso2: 'master.countries.iso2',
  nameEn: 'master.nameEn',
  nameLo: 'master.nameLo',
  zoneCode: 'master.countries.zone',
  active: 'master.borderRoutes.status',
  daily: 'master.rates.daily',
  accommodation: 'master.rates.accommodation',
  personal: 'master.rates.personal',
  effectiveFrom: 'master.effectiveFrom',
  amount: 'master.amount',
  position: 'master.rankMap.position',
  glName: 'master.postingEntries.glName',
  key: 'master.review.col.item',
  code: 'master.review.col.code',
  currency: 'master.review.col.currency',
  kind: 'master.review.col.kind',
  minCount: 'master.review.col.from',
  maxCount: 'master.review.col.to',
  gl: 'master.glAccounts.gl',
  seq: 'master.glAccounts.seq',
  caseKey: 'master.review.col.case',
  zoneKind: 'master.review.col.zoneKind',
  component: 'master.postingEntries.component',
  side: 'master.postingEntries.side',
  accountKind: 'master.postingEntries.account',
}
// Internal ordering only: nothing for a reviewer to check.
const HIDDEN = new Set(['sortOrder'])
const ZONE_KINDS = new Set(['domestic', 'border', 'overseas'])
const AMOUNTS = new Set(['daily', 'accommodation', 'personal', 'amount'])

const columnsOf = (s: Section) => {
  const order = ORDER[s.key]
  const known = order ? order.filter((c) => VIRTUAL.has(c) || s.columns.includes(c)) : []
  // Any column a later migration adds still shows, after the known ones.
  return [...known, ...s.columns.filter((c) => !HIDDEN.has(c) && !known.includes(c))]
}
const header = (c: string) => (HEADERS[c] ? t(HEADERS[c]) : c)

function cell(c: string, value: unknown, row: Record<string, unknown>): string {
  if (c === 'position') return positionName.value.get(Number(row.postId)) ?? '—'
  if (c === 'glName') return row.gl ? (glName.value.get(`${row.gl}/${row.seq}`) ?? '—') : '—'
  if (c === 'rankCode' && value) return withName(String(value), rankName.value.get(String(value)))
  if (c === 'zoneCode' && value) return withName(String(value), zoneName.value.get(String(value)))
  if (c === 'maxCount' && value === null) return t('master.advanceBands.open')
  if (value === null || value === undefined || value === '') return '—'
  const v = String(value)
  if (c === 'active') return value ? t('master.borderRoutes.active') : t('master.borderRoutes.inactive')
  if (c === 'key') return t(`master.flatRates.keys.${v}`)
  // `kind` of a zone (domestic, border, overseas) or of an advance band (domestic_days, group_size).
  if (c === 'kind') return t(ZONE_KINDS.has(v) ? `master.postingEntries.kind.${v}` : `master.advanceBands.kinds.${v}`)
  if (c === 'caseKey') return t(`master.postingEntries.case.${v}`)
  if (c === 'zoneKind') return t(`master.postingEntries.kind.${v}`)
  if (c === 'component') return t(`master.postingEntries.components.${v}`)
  if (c === 'accountKind') return t(`master.postingEntries.${v}`)
  if (c === 'effectiveFrom') return date(v)
  if (AMOUNTS.has(c)) return formatAmount(v)
  return v
}

// Quick correction: click a row, edit its editable columns in a dialog.
type Row = Section['rows'][number]
// `row` null: the "Add row" form of the section.
const editing = ref<{ section: Section; row: Row | null } | null>(null)
const editOpen = ref(false)
function startEdit(section: Section, row: Row | null) {
  if (row && !section.editable.length) return
  editing.value = { section, row }
  editOpen.value = true
}
const editOptions = computed(() =>
  Object.fromEntries((editing.value?.section.creatable ?? []).map((c) => [c.column, c.options])),
)
// The columns that stay as they are (keys, dates), so the dialog says which row it is.
const editSummary = computed(() => {
  const e = editing.value
  if (!e) return ''
  if (!e.row) return t('master.review.addRowHint')
  const row = e.row
  return columnsOf(e.section)
    .filter((c) => !e.section.editable.includes(c))
    .map((c) => `${header(c)}: ${cell(c, row[c], row)}`)
    .join(' · ')
})

// Filters per section: free text over the shown values, plus one pick per code column.
const PICK_COLUMNS = new Set([
  'zoneCode',
  'rankCode',
  'active',
  'effectiveFrom',
  'key',
  'kind',
  'currency',
  'caseKey',
  'zoneKind',
  'component',
  'side',
  'accountKind',
])
type Filter = { q: string; picks: Record<string, string | undefined> }
const filters = ref<Record<string, Filter>>({})
// Created up front, not during render, so the template only reads them.
watchEffect(() => {
  for (const s of overview.data.value?.sections ?? []) filters.value[s.key] ??= { q: '', picks: {} }
})
const filterOf = (key: string): Filter => filters.value[key] ?? { q: '', picks: {} }
const pickColumnsOf = (s: Section) => columnsOf(s).filter((c) => PICK_COLUMNS.has(c))
const pickItems = (s: Section, c: string) =>
  [...new Set(rowsOf(s).map((row) => cell(c, row[c], row)))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  )
const isFiltered = (key: string) => {
  const f = filters.value[key]
  return !!f && (!!f.q.trim() || Object.values(f.picks).some(Boolean))
}
const clearFilters = (key: string) => (filters.value[key] = { q: '', picks: {} })
function filteredRows(s: Section) {
  const f = filters.value[s.key]
  const rows = rowsOf(s)
  if (!f) return rows
  const q = f.q.trim().toLowerCase()
  const cols = columnsOf(s)
  return rows.filter(
    (row) =>
      Object.entries(f.picks).every(([c, want]) => !want || cell(c, row[c], row) === want) &&
      (!q || cols.some((c) => cell(c, row[c], row).toLowerCase().includes(q))),
  )
}
</script>

<template>
  <div>
    <PlatformPageHeader :title="t('master.review.title')" :subtitle="t('master.review.line')">
      <template v-if="canExport" #actions>
        <UButton
          icon="i-lucide-download"
          variant="outline"
          :label="t('master.review.exportJson')"
          :loading="exporting"
          @click="exportJson"
        />
      </template>
    </PlatformPageHeader>
    <USkeleton v-if="overview.isPending.value" class="h-48" />
    <UAlert v-else-if="overview.error.value" color="error" variant="subtle" :title="overview.error.value.message" />
    <div v-else class="grid gap-4">
      <!-- Notes that belong to no section: missing master data, or anything else for the developers. -->
      <UCard :ui="{ body: 'p-0 sm:p-0' }">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0">
              <p class="flex items-center gap-2 font-medium">
                <UIcon name="i-lucide-messages-square" class="size-4" />{{ t('master.review.general') }}
              </p>
              <p class="text-[13px] text-muted">{{ t('master.review.generalLine') }}</p>
            </div>
            <UBadge v-if="openGeneral" color="warning" variant="subtle">
              {{ t('master.review.openCount', { n: openGeneral }) }}
            </UBadge>
          </div>
        </template>
        <MasterReviewComments
          section="general"
          :comments="overview.data.value?.general ?? []"
          :placeholder="t('master.review.generalPlaceholder')"
          class="max-h-120"
        />
      </UCard>

      <UCard v-for="s in overview.data.value?.sections" :key="s.key" :ui="{ body: 'p-0 sm:p-0' }">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0">
              <p class="font-medium">{{ t(`master.${s.key}.title`) }}</p>
              <p class="text-[13px] text-muted">{{ t('master.review.rowCount', { n: s.rows.length }) }}</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <UButton
                size="sm"
                variant="ghost"
                :icon="open[s.key] ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                :label="open[s.key] ? t('master.review.hide') : t('master.review.show')"
                @click="open[s.key] = !open[s.key]"
              />
              <UButton
                size="sm"
                variant="ghost"
                icon="i-lucide-message-square"
                :label="`${t('master.review.comments')} (${s.comments.filter((x) => !x.resolved).length})`"
                @click="open[s.key] = true"
              />
              <UButton size="sm" variant="outline" icon="i-lucide-plus" :label="t('master.review.addRow')" @click="startEdit(s, null)" />
              <UButton v-if="s.edit" size="sm" variant="outline" icon="i-lucide-pencil" :label="t('master.review.edit')" :to="s.edit" />
              <UButton
                size="sm"
                :variant="s.votedByMe ? 'solid' : 'outline'"
                icon="i-lucide-thumbs-up"
                :label="`${s.votedByMe ? t('master.review.confirmed') : t('master.review.confirm')} (${s.votes.length})`"
                :loading="toggleVote.isPending.value && toggleVote.variables.value?.key === s.key"
                @click="toggleVote.mutate(s)"
              />
            </div>
          </div>
          <UAlert
            v-if="s.changed"
            class="mt-3"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="t('master.review.changed')"
          />
          <p v-if="s.votes.length" class="mt-3 text-[13px]">
            <span class="text-muted">{{ t('master.review.confirmedBy') }}</span>
            <span v-for="(v, i) in s.votes" :key="v.userId">
              {{ i ? ' · ' : ' ' }}<strong>{{ v.name }}</strong> {{ dateTime(v.at) }}
            </span>
          </p>
          <p v-if="s.staleVotes.length" class="mt-1 text-[12px] text-muted line-through">
            {{ t('master.review.before') }}
            <span v-for="(v, i) in s.staleVotes" :key="`${v.userId}-${v.at}`">{{ i ? ' · ' : ' ' }}{{ v.name }} {{ dateTime(v.at) }}</span>
          </p>
        </template>
        <div v-if="open[s.key]" class="grid lg:grid-cols-[minmax(0,1fr)_340px]">
          <div class="min-w-0">
          <!-- Filters: free text over every shown value, and one pick per code column (zone, rank, type…). -->
          <div class="flex flex-wrap items-center gap-2 border-b border-default px-3 py-2">
            <UInput
              v-model="filterOf(s.key).q"
              size="sm"
              icon="i-lucide-search"
              class="w-56"
              :placeholder="t('master.review.search')"
            />
            <USelectMenu
              v-for="c in pickColumnsOf(s)"
              :key="c"
              v-model="filterOf(s.key).picks[c]"
              size="sm"
              class="w-48"
              :items="pickItems(s, c)"
              :placeholder="header(c)"
              clear
            />
            <span class="ms-auto text-[12px] text-muted">
              {{ t('master.review.shown', { n: filteredRows(s).length, total: s.rows.length }) }}
            </span>
            <UButton
              v-if="isFiltered(s.key)"
              size="xs"
              variant="ghost"
              icon="i-lucide-x"
              :label="t('master.review.clearFilters')"
              @click="clearFilters(s.key)"
            />
          </div>
          <div class="max-h-120 overflow-auto">
          <MasterTable :caption="t(`master.${s.key}.title`)">
            <thead>
              <tr>
                <th v-for="c in columnsOf(s)" :key="c" :class="{ 'mt-num': AMOUNTS.has(c) }">{{ header(c) }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="!filteredRows(s).length">
                <td :colspan="columnsOf(s).length" class="text-muted">{{ t('master.review.noMatch') }}</td>
              </tr>
              <tr
                v-for="(row, i) in filteredRows(s)"
                :key="String(row._key ?? i)"
                class="cursor-pointer hover:bg-elevated"
                :title="t('master.review.clickToEdit')"
                @click="startEdit(s, row)"
              >
                <td v-for="c in columnsOf(s)" :key="c" :class="{ 'mt-num': AMOUNTS.has(c) }">
                  <span v-if="c === 'iso2'" class="inline-flex items-center gap-2">
                    <CountryFlag :code="String(row[c])" />{{ cell(c, row[c], row) }}
                  </span>
                  <template v-else>{{ cell(c, row[c], row) }}</template>
                </td>
              </tr>
            </tbody>
          </MasterTable>
          </div>
          </div>
          <!-- Comments for the developers, beside the data. -->
          <aside class="flex max-h-120 flex-col border-t border-default lg:border-t-0 lg:border-l">
            <p class="px-4 pt-3 text-[13px] font-medium">{{ t('master.review.comments') }}</p>
            <MasterReviewComments :section="s.key" :comments="s.comments" class="flex-1" />
          </aside>
        </div>
      </UCard>
    </div>
    <MasterReviewRowEditor
      v-model:open="editOpen"
      :section="editing?.section.key ?? ''"
      :title="editing ? t(`master.${editing.section.key}.title`) : ''"
      :mode="editing?.row ? 'edit' : 'create'"
      :row="editing?.row ?? null"
      :columns="editing ? (editing.row ? editing.section.editable : editing.section.creatable.map((c) => c.column)) : []"
      :options="editOptions"
      :label="header"
      :display="(c: string, v: unknown) => cell(c, v, {})"
      :summary="editSummary"
    />
  </div>
</template>
