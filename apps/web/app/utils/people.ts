/** HRM's Lao titles (ທ່ານ, ທ່ານ ນ., ທ້າວ, ນາງ), word by word. */
const TITLE_WORDS = new Set(['ທ່ານ', 'ນ.', 'ທ້າວ', 'ນາງ'])

/** A Lao name as the bank writes it: HRM title, name, surname; missing parts left out. */
export function laoName(p: { titleLao?: string | null; nameLao: string | null; snameLao: string | null }): string {
  return [p.titleLao, p.nameLao, p.snameLao]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(' ')
}

/** Up to two initials for an avatar; a leading Lao title is not part of them. */
export function initialsOf(name: string | null | undefined): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  while (words.length > 1 && TITLE_WORDS.has(words[0]!)) words.shift()
  if (!words.length) return '?'
  const letters =
    words.length === 1 ? [...words[0]!].slice(0, 2) : [words[0]!, words.at(-1)!].map((w) => [...w][0])
  return letters.join('').toUpperCase()
}

/** Stable hue (0–359) for a person, so the same user always gets the same avatar tint. */
export function hueOf(seed: string | null | undefined): number {
  let hash = 0
  for (const char of seed ?? '') hash = (hash * 31 + char.charCodeAt(0)) | 0
  return Math.abs(hash) % 360
}
