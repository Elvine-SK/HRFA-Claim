<script setup lang="ts">
import {
  BRAND_SLOTS,
  type BrandSetting,
  type BrandSlot,
  type BrandTextField,
  type BrandView,
  type DataResponse,
} from '@elvine-sk/platform-core'
import { resolveBrand } from '@elvine-sk/platform-nuxt/utils'

/** Administration → Brand (platform-brand): what the app shows over what it ships. */
definePageMeta({ title: 'admin.nav.brand', permission: 'brand.manage' })

const { t, locale } = useI18n()
const api = useApi()
const notify = useNotify()
const { view, reload, shipped, shippedText, apiBase } = useBrand()

useHead({ title: () => t('admin.nav.brand') })

const TEXTS: { field: BrandTextField; long?: boolean }[] = [
  { field: 'name' },
  { field: 'shortName' },
  { field: 'slogan' },
  { field: 'signInTitle' },
  { field: 'signInText', long: true },
  { field: 'feature1' },
  { field: 'feature2' },
  { field: 'feature3' },
]

const form = ref<BrandSetting>({ text: {}, images: {} })
const filenames = ref<Record<BrandSlot, string | null>>({
  logo: null,
  logoDark: null,
  mark: null,
  favicon: null,
})
const saving = ref(false)

function fill(v: BrandView | null) {
  const images: BrandSetting['images'] = {}
  for (const slot of BRAND_SLOTS) {
    const saved = v?.images[slot]
    if (saved?.fileId) images[slot] = { fileId: saved.fileId, use: saved.use }
    filenames.value[slot] = saved?.filename ?? null
  }
  form.value = {
    text: structuredClone(toRaw(v?.text ?? {})),
    ...(v?.titlePattern ? { titlePattern: v.titlePattern } : {}),
    images,
  }
}
// Saving replaces the whole brand, so the page saves only over a brand it has loaded.
const loaded = ref(false)
const loadFailed = ref(false)
async function load() {
  loadFailed.value = false
  if (await reload()) {
    fill(view.value)
    loaded.value = true
  } else loadFailed.value = true
}
onMounted(load)

const emptySlot = { use: 'shipped', url: null, filename: null, fileId: null } as const
const savedSlot = (slot: BrandSlot) => view.value?.images[slot] ?? emptySlot
// A saved image comes from the public brand route; an unsaved upload from the uploader's own file.
const urlOf = (slot: BrandSlot, fileId: string) => {
  const saved = savedSlot(slot)
  return fileId === saved.fileId && saved.url ? saved.url : `/files/${fileId}/content?inline=1`
}

// The preview resolves the unsaved form exactly as the shell will once it is saved.
const preview = computed(() => {
  const images = {} as BrandView['images']
  for (const slot of BRAND_SLOTS) {
    const ref = form.value.images[slot]
    images[slot] = ref
      ? {
          use: ref.use,
          url: urlOf(slot, ref.fileId),
          filename: filenames.value[slot],
          fileId: ref.fileId,
        }
      : emptySlot
  }
  const draft: BrandView = { text: form.value.text, titlePattern: form.value.titlePattern ?? null, images }
  return resolveBrand(draft, shipped, locale.value, shippedText, apiBase)
})

async function save() {
  saving.value = true
  try {
    const body: BrandSetting = { ...form.value, titlePattern: form.value.titlePattern?.trim() || undefined }
    const { data } = await api<DataResponse<BrandView>>('/brand', { method: 'PUT', body })
    view.value = data
    fill(data)
    notify.success(t('admin.brand.saved'))
  } catch (err) {
    notify.error(err)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PlatformPageHeader
      :eyebrow="t('admin.nav.group')"
      :title="t('admin.nav.brand')"
      :subtitle="t('admin.brand.subtitle')"
    >
      <template #actions>
        <UButton icon="i-lucide-save" :loading="saving" :disabled="!loaded" @click="save">{{
          t('admin.brand.save')
        }}</UButton>
      </template>
    </PlatformPageHeader>

    <UAlert
      v-if="loadFailed"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      class="mb-4"
      :title="t('admin.brand.loadFailed')"
      :description="t('admin.brand.loadFailedText')"
      :actions="[{ label: t('admin.brand.retry'), color: 'neutral', variant: 'outline', onClick: load }]"
    />

    <div class="brand-grid">
      <div class="brand-main">
        <UCard>
          <template #header>{{ t('admin.brand.textsTitle') }}</template>
          <p class="brand-note">{{ t('admin.brand.textsHint') }}</p>
          <div class="brand-texts">
            <PlatformBrandTextField
              v-for="f in TEXTS"
              :key="f.field"
              v-model="form.text[f.field]"
              :field="f.field"
              :long="f.long"
              :label="t(`admin.brand.fields.${f.field}`)"
              :shipped="shippedText(f.field)"
            />
          </div>
        </UCard>

        <UCard>
          <template #header>{{ t('admin.brand.imagesTitle') }}</template>
          <p class="brand-note">{{ t('admin.brand.imagesHint') }}</p>
          <div class="brand-slots">
            <PlatformBrandImageSlot
              v-for="slot in BRAND_SLOTS"
              :key="slot"
              v-model="form.images[slot]"
              v-model:filename="filenames[slot]"
              :slot-key="slot"
              :label="t(`admin.brand.slots.${slot}`)"
              :hint="t(`admin.brand.slots.${slot}Hint`)"
              :shipped="shipped[slot] ?? null"
              :url-of="(id: string) => apiBase + urlOf(slot, id)"
            />
          </div>
        </UCard>

        <UCard>
          <template #header>{{ t('admin.brand.titleTitle') }}</template>
          <UFormField
            :label="t('admin.brand.titlePattern')"
            :help="t('admin.brand.titlePatternHint', { page: '{page}', name: '{name}' })"
          >
            <UInput
              v-model="form.titlePattern"
              :placeholder="shipped.titlePattern"
              class="w-full max-w-sm mono"
              data-testid="brand-title-pattern"
            />
          </UFormField>
        </UCard>
      </div>

      <aside class="brand-side">
        <UCard>
          <template #header>{{ t('admin.brand.preview') }}</template>
          <PlatformBrandPreview :brand="preview" />
        </UCard>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.brand-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  align-items: start;
  gap: 16px;
}
.brand-main {
  display: grid;
  min-width: 0;
  gap: 16px;
}
.brand-side {
  position: sticky;
  top: 80px;
}
.brand-note {
  margin: 0 0 14px;
  color: var(--app-muted);
  font-size: 12.5px;
}
.brand-texts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 16px 20px;
}
.brand-slots {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}
@media (max-width: 1100px) {
  .brand-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .brand-side {
    position: static;
  }
}
</style>
