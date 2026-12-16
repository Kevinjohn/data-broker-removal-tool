import FamilyProfile from '#models/family_profile'

/** Handles database-backed household family profile operations such as unique slug resolution. */
export class FamilyProfileService {
  /** Builds a URL-safe slug from a person's full name and ensures uniqueness per operator. */
  async resolveUniqueSlug(
    userId: number,
    fullName: string,
    explicitSlug?: string | null,
    excludeId?: number
  ): Promise<string> {
    const baseRaw = (explicitSlug || fullName)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 26)
    const base = baseRaw || 'member'

    let candidate = base
    let suffix = 2
    while (true) {
      const query = FamilyProfile.query().where('user_id', userId).where('slug', candidate)
      if (excludeId) {
        query.whereNot('id', excludeId)
      }
      const taken = await query.first()
      if (!taken) {
        return candidate
      }
      candidate = `${base.slice(0, 24)}-${suffix}`
      suffix += 1
    }
  }
}
