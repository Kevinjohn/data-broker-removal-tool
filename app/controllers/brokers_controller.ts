import eraserConfig from '#config/eraser'
import BatchRun from '#models/batch_run'
import Broker from '#models/broker'
import BrokerCase from '#models/broker_case'
import CaseEntry from '#models/case_entry'
import FamilyProfile from '#models/family_profile'
import { type BatchRunLine, ErasurePlannerService } from '#services/erasure_planner_service'
import { GdprTemplateService } from '#services/gdpr_template_service'
import {
  listBrokersQueryValidator,
  showBrokerValidator,
  updateBrokerValidator,
} from '#validators/broker'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'

const PAGE_SIZE = 25

/** Renders the paginated data broker compliance explorer, details, and bounce recovery actions. */
@inject()
export default class BrokersController {
  #planner: ErasurePlannerService
  #templates: GdprTemplateService

  constructor(planner: ErasurePlannerService, templates: GdprTemplateService) {
    this.#planner = planner
    this.#templates = templates
  }

  /** Renders the paginated, searchable broker table without mutating database state. */
  async index({ auth, request, response, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const filters = await request.validateUsing(listBrokersQueryValidator)
    const profiles = await FamilyProfile.query().where('user_id', user.id).orderBy('id', 'asc')

    const activeProfile = filters.profile
      ? (profiles.find((item) => item.slug === filters.profile) ?? null)
      : (profiles[0] ?? null)

    if (filters.profile && !activeProfile) {
      return response.notFound('Requested family profile was not found.')
    }

    const now = DateTime.utc()
    const allBrokers = await Broker.query().where('is_active', true).orderBy('id', 'asc')
    const casesByBrokerId = activeProfile
      ? await this.#planner.listCasesByBrokerId(activeProfile.id)
      : new Map<number, BrokerCase>()

    const stats = this.#planner.buildProfileStats(allBrokers, casesByBrokerId, now)

    const latestBatchRun = activeProfile
      ? await BatchRun.query()
          .where('family_profile_id', activeProfile.id)
          .orderBy('id', 'desc')
          .first()
      : null

    let latestBatchLines: BatchRunLine[] = []
    if (latestBatchRun) {
      try {
        const parsed: unknown = JSON.parse(latestBatchRun.summaryJson || '[]')
        if (Array.isArray(parsed)) {
          latestBatchLines = parsed as BatchRunLine[]
        }
      } catch {
        // Non-critical display summary degrades to empty array if truncated.
        latestBatchLines = []
      }
    }

    const search = (filters.q ?? '').toLowerCase()
    const enriched = allBrokers
      .map((broker) => {
        const brokerCase = casesByBrokerId.get(broker.id) ?? null
        const status = brokerCase ? brokerCase.effectiveStatus(now) : 'not_started'
        return { broker, latest: brokerCase, status }
      })
      .filter((row) => {
        if (
          search &&
          !row.broker.name.toLowerCase().includes(search) &&
          !row.broker.slug.includes(search) &&
          !row.broker.category.toLowerCase().includes(search)
        ) {
          return false
        }
        if (filters.region && row.broker.region !== filters.region) return false
        if (filters.category && row.broker.category !== filters.category) return false
        if (filters.tier && row.broker.tier !== filters.tier) return false
        if (filters.difficulty && row.broker.difficulty !== filters.difficulty) return false
        if (filters.status && row.status !== filters.status) return false
        return true
      })

    const totalFiltered = enriched.length
    const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE))
    const currentPage = Math.min(filters.page ?? 1, totalPages)
    const offset = (currentPage - 1) * PAGE_SIZE
    const rows = enriched.slice(offset, offset + PAGE_SIZE)

    const imapConfigured = Boolean(
      eraserConfig.imap.host && eraserConfig.imap.username && eraserConfig.imap.password
    )
    const dryRunLimit = Math.min(10, Math.max(1, eraserConfig.sending.maxBatchSize))

    return view.render('pages/brokers/index', {
      profiles,
      activeProfile,
      stats,
      rows,
      filters,
      latestBatchRun,
      latestBatchLines,
      imapConfigured,
      dryRunLimit,
      pagination: {
        currentPage,
        totalPages,
        totalFiltered,
        pageSize: PAGE_SIZE,
      },
    })
  }

  /** Renders the staged-disclosure GDPR preview and immutable correspondence chronology for one broker. */
  async show({ auth, request, response, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const data = await request.validateUsing(showBrokerValidator)
    const broker = await Broker.findOrFail(data.params.id)
    const profiles = await FamilyProfile.query().where('user_id', user.id).orderBy('id', 'asc')

    const activeProfile = data.profile
      ? (profiles.find((item) => item.slug === data.profile) ?? null)
      : (profiles[0] ?? null)

    if (data.profile && !activeProfile) {
      return response.notFound('Requested family profile was not found.')
    }

    const brokerCase = activeProfile
      ? await BrokerCase.query()
          .where('family_profile_id', activeProfile.id)
          .where('broker_id', broker.id)
          .first()
      : null

    const entries = brokerCase
      ? await CaseEntry.query()
          .where('broker_case_id', brokerCase.id)
          .orderBy('id', 'asc')
          .limit(200)
      : []

    const refId = this.#planner.buildRefId(broker.slug)
    const emailPreview = activeProfile
      ? this.#templates.buildInitialRequest(activeProfile, broker, refId)
      : null
    const complaintPack = activeProfile
      ? this.#templates.buildRegulatorComplaint(activeProfile, broker, brokerCase, entries)
      : null

    const currentStatus = brokerCase ? brokerCase.effectiveStatus(DateTime.utc()) : 'not_started'

    return view.render('pages/brokers/show', {
      broker,
      activeProfile,
      brokerCase,
      currentStatus,
      entries,
      emailPreview,
      complaintPack,
    })
  }

  /** Clears a broker's bounce pause after the operator verifies its privacy address. */
  async update({ request, response, session }: HttpContext) {
    const { params, resetBounce } = await request.validateUsing(updateBrokerValidator)
    const broker = await Broker.findOrFail(params.id)

    if (resetBounce) {
      broker.bounceCount = 0
      broker.needsRegistryUpdate = false
      await broker.save()
      session.flash('notice', `Re-enabled ${broker.name} and cleared its bounce pause.`)
    }

    return response.redirect().withQs().back()
  }
}
