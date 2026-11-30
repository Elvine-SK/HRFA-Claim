import type { ListResponse } from '@elvine-sk/platform-core'
import { useQuery } from '@tanstack/vue-query'
import type { MemberDraft } from '~/components/agreements/MemberRow.vue'

/** Header fields the API can name in a field error. */
export const AGREEMENT_HEADER_FIELDS = [
  'subject',
  'title',
  'reference',
  'docNo',
  'docDate',
  'travelFrom',
  'travelTo',
  'policyOption',
  'fromProvinceCode',
  'toProvinceCode',
  'provinceCode',
  'fromDistrictCode',
  'toDistrictCode',
  'sameDayOver50km',
  'countryIso2',
  'borderRouteId',
  'borderRouteOther',
  'members',
] as const
const MEMBER_FIELDS = [
  'eid',
  'departureDate',
  'returnDate',
  'daysSubtracted',
  'hostMeals',
  'privateCarKm',
  'actingPositionCode',
  'isLeader',
  'isAdvanceHolder',
]

/**
 * The state and choices of an agreement form (forms 1–4), shared by the edit form and the create wizard: the
 * fields, the members, the place lists for the form type, and the request body.
 */
export function useAgreementDraft(agreement?: Agreement, formType?: FormType) {
  const { t } = useI18n()
  const api = useApi()
  const placeName = usePlaceName()
  const localName = useLocalName()

  const a = agreement
  const blank = (): MemberDraft => ({
    eid: '',
    departureDate: state.travelFrom,
    returnDate: state.travelTo,
    daysSubtracted: 0,
    isLeader: false,
    isDeputy: false,
    isAdvanceHolder: false,
    hostMeals: 0,
    privateCarKm: null,
    actingPositionCode: null,
  })
  const state = reactive({
    formType: (a?.formType ?? formType ?? 'domestic') as FormType,
    subject: a?.subject ?? '',
    title: a?.title ?? '',
    reference: a?.reference ?? '',
    docNo: a?.docNo ?? '',
    docDate: a?.docDate ?? todayLaos(),
    travelFrom: a?.travelFrom ?? '',
    travelTo: a?.travelTo ?? '',
    policyOption: (a?.policyOption ?? 'bcel_all') as PolicyOption,
    hasAdvance: a?.hasAdvance ?? false,
    fromProvinceCode: a?.fromProvinceCode ?? '',
    toProvinceCode: a?.toProvinceCode ?? '',
    provinceCode: a?.provinceCode ?? '',
    fromDistrictCode: a?.fromDistrictCode ?? '',
    toDistrictCode: a?.toDistrictCode ?? '',
    overnight: a?.overnight ?? true,
    sameDayOver50km: a?.sameDayOver50km ?? null,
    countryIso2: a?.countryIso2 ?? '',
    borderRouteId: a?.borderRouteId ?? null,
    borderRouteOther: a?.borderRouteOther ?? '',
    members: [] as MemberDraft[],
  })
  state.members = a?.members.map((m) => ({
    eid: m.eid,
    departureDate: m.departureDate,
    returnDate: m.returnDate,
    daysSubtracted: m.daysSubtracted,
    isLeader: m.isLeader,
    isDeputy: m.isDeputy,
    isAdvanceHolder: m.isAdvanceHolder,
    hostMeals: m.hostMeals,
    privateCarKm: m.privateCarKm,
    actingPositionCode: m.actingPositionCode,
    actingPositionName: m.actingPositionName,
    name: `${m.nameLao} ${m.snameLao}${m.positionName ? ` · ${m.positionName}` : ''}`,
  })) ?? [{ ...blank(), isLeader: true }]

  // Members still on the old header dates follow a change of the header dates.
  watch(
    () => [state.travelFrom, state.travelTo] as const,
    ([from, to], [oldFrom, oldTo]) => {
      for (const m of state.members) {
        if (!m.departureDate || m.departureDate === oldFrom) m.departureDate = from
        if (!m.returnDate || m.returnDate === oldTo) m.returnDate = to
      }
    },
  )
  // A trip without an overnight stay is one day: the return date follows the departure date, whichever is set first.
  watch(
    () => [state.formType, state.overnight, state.travelFrom] as const,
    ([type, overnight, from]) => {
      if (type === 'district' && !overnight) state.travelTo = from
    },
    { immediate: true },
  )

  // The radio group takes strings; the API takes a boolean, or null until answered.
  const over50 = computed({
    get: () => (state.sameDayOver50km === null ? undefined : state.sameDayOver50km ? 'yes' : 'no'),
    set: (v: string | undefined) => (state.sameDayOver50km = v === undefined ? null : v === 'yes'),
  })

  const provinces = useProvinces()
  const provinceItems = computed(() => (provinces.data.value ?? []).map((p) => ({ label: placeName(p), value: p.code })))
  const districts = useDistricts(() => (state.formType === 'district' ? state.provinceCode : null))
  const districtItems = computed(() => (districts.data.value ?? []).map((d) => ({ label: placeName(d), value: d.code })))
  const routes = useTravelBorderRoutes()
  const routeItems = computed(() => [
    ...(routes.data.value ?? []).filter((r) => r.active).map((r) => ({ label: localName(r), value: r.id as string | null })),
    { label: t('agreements.form.otherRoute'), value: null },
  ])
  const countrySearch = ref('')
  const countries = useQuery({
    queryKey: computed(() => ['agreement-countries', countrySearch.value.trim()] as const),
    queryFn: async ({ signal }) =>
      (
        await api<ListResponse<TravelCountry>>(
          `/travel-master/countries?limit=30&search=${encodeURIComponent(countrySearch.value.trim())}`,
          { signal },
        )
      ).data,
    staleTime: 60_000,
  })
  const countryItems = computed(() => [
    ...(countries.data.value ?? []).map((c) => ({
      label: `${localName(c)} (${c.iso2} · ${c.zoneCode})`,
      value: c.iso2,
    })),
    ...(state.countryIso2 && !countries.data.value?.some((c) => c.iso2 === state.countryIso2)
      ? [{ label: state.countryIso2, value: state.countryIso2 }]
      : []),
  ])
  const policyItems = computed(() => POLICY_OPTIONS.map((p) => ({ label: t(`agreements.policy.${p}`), value: p })))

  /** Every field path the API may name: the header and each member's fields. */
  const knownFields = () => [
    ...AGREEMENT_HEADER_FIELDS,
    ...state.members.flatMap((_, n) => MEMBER_FIELDS.map((f) => `members.${n}.${f}`)),
  ]

  function body(): AgreementInput {
    const header = {
      subject: state.subject,
      title: state.title,
      reference: state.reference.trim() || null,
      docNo: state.docNo,
      docDate: state.docDate,
      travelFrom: state.travelFrom,
      travelTo: state.travelTo,
      policyOption: state.policyOption,
      hasAdvance: state.hasAdvance,
      members: state.members.map(({ name: _n, actingPositionName: _a, ...m }) => ({
        ...m,
        eid: m.eid.trim(),
        isAdvanceHolder: state.hasAdvance && m.isAdvanceHolder,
      })),
    }
    switch (state.formType) {
      case 'domestic':
        return { formType: 'domestic', ...header, fromProvinceCode: state.fromProvinceCode, toProvinceCode: state.toProvinceCode }
      case 'district':
        return {
          formType: 'district',
          ...header,
          provinceCode: state.provinceCode,
          fromDistrictCode: state.fromDistrictCode,
          toDistrictCode: state.toDistrictCode,
          overnight: state.overnight,
          sameDayOver50km: state.overnight ? null : state.sameDayOver50km,
        }
      case 'overseas':
        return { formType: 'overseas', ...header, countryIso2: state.countryIso2 }
      case 'border':
        return {
          formType: 'border',
          ...header,
          fromProvinceCode: state.fromProvinceCode,
          borderRouteId: state.borderRouteId,
          borderRouteOther: state.borderRouteId ? null : state.borderRouteOther.trim() || null,
        }
    }
  }

  /** The trip's place in words, for the review and the summary. */
  const placeText = computed(() => {
    const label = (items: { label: string; value: string | null }[], v: string | null) =>
      items.find((i) => i.value === v)?.label ?? ''
    switch (state.formType) {
      case 'domestic':
        return [label(provinceItems.value, state.fromProvinceCode), label(provinceItems.value, state.toProvinceCode)]
          .filter(Boolean)
          .join(' → ')
      case 'district':
        return [
          label(provinceItems.value, state.provinceCode),
          [label(districtItems.value, state.fromDistrictCode), label(districtItems.value, state.toDistrictCode)]
            .filter(Boolean)
            .join(' → '),
        ]
          .filter(Boolean)
          .join(': ')
      case 'overseas':
        return label(countryItems.value, state.countryIso2)
      case 'border':
        return [
          label(provinceItems.value, state.fromProvinceCode),
          state.borderRouteId ? label(routeItems.value, state.borderRouteId) : state.borderRouteOther.trim(),
        ]
          .filter(Boolean)
          .join(' → ')
    }
  })

  return {
    state,
    blank,
    over50,
    provinceItems,
    districtItems,
    routeItems,
    countrySearch,
    countryItems,
    policyItems,
    knownFields,
    body,
    placeText,
  }
}
