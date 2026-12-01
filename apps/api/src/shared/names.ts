/**
 * A person's Lao name as the bank writes it: HRM title (ທ່ານ, ທ່ານ ນ., ທ້າວ, ນາງ), name, surname. Missing parts are
 * left out; HRM stores the title with a trailing space.
 */
export function laoName(p: { titleLao?: string | null; nameLao: string | null; snameLao: string | null }): string {
  return [p.titleLao, p.nameLao, p.snameLao]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(' ')
}
