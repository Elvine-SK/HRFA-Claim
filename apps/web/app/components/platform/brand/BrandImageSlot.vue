<script setup lang="ts">
import type { BrandImageUse, BrandSlot } from '@elvine-sk/platform-core'

// One image slot: the shipped image beside the uploaded one, and which of the two is in use.
const props = defineProps<{
  slotKey: BrandSlot
  label: string
  hint: string
  /** Shipped image URL; `null` means the letter tile. */
  shipped: string | null
  /** URL of an uploaded image, saved or not yet. */
  urlOf: (fileId: string) => string
}>()
const model = defineModel<{ fileId: string; use: BrandImageUse } | undefined>()
const filename = defineModel<string | null>('filename', { default: null })

const { t } = useI18n()
const notify = useNotify()
const { start } = useUpload()
const uploading = ref(false)

const uploadedUrl = computed(() => (model.value ? props.urlOf(model.value.fileId) : null))

async function pick(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  uploading.value = true
  const handle = start(file, { entityType: 'brand' })
  const meta = await handle.done
  uploading.value = false
  if (!meta) {
    if (handle.error.value) notify.error(handle.error.value, { title: t('admin.brand.uploadFailed') })
    return
  }
  model.value = { fileId: meta.id, use: 'uploaded' }
  filename.value = meta.filename
}
</script>

<template>
  <div class="bis" :data-testid="`brand-slot-${props.slotKey}`">
    <div class="bis-head">
      <div>
        <div class="bis-label">{{ label }}</div>
        <div class="bis-hint">{{ hint }}</div>
      </div>
      <USwitch
        :model-value="model?.use === 'uploaded'"
        :disabled="!model"
        :aria-label="t('admin.brand.useUploaded', { name: label })"
        @update:model-value="
          (on: boolean) => model && (model = { ...model, use: on ? 'uploaded' : 'shipped' })
        "
      />
    </div>
    <div class="bis-pair">
      <figure :class="{ active: model?.use !== 'uploaded' }">
        <div class="bis-img">
          <img v-if="shipped" :src="shipped" alt="" />
          <span v-else class="bis-none">{{ t('admin.brand.letterTile') }}</span>
        </div>
        <figcaption>{{ t('admin.brand.shipped') }}</figcaption>
      </figure>
      <figure :class="{ active: model?.use === 'uploaded' }">
        <div class="bis-img">
          <img v-if="uploadedUrl" :src="uploadedUrl" alt="" class="uploaded" />
          <span v-else class="bis-none">{{ t('admin.brand.noUpload') }}</span>
        </div>
        <figcaption class="truncate">{{ model ? filename : t('admin.brand.uploaded') }}</figcaption>
      </figure>
    </div>
    <div class="bis-actions">
      <label class="bis-upload">
        <input type="file" accept="image/png,image/webp,image/jpeg" class="sr-only" @change="pick" />
        <UIcon
          :name="uploading ? 'i-lucide-loader-circle' : 'i-lucide-upload'"
          :class="{ 'animate-spin': uploading }"
        />
        {{ model ? t('admin.brand.replace') : t('admin.brand.upload') }}
      </label>
      <UButton
        v-if="model"
        size="sm"
        color="neutral"
        variant="ghost"
        icon="i-lucide-trash-2"
        @click="((model = undefined), (filename = null))"
      >
        {{ t('admin.brand.removeUpload') }}
      </UButton>
    </div>
  </div>
</template>

<style scoped>
.bis {
  display: grid;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-r-md);
}
.bis-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}
.bis-label {
  font-size: 13px;
  font-weight: 600;
}
.bis-hint {
  color: var(--app-muted);
  font-size: 12px;
}
.bis-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.bis-pair figure {
  min-width: 0;
  margin: 0;
  padding: 6px;
  border: 1px solid transparent;
  border-radius: var(--app-r-sm);
  opacity: 0.55;
}
.bis-pair figure.active {
  border-color: var(--app-accent);
  opacity: 1;
}
.bis-img {
  display: grid;
  height: 64px;
  place-items: center;
  border-radius: var(--app-r-sm);
  background: var(--app-surface-2);
}
.bis-img img {
  max-width: 90%;
  max-height: 52px;
  object-fit: contain;
}
.bis-none {
  color: var(--app-muted);
  font-size: 12px;
}
figcaption {
  margin-top: 4px;
  color: var(--app-muted);
  font-size: 11.5px;
  text-align: center;
}
.bis-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.bis-upload {
  display: inline-flex;
  height: 30px;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-r-sm);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}
.bis-upload:hover {
  background: var(--app-hover);
}
.bis-upload:focus-within {
  outline: 2px solid var(--app-accent);
}
</style>
