import FamilyProfile from '#models/family_profile'
import { FamilyProfileService } from '#services/family_profile_service'
import { GdprTemplateService } from '#services/gdpr_template_service'
import {
  familyProfileParamsValidator,
  familyProfileValidator,
  listFamilyProfilesValidator,
  updateFamilyProfileValidator,
} from '#validators/family_profile'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'

const PAGE_SIZE = 25

function isUniqueConstraintError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '')
  return /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE/i.test(message)
}

/** Parses a comma- or newline-separated list into a deduplicated JSON array string. */
function splitListToJson(raw?: string | null): string {
  if (!raw) {
    return '[]'
  }
  const items = [
    ...new Set(
      raw
        .split(/[\n,]/)
        .map((entry) => entry.trim())
        .filter(Boolean)
    ),
  ]
  return JSON.stringify(items)
}

/** Manages household family profiles and generates printable GDPR Letters of Authority. */
@inject()
export default class FamilyProfilesController {
  #templates: GdprTemplateService
  #profiles: FamilyProfileService

  constructor(templates: GdprTemplateService, profiles: FamilyProfileService) {
    this.#templates = templates
    this.#profiles = profiles
  }

  /** Renders the paginated list of family profiles owned by the signed-in operator. */
  async index({ auth, request, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const { page } = await request.validateUsing(listFamilyProfilesValidator)
    const paginator = await FamilyProfile.query()
      .where('user_id', user.id)
      .orderBy('id', 'asc')
      .paginate(page ?? 1, PAGE_SIZE)

    return view.render('pages/profiles/index', {
      profiles: paginator.all(),
      pagination: {
        currentPage: paginator.currentPage,
        totalPages: paginator.lastPage,
        total: paginator.total,
      },
    })
  }

  /** Renders the form to create a new family profile. */
  async create({ view }: HttpContext) {
    return view.render('pages/profiles/form', { profile: null })
  }

  /** Creates a new family profile for the signed-in operator with unique-slug retry safety. */
  async store({ auth, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const data = await request.validateUsing(familyProfileValidator)
    const nextAgentName = data.agentName ?? null

    let slug = ''
    for (let attempt = 0; attempt < 5; attempt++) {
      slug = await this.#profiles.resolveUniqueSlug(user.id, data.fullName, data.slug)
      try {
        await FamilyProfile.create({
          userId: user.id,
          slug,
          fullName: data.fullName,
          aliasesJson: splitListToJson(data.aliasesText),
          emailsJson: splitListToJson(data.emailsText),
          ukCity: data.ukCity ?? null,
          ukPostcode: data.ukPostcode ?? null,
          ieCity: data.ieCity ?? null,
          ieEircode: data.ieEircode ?? null,
          jurisdiction: data.jurisdiction,
          disclosureLevel: data.disclosureLevel ?? 'minimal',
          agentName: nextAgentName,
          agentRelationship: nextAgentName ? (data.agentRelationship ?? null) : null,
          authorityConfirmedAt: nextAgentName && data.confirmAuthority ? DateTime.utc() : null,
          fromEmail: data.fromEmail ?? null,
          replyToEmail: data.replyToEmail ?? null,
        })
        break
      } catch (err) {
        if (!isUniqueConstraintError(err) || attempt === 4) {
          throw err
        }
      }
    }

    session.flash('notice', `Added ${data.fullName} to your household.`)
    return response.redirect().toRoute('monthly_wizard.index', {}, { qs: { profile: slug } })
  }

  /** Renders the printable GDPR Letter of Authority for one family profile. */
  async show({ auth, request, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const { params } = await request.validateUsing(familyProfileParamsValidator)
    const profile = await FamilyProfile.query()
      .where('id', params.id)
      .where('user_id', user.id)
      .firstOrFail()

    const letter = this.#templates.buildLetterOfAuthority(profile)
    return view.render('pages/profiles/authority', { profile, letter })
  }

  /** Renders the edit form for an existing family profile. */
  async edit({ auth, request, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const { params } = await request.validateUsing(familyProfileParamsValidator)
    const profile = await FamilyProfile.query()
      .where('id', params.id)
      .where('user_id', user.id)
      .firstOrFail()
    return view.render('pages/profiles/form', { profile })
  }

  /** Updates an existing family profile owned by the signed-in operator. */
  async update({ auth, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const data = await request.validateUsing(updateFamilyProfileValidator)

    const profile = await FamilyProfile.query()
      .where('id', data.params.id)
      .where('user_id', user.id)
      .firstOrFail()

    const slug = data.slug
      ? await this.#profiles.resolveUniqueSlug(user.id, data.fullName, data.slug, profile.id)
      : profile.slug

    const nextAgentName = data.agentName ?? null
    const nextAgentRelationship = nextAgentName ? (data.agentRelationship ?? null) : null
    const representedPartiesChanged =
      data.fullName !== profile.fullName ||
      nextAgentName !== profile.agentName ||
      nextAgentRelationship !== profile.agentRelationship
    const nextAuthorityConfirmedAt =
      nextAgentName && data.confirmAuthority && !representedPartiesChanged
        ? (profile.authorityConfirmedAt ?? DateTime.utc())
        : null

    profile.merge({
      slug,
      fullName: data.fullName,
      aliasesJson: splitListToJson(data.aliasesText),
      emailsJson: splitListToJson(data.emailsText),
      ukCity: data.ukCity ?? null,
      ukPostcode: data.ukPostcode ?? null,
      ieCity: data.ieCity ?? null,
      ieEircode: data.ieEircode ?? null,
      jurisdiction: data.jurisdiction,
      disclosureLevel: data.disclosureLevel ?? profile.disclosureLevel,
      agentName: nextAgentName,
      agentRelationship: nextAgentRelationship,
      authorityConfirmedAt: nextAuthorityConfirmedAt,
      fromEmail: data.fromEmail ?? null,
      replyToEmail: data.replyToEmail ?? null,
    })
    await profile.save()

    if (representedPartiesChanged && nextAgentName) {
      session.flash(
        'error',
        `Updated "${profile.fullName}", but cleared representative authority confirmation because the data subject, representative, or relationship changed. Please review and re-confirm authority before sending live emails.`
      )
      return response.redirect().toRoute('family_profiles.edit', { id: profile.id })
    }

    session.flash('notice', `Updated family profile "${profile.fullName}".`)
    return response.redirect().toRoute('brokers.index', {}, { qs: { profile: profile.slug } })
  }

  /** Deletes a family profile and its tracked erasure history. */
  async destroy({ auth, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const { params } = await request.validateUsing(familyProfileParamsValidator)
    const profile = await FamilyProfile.query()
      .where('id', params.id)
      .where('user_id', user.id)
      .firstOrFail()

    await profile.delete()
    session.flash('notice', `Removed family profile "${profile.fullName}".`)
    return response.redirect().toRoute('family_profiles.index')
  }
}
