<script setup lang="ts">
// Temporary (master review): comments from the reviewers to the developers, for one section or "general".
import type { ApiError } from '@elvine-sk/platform-nuxt/utils'
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import type { components } from '~/types/api'

type Comment = components['schemas']['MasterReviewSection']['comments'][number]

const props = defineProps<{ section: string; comments: Comment[]; placeholder?: string }>()

const { t } = useI18n()
const { dateTime } = useDates()
const notify = useNotify()
const api = useApi()
const client = useQueryClient()
const draft = ref('')

const mutation = <V>(run: (v: V) => Promise<unknown>) =>
  useMutation<unknown, ApiError, V>({
    mutationFn: run,
    onSuccess: () => client.invalidateQueries({ queryKey: [TRAVEL_MASTER_KEY] }),
    onError: (e) => notify.error(e),
  })
const add = mutation((body: string) =>
  api(`/master-review/${encodeURIComponent(props.section)}/comments`, { method: 'POST', body: { body } }),
)
const resolve = mutation((v: { id: string; resolved: boolean }) =>
  api(`/master-review/comments/${encodeURIComponent(v.id)}`, { method: 'PATCH', body: { resolved: v.resolved } }),
)
const remove = mutation((id: string) => api(`/master-review/comments/${encodeURIComponent(id)}`, { method: 'DELETE' }))

async function send() {
  const body = draft.value.trim()
  if (!body) return
  await add.mutateAsync(body)
  draft.value = ''
}
</script>

<template>
  <div class="flex min-h-0 flex-col">
    <div class="min-h-24 flex-1 space-y-3 overflow-auto px-4 py-3">
      <p v-if="!comments.length" class="text-[13px] text-muted">{{ t('master.review.noComments') }}</p>
      <div
        v-for="c in comments"
        :key="c.id"
        class="rounded-md border border-default p-2.5 text-[13px]"
        :class="{ 'opacity-60': c.resolved }"
      >
        <div class="flex items-center justify-between gap-2">
          <strong class="truncate">{{ c.name }}</strong>
          <span class="shrink-0 text-[12px] text-muted">{{ dateTime(c.at) }}</span>
        </div>
        <p class="mt-1 wrap-break-word whitespace-pre-wrap">{{ c.body }}</p>
        <div class="mt-2 flex flex-wrap items-center gap-1">
          <UBadge v-if="c.resolved" color="success" variant="subtle" size="sm" icon="i-lucide-check">
            {{ t('master.review.doneBy', { name: c.resolvedBy ?? '' }) }}
          </UBadge>
          <UButton
            size="xs"
            variant="ghost"
            :icon="c.resolved ? 'i-lucide-rotate-ccw' : 'i-lucide-check'"
            :label="c.resolved ? t('master.review.reopen') : t('master.review.markDone')"
            @click="resolve.mutate({ id: c.id, resolved: !c.resolved })"
          />
          <UButton
            v-if="c.mine"
            size="xs"
            variant="ghost"
            color="error"
            icon="i-lucide-trash-2"
            :aria-label="t('platform.actions.delete')"
            @click="remove.mutate(c.id)"
          />
        </div>
      </div>
    </div>
    <!-- shrink-0 and maxrows keep the send button inside the panel however long the draft is. -->
    <form class="shrink-0 border-t border-default p-3" @submit.prevent="send">
      <UTextarea
        v-model="draft"
        :rows="2"
        :maxrows="6"
        autoresize
        :ui="{ base: 'overflow-y-auto' }"
        @keydown.ctrl.enter.prevent="send"
        @keydown.meta.enter.prevent="send"
        :maxlength="2000"
        class="w-full"
        :placeholder="placeholder ?? t('master.review.commentPlaceholder')"
      />
      <div class="mt-2 flex items-center justify-end gap-2">
        <span class="text-[11px] text-muted">Ctrl + Enter</span>
        <UButton
          type="submit"
          size="sm"
          icon="i-lucide-send"
          :label="t('master.review.send')"
          :disabled="!draft.trim()"
          :loading="add.isPending.value"
        />
      </div>
    </form>
  </div>
</template>
