<script setup lang="ts">
definePageMeta({ title: 'master.rankMap.title' })

const { t } = useI18n()
const access = useAccess()
const notify = useNotify()
const canManage = computed(() => access.canSome('travel_master.manage'))

const positions = useTravelPositionRanks()
const ranks = useTravelRanks()
const { mapRank, unmapRank } = useTravelMasterMutations()
const localName = useLocalName()

const search = ref('')
// The two switches exclude each other: turning one on turns the other off.
const only = ref<'unmapped' | 'mapped' | null>(null)
const onlySwitch = (kind: 'unmapped' | 'mapped') =>
  computed({ get: () => only.value === kind, set: (on: boolean) => (only.value = on ? kind : null) })
const unmappedOnly = onlySwitch('unmapped')
const mappedOnly = onlySwitch('mapped')

const rankItems = computed(() =>
  (ranks.data.value ?? []).map((r) => ({ label: `${r.code} · ${localName(r)}`, value: r.code })),
)
// The API orders by PostType then PostID, so positions of one PostType stay together and rows do not move on pick.
const rows = computed(() => {
  const q = search.value.trim().toLowerCase()
  return (positions.data.value ?? []).filter(
    (p) =>
      (only.value === null || (only.value === 'mapped') === (p.mapped !== null)) &&
      (!q ||
        String(p.postId) === q ||
        p.name.toLowerCase().includes(q) ||
        (p.nameEn ?? '').toLowerCase().includes(q)),
  )
})
const unmappedCount = computed(() => (positions.data.value ?? []).filter((p) => p.mapped === null).length)

async function pick(postId: number, rankCode: string | undefined) {
  try {
    if (rankCode) await mapRank.mutateAsync({ postId, rankCode })
    else await unmapRank.mutateAsync(postId)
  } catch (error) {
    notify.error(error)
  }
}
</script>

<template>
  <div>
    <PlatformPageHeader :title="t('master.rankMap.title')" :subtitle="t('master.rankMap.hint')" />
    <UAlert
      v-if="unmappedCount"
      class="mb-4"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :title="t('master.rankMap.unmapped', { n: unmappedCount }, unmappedCount)"
    />
    <div class="mb-4 flex flex-wrap items-center gap-4">
      <UInput
        v-model="search"
        icon="i-lucide-search"
        :placeholder="t('master.rankMap.search')"
        :aria-label="t('master.rankMap.search')"
        class="w-full sm:w-72"
      />
      <USwitch v-model="unmappedOnly" :label="t('master.rankMap.unmappedOnly')" />
      <USwitch v-model="mappedOnly" :label="t('master.rankMap.mappedOnly')" />
    </div>
    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <USkeleton v-if="positions.isPending.value" class="h-48" />
      <UAlert
        v-else-if="positions.error.value"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="notify.messageOf(positions.error.value)"
      />
      <MasterTable v-else :caption="t('master.rankMap.title')">
        <thead>
          <tr>
            <th>{{ t('master.rankMap.postId') }}</th>
            <th>{{ t('master.rankMap.position') }}</th>
            <th>{{ t('master.rankMap.postType') }}</th>
            <th>{{ t('master.rankMap.rank') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!rows.length">
            <td colspan="4" class="text-center text-muted">{{ t('master.rankMap.none') }}</td>
          </tr>
          <tr v-for="row in rows" :key="row.postId">
            <td class="mono">{{ row.postId }}</td>
            <td>
              {{ row.name }}
              <UBadge v-if="row.mapped === null" color="warning" variant="subtle" size="sm" class="ms-2">{{
                t('master.rankMap.notMapped')
              }}</UBadge>
              <div v-if="row.nameEn" class="text-xs text-muted">{{ row.nameEn }}</div>
            </td>
            <td class="mono">{{ row.postType ?? '—' }}</td>
            <td>
              <div v-if="canManage" class="flex items-center gap-2">
                <USelect
                  :model-value="row.mapped ?? undefined"
                  :items="rankItems"
                  :placeholder="t('master.rankMap.pick')"
                  :aria-label="t('master.rankMap.rank')"
                  class="w-56"
                  @update:model-value="(v: string) => pick(row.postId, v)"
                />
                <UButton
                  v-if="row.mapped !== null"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-x"
                  :aria-label="t('platform.actions.clear')"
                  @click="pick(row.postId, undefined)"
                />
              </div>
              <span v-else class="mono">{{ row.mapped ?? '—' }}</span>
            </td>
          </tr>
        </tbody>
      </MasterTable>
    </UCard>
  </div>
</template>
