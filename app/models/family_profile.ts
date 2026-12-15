import { FamilyProfileSchema } from '#database/schema'
import CorruptProfileIdentityException from '#exceptions/corrupt_profile_identity_exception'
import BatchRun from '#models/batch_run'
import BrokerCase from '#models/broker_case'
import User from '#models/user'
import encryption from '@adonisjs/core/services/encryption'
import { belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'

function encryptString(value: string): string {
  return encryption.encrypt(value)
}

function decryptString(value: string): string {
  if (!value) {
    return value
  }
  const decrypted = encryption.decrypt<string>(value)
  if (decrypted === null) {
    throw new CorruptProfileIdentityException(
      'Unable to decrypt stored family profile identity data. Verify APP_KEY matches the key used to encrypt the database.'
    )
  }
  return decrypted
}

function encryptNullable(value: string | null): string | null {
  if (!value) {
    return value
  }
  return encryption.encrypt(value)
}

function decryptNullable(value: string | null): string | null {
  if (!value) {
    return value
  }
  const decrypted = encryption.decrypt<string>(value)
  if (decrypted === null) {
    throw new CorruptProfileIdentityException(
      'Unable to decrypt stored family profile location data. Verify APP_KEY matches the key used to encrypt the database.'
    )
  }
  return decrypted
}

export type DisclosureLevel = 'minimal' | 'standard' | 'full'
export type Jurisdiction = 'both' | 'uk' | 'eu'

/** A household member whose personal data is encrypted at rest and removed from data brokers. */
export default class FamilyProfile extends FamilyProfileSchema {
  @column()
  declare jurisdiction: Jurisdiction

  @column()
  declare disclosureLevel: DisclosureLevel

  @column({ prepare: encryptString, consume: decryptString })
  declare aliasesJson: string

  @column({ prepare: encryptString, consume: decryptString })
  declare emailsJson: string

  @column({ prepare: encryptNullable, consume: decryptNullable })
  declare ukPostcode: string | null

  @column({ prepare: encryptNullable, consume: decryptNullable })
  declare ieEircode: string | null

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  @hasMany(() => BrokerCase)
  declare brokerCases: HasMany<typeof BrokerCase>

  @hasMany(() => BatchRun)
  declare batchRuns: HasMany<typeof BatchRun>

  /** Parses the decrypted aliases JSON, throwing on corrupted identity data. */
  get aliases(): string[] {
    return this.#parseIdentityList(this.aliasesJson)
  }

  /** Parses the decrypted email addresses JSON, throwing on corrupted identity data. */
  get emails(): string[] {
    return this.#parseIdentityList(this.emailsJson)
  }

  /** Returns whether this profile is acting through an authorised representative. */
  get isRepresented(): boolean {
    return Boolean(this.agentName && this.agentName.trim().length > 0)
  }

  /** Returns whether live sending is legally permitted for this profile. */
  get canSendLive(): boolean {
    return !this.isRepresented || this.authorityConfirmedAt !== null
  }

  /** Builds staged location lines based on disclosureLevel ('minimal' omits all location data). */
  buildDisclosedLocationLines(): { lines: string[]; fields: string[] } {
    if (this.disclosureLevel === 'minimal') {
      return { lines: [], fields: [] }
    }

    const includePostalCode = this.disclosureLevel === 'full'
    const lines: string[] = []
    const fields: string[] = []

    if (this.jurisdiction === 'uk' || this.jurisdiction === 'both') {
      const parts = [
        this.ukCity,
        includePostalCode ? this.ukPostcode : null,
        'United Kingdom',
      ].filter(Boolean)
      if (parts.length > 1) {
        lines.push(`UK Location: ${parts.join(', ')}`)
        fields.push(includePostalCode && this.ukPostcode ? 'uk_city_postcode' : 'uk_city')
      }
    }

    if (this.jurisdiction === 'eu' || this.jurisdiction === 'both') {
      const parts = [this.ieCity, includePostalCode ? this.ieEircode : null, 'Ireland'].filter(
        Boolean
      )
      if (parts.length > 1) {
        lines.push(`EU/Ireland Location: ${parts.join(', ')}`)
        fields.push(includePostalCode && this.ieEircode ? 'ie_city_eircode' : 'ie_city')
      }
    }

    return { lines, fields }
  }

  #parseIdentityList(raw: string): string[] {
    try {
      const parsed: unknown = JSON.parse(raw || '[]')
      if (!Array.isArray(parsed)) {
        throw new CorruptProfileIdentityException()
      }
      return parsed.map((item) => String(item).trim()).filter(Boolean)
    } catch (err) {
      if (err instanceof CorruptProfileIdentityException) {
        throw err
      }
      // Surface corrupted identity JSON rather than silently sending empty or wrong identifiers.
      throw new CorruptProfileIdentityException('Stored family profile identity JSON is invalid', {
        cause: err,
      })
    }
  }
}
