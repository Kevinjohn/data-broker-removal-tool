import { readFile } from 'node:fs/promises'
import Broker from '#models/broker'
import app from '@adonisjs/core/services/app'
import { BaseSeeder } from '@adonisjs/lucid/seeders'
import vine from '@vinejs/vine'

const brokerRegistryValidator = vine.create(
  vine.array(
    vine.object({
      id: vine.string().trim().minLength(1).maxLength(80),
      name: vine.string().trim().minLength(1).maxLength(255),
      category: vine.string().trim().optional(),
      region: vine.enum(['uk', 'eu', 'us', 'global'] as const).optional(),
      method: vine.enum(['email', 'web_form', 'both'] as const).optional(),
      tier: vine.enum(['core', 'extended'] as const).optional(),
      difficulty: vine.enum(['easy', 'medium', 'hard'] as const).optional(),
      privacy_email: vine.string().trim().optional(),
      opt_out_url: vine.string().trim().optional(),
      recheck_days: vine.number().min(1).max(365).optional(),
      notes: vine.string().optional(),
    })
  )
)

/**
 * Validates and seeds the broker registry idempotently, retiring removed entries
 * without deleting history and clearing bounce locks when contact details change.
 */
export default class BrokerSeeder extends BaseSeeder {
  async run() {
    const filePath = app.makePath('database/data/brokers.json')
    const raw = await readFile(filePath, 'utf8')
    const parsed: unknown = JSON.parse(raw)
    const rows = await brokerRegistryValidator.validate(parsed)

    const existingRows = await Broker.query().select(
      'slug',
      'privacy_email',
      'opt_out_url',
      'needs_registry_update',
      'bounce_count'
    )
    const existingBySlug = new Map(existingRows.map((row) => [row.slug, row]))

    const activeSlugs = rows.map((row) => row.id)
    const records = rows.map((row) => {
      const nextEmail = row.privacy_email ?? ''
      const nextUrl = row.opt_out_url ?? ''
      const prev = existingBySlug.get(row.id)
      const contactChanged =
        prev !== undefined && (prev.privacyEmail !== nextEmail || prev.optOutUrl !== nextUrl)

      return {
        slug: row.id,
        name: row.name,
        category: row.category ?? 'marketing_broker',
        region: row.region ?? 'global',
        method: row.method ?? 'email',
        tier: row.tier ?? 'core',
        difficulty: row.difficulty ?? 'easy',
        isActive: true,
        privacyEmail: nextEmail,
        optOutUrl: nextUrl,
        recheckDays: row.recheck_days ?? 90,
        notes: row.notes ?? '',
        ...(contactChanged ? { bounceCount: 0, needsRegistryUpdate: false } : {}),
      }
    })

    await Broker.updateOrCreateMany('slug', records)

    if (activeSlugs.length > 0) {
      await Broker.query().whereNotIn('slug', activeSlugs).update({ is_active: false })
    }
  }
}
