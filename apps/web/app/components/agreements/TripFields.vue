<script setup lang="ts">
/** Dates, the place fields of the form type, who pays and the group advance. */
const props = defineProps<{
  draft: ReturnType<typeof useAgreementDraft>
  errors: Partial<Record<string, string>>
}>()
const { t } = useI18n()
const d = props.draft
const form = d.state
const over50 = d.over50
const countrySearch = d.countrySearch
</script>

<template>
  <div class="grid gap-4 sm:grid-cols-2">
    <UFormField name="travelFrom" :label="t('agreements.field.travelFrom')" :error="errors.travelFrom" required>
      <AppDateInput v-model="form.travelFrom" />
    </UFormField>
    <UFormField name="travelTo" :label="t('agreements.field.travelTo')" :error="errors.travelTo" required>
      <AppDateInput v-model="form.travelTo" :disabled="form.formType === 'district' && !form.overnight" />
    </UFormField>

    <template v-if="form.formType === 'domestic' || form.formType === 'border'">
      <UFormField name="fromProvinceCode" :label="t('agreements.field.fromProvince')" :error="errors.fromProvinceCode" required>
        <USelect v-model="form.fromProvinceCode" :items="d.provinceItems.value" class="w-full" />
      </UFormField>
    </template>
    <UFormField
      v-if="form.formType === 'domestic'"
      name="toProvinceCode"
      :label="t('agreements.field.toProvince')"
      :error="errors.toProvinceCode"
      required
    >
      <USelect v-model="form.toProvinceCode" :items="d.provinceItems.value" class="w-full" />
    </UFormField>

    <template v-if="form.formType === 'district'">
      <UFormField
        name="provinceCode"
        :label="t('agreements.field.province')"
        :error="errors.provinceCode"
        required
        class="sm:col-span-2"
      >
        <USelect v-model="form.provinceCode" :items="d.provinceItems.value" class="w-full" />
      </UFormField>
      <UFormField name="fromDistrictCode" :label="t('agreements.field.fromDistrict')" :error="errors.fromDistrictCode" required>
        <USelect v-model="form.fromDistrictCode" :items="d.districtItems.value" class="w-full" :disabled="!form.provinceCode" />
      </UFormField>
      <UFormField name="toDistrictCode" :label="t('agreements.field.toDistrict')" :error="errors.toDistrictCode" required>
        <USelect v-model="form.toDistrictCode" :items="d.districtItems.value" class="w-full" :disabled="!form.provinceCode" />
      </UFormField>
      <UCheckbox v-model="form.overnight" :label="t('agreements.field.overnight')" />
      <UFormField
        v-if="!form.overnight"
        name="sameDayOver50km"
        :label="t('agreements.field.sameDayOver50km')"
        :error="errors.sameDayOver50km"
        required
      >
        <URadioGroup
          v-model="over50"
          orientation="horizontal"
          :items="[
            { label: t('agreements.form.yes'), value: 'yes' },
            { label: t('agreements.form.no'), value: 'no' },
          ]"
        />
      </UFormField>
    </template>

    <UFormField
      v-if="form.formType === 'overseas'"
      name="countryIso2"
      :label="t('agreements.field.country')"
      :error="errors.countryIso2"
      :hint="t('agreements.form.oneCountry')"
      required
      class="sm:col-span-2"
    >
      <USelectMenu
        v-model="form.countryIso2"
        v-model:search-term="countrySearch"
        :items="d.countryItems.value"
        value-key="value"
        ignore-filter
        class="w-full"
      >
        <template #leading>
          <CountryFlag v-if="form.countryIso2" :code="form.countryIso2" />
        </template>
        <template #item-leading="{ item }">
          <CountryFlag :code="item.value" />
        </template>
      </USelectMenu>
    </UFormField>

    <template v-if="form.formType === 'border'">
      <UFormField name="borderRouteId" :label="t('agreements.field.borderRoute')" :error="errors.borderRouteId" required>
        <USelect v-model="form.borderRouteId" :items="d.routeItems.value" class="w-full" />
      </UFormField>
      <UFormField
        v-if="!form.borderRouteId"
        name="borderRouteOther"
        :label="t('agreements.field.borderRouteOther')"
        :error="errors.borderRouteOther"
        required
        class="sm:col-span-2"
      >
        <UInput v-model="form.borderRouteOther" class="w-full" maxlength="200" />
      </UFormField>
    </template>

    <UFormField name="policyOption" :label="t('agreements.field.policy')" :error="errors.policyOption" required class="sm:col-span-2">
      <USelect v-model="form.policyOption" :items="d.policyItems.value" class="w-full" />
    </UFormField>
    <UCheckbox v-model="form.hasAdvance" :label="t('agreements.field.hasAdvance')" class="sm:col-span-2" />
  </div>
</template>
