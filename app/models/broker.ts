import { BrokerSchema } from '#database/schema'
import BrokerCase from '#models/broker_case'
import { hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'

/** A data broker or people-search organisation in the removal registry. */
export default class Broker extends BrokerSchema {
  @hasMany(() => BrokerCase)
  declare cases: HasMany<typeof BrokerCase>

  /** Returns whether this broker can receive automated email erasure requests. */
  get supportsEmail(): boolean {
    return (
      (this.method === 'email' || this.method === 'both') && this.privacyEmail.trim().length > 0
    )
  }

  /** Returns whether this broker provides a web opt-out form. */
  get supportsWebForm(): boolean {
    return (
      (this.method === 'web_form' || this.method === 'both') && this.optOutUrl.trim().length > 0
    )
  }
}
