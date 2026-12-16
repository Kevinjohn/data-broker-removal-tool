import { CaseEntrySchema } from '#database/schema'
import BrokerCase from '#models/broker_case'
import { belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'

/** Immutable correspondence or lifecycle entry attached to a BrokerCase. */
export default class CaseEntry extends CaseEntrySchema {
  @belongsTo(() => BrokerCase)
  declare brokerCase: BelongsTo<typeof BrokerCase>
}
