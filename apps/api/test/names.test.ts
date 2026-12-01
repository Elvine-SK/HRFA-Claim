import { describe, expect, it } from 'vitest'
import { laoName } from '../src/shared/names.ts'

describe('laoName', () => {
  it('puts the HRM title before the name and surname', () => {
    expect(laoName({ titleLao: 'ທ້າວ', nameLao: 'ສົມພອນ', snameLao: 'ແກ້ວມະນີ' })).toBe('ທ້າວ ສົມພອນ ແກ້ວມະນີ')
  })
  it('leaves out a missing title or part', () => {
    expect(laoName({ titleLao: null, nameLao: 'ສົມພອນ', snameLao: 'ແກ້ວມະນີ' })).toBe('ສົມພອນ ແກ້ວມະນີ')
    expect(laoName({ nameLao: 'ສົມພອນ', snameLao: '' })).toBe('ສົມພອນ')
    expect(laoName({ titleLao: ' ທ່ານ ນ. ', nameLao: 'ພອນ', snameLao: 'ສະຫວັນ' })).toBe('ທ່ານ ນ. ພອນ ສະຫວັນ')
  })
})

describe('web initialsOf', () => {
  it('skips a leading Lao title', async () => {
    const { initialsOf } = await import('../../web/app/utils/people.ts')
    expect(initialsOf('ທ້າວ ສົມພອນ ແກ້ວມະນີ')).toBe('ສແ')
    expect(initialsOf('ທ່ານ ນ. ພອນ ສະຫວັນ')).toBe('ພສ')
    expect(initialsOf('ນາງ')).toBe('ນາ')
  })
})
