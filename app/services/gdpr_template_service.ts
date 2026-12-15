import type Broker from '#models/broker'
import type BrokerCase from '#models/broker_case'
import type CaseEntry from '#models/case_entry'
import type FamilyProfile from '#models/family_profile'
import { DateTime } from 'luxon'

/** Rendered outbound GDPR email with the exact list of disclosed identity fields. */
export interface RenderedGdprEmail {
  recipient: string
  subject: string
  body: string
  refId: string
  disclosedFields: string[]
}

/** Options for rendering an overdue GDPR follow-up email. */
export interface FollowupTemplateOptions {
  profile: FamilyProfile
  broker: Broker
  refId: string
  previousRef: string
  originalSentDate: string
}

/** Generates staged-disclosure UK/EU GDPR requests, complaint packs, and Letters of Authority. */
export class GdprTemplateService {
  /** Builds the initial GDPR Article 21(2), Article 17, and Article 19 request using staged disclosure. */
  buildInitialRequest(profile: FamilyProfile, broker: Broker, refId: string): RenderedGdprEmail {
    const { legalBasis, regulator } = this.#resolveJurisdiction(profile, broker)
    const { note: repNote, signature } = this.#buildRepresentation(profile)
    const extraterritorial = this.#buildExtraterritorialClause(profile, broker)
    const { block: identityBlock, fields: disclosedFields } =
      this.#buildStagedIdentityBlock(profile)

    const subject = `Data Protection Request (Objection & Erasure) [REF:${refId}]`
    const body = [
      `Dear Data Protection Officer / Privacy Team at ${broker.name},`,
      '',
      `I am writing to exercise data protection rights under ${legalBasis}.`,
      repNote,
      extraterritorial,
      'Specifically, please action the following:',
      `1. Direct Marketing & Profiling Objection (Article 21(2)): Immediately stop processing, profiling, selling, or sharing personal data relating to ${profile.fullName} for direct marketing, advertising, people-search, or lead-generation purposes.`,
      `2. Right to Erasure (Article 17): Where no overriding legal obligation or exemption applies, erase personal data you hold relating to ${profile.fullName}. If you retain any data under an exemption (for example, statutory credit or fraud prevention), please specify the category and lawful basis.`,
      '3. Suppression: Retain only the minimum suppression identifier needed to prevent future re-acquisition or re-listing.',
      '4. Downstream Notification (Article 19): Where erasure applies and notification is not impossible or disproportionate, notify recipients to whom the data was disclosed.',
      '',
      'Minimal identifying details provided for initial matching:',
      identityBlock,
      '',
      'Please note:',
      '- Under Article 12(3), please confirm in writing within one calendar month what action has been taken, or confirm if you hold no records matching these details.',
      `- Please quote [REF:${refId}] in your reply.`,
      '- Do not retain the details in this email for any purpose other than fulfilling and logging this request. If you reasonably require identity confirmation under Article 12(6), please specify the minimum details needed.',
      '',
      `If no substantive response is received within the statutory period, I reserve the right to raise the matter with ${regulator}.`,
      '',
      'Yours faithfully,',
      signature,
    ]
      .filter((part) => part !== null)
      .join('\n')

    return {
      recipient: broker.privacyEmail,
      subject,
      body: `${body.trim()}\n`,
      refId,
      disclosedFields,
    }
  }

  /** Builds a single polite follow-up reminder once a request has passed its calendar-month deadline. */
  buildFollowupRequest(options: FollowupTemplateOptions): RenderedGdprEmail {
    const { profile, broker, refId, previousRef, originalSentDate } = options
    const { legalBasis, regulator } = this.#resolveJurisdiction(profile, broker)
    const { note: repNote, signature } = this.#buildRepresentation(profile)
    const { block: identityBlock, fields: disclosedFields } =
      this.#buildStagedIdentityBlock(profile)

    const subject = `Follow-Up on Data Protection Request (Original Ref: ${previousRef}) [REF:${refId}]`
    const body = [
      `Dear Data Protection Officer / Privacy Team at ${broker.name},`,
      '',
      `On ${originalSentDate}, a data protection request (Reference: ${previousRef}) was submitted under ${legalBasis} regarding ${profile.fullName}.`,
      repNote,
      'More than one calendar month has passed without a substantive written response confirming the outcome.',
      '',
      'Please reply within 7 calendar days confirming whether personal data relating to the details below has been erased or suppressed, or explaining any lawful basis for retention:',
      identityBlock,
      '',
      `Please quote [REF:${refId}] in your reply. If no substantive response is received, I may submit a formal complaint with the correspondence record to ${regulator}.`,
      '',
      'Yours faithfully,',
      signature,
    ]
      .filter((part) => part !== null)
      .join('\n')

    return {
      recipient: broker.privacyEmail,
      subject,
      body: `${body.trim()}\n`,
      refId,
      disclosedFields,
    }
  }

  /** Builds a factual chronology and regulator complaint draft from delivered case entries. */
  buildRegulatorComplaint(
    profile: FamilyProfile,
    broker: Broker,
    brokerCase: BrokerCase | null,
    entries: CaseEntry[],
    now: DateTime = DateTime.utc()
  ): string {
    const today = now.toISODate() ?? ''
    const effective = brokerCase ? brokerCase.effectiveStatus(now) : 'not_started'
    const hasOverdueOrRefused = effective === 'overdue' || effective === 'refused'

    // Exclude unsent pre-delivery attempts and failed transport attempts from regulator claims.
    const deliverableEntries = entries.filter(
      (entry) => entry.entryType !== 'outbound_attempt' && entry.entryType !== 'outbound_failed'
    )

    const timeline =
      deliverableEntries.length === 0
        ? '- No requests or replies have been recorded for this organisation yet.'
        : deliverableEntries
            .map((entry) => {
              const date = entry.occurredAt.toISODate() ?? ''
              const refNote = entry.refId ? ` (Ref: ${entry.refId})` : ''
              const snippetNote = entry.bodySnippet ? ` — ${entry.bodySnippet.slice(0, 180)}` : ''
              return `- ${date}: ${entry.entryType.toUpperCase()} via ${entry.channel}${refNote}${snippetNote}`
            })
            .join('\n')

    const statusBanner = hasOverdueOrRefused
      ? 'STATUS: ELIGIBLE FOR REGULATOR ESCALATION (review full original emails before filing).'
      : 'STATUS: NOT READY TO FILE — no overdue or refused statutory request is recorded yet.'

    const { block: identityBlock } = this.#buildStagedIdentityBlock(profile)
    const repLine = profile.agentName
      ? `\nREPRESENTATIVE: ${profile.agentName} (${profile.agentRelationship ?? 'Authorised Representative'})\n`
      : ''

    return `========================================================================
CORRESPONDENCE CHRONOLOGY & REGULATOR DRAFT (GENERATED ${today})
${statusBanner}
========================================================================

REGULATOR PORTALS:
- UK ICO (UK GDPR / DPA 2018): https://ico.org.uk/make-a-complaint/data-protection-complaints/
- Irish DPC (EU GDPR):         https://forms.dataprotection.ie/contact
  (Note: attach complete original emails with full headers and dates from your dedicated mailbox.)

DATA SUBJECT DETAILS (DISCLOSED AT LEVEL: ${profile.disclosureLevel.toUpperCase()}):
${identityBlock}${repLine}

ORGANISATION:
- Name: ${broker.name}
- Category: ${broker.category}
- Privacy / DPO Email: ${broker.privacyEmail || 'N/A'}
- Opt-Out / Privacy URL: ${broker.optOutUrl || 'N/A'}
- Current Case Status: ${effective}

CORRESPONDENCE CHRONOLOGY:
${timeline}
========================================================================
`
  }

  /** Builds a printable one-page UK/EU GDPR Letter of Authority for an adult family member. */
  buildLetterOfAuthority(profile: FamilyProfile): string {
    const today = DateTime.utc().toISODate() ?? ''
    const agentName = profile.agentName ?? '[REPRESENTATIVE FULL NAME]'
    const relationship = profile.agentRelationship ?? 'Authorised Representative / Family Member'
    const { block: identityBlock } = this.#buildStagedIdentityBlock(profile)

    return `========================================================================
GDPR LETTER OF AUTHORITY — DATA PROTECTION REQUESTS
========================================================================

Date: ${today}

To Whom It May Concern (Data Protection Officer / Privacy Team),

I, ${profile.fullName}, hereby authorise ${agentName} (${relationship}) to act on my
behalf to submit, follow up on, and verify data protection requests under the UK GDPR /
Data Protection Act 2018, the EU GDPR (Regulation (EU) 2016/679), and applicable voluntary
or statutory opt-out schemes.

DATA SUBJECT DETAILS:
${identityBlock}

This authority remains valid until revoked in writing by me.

Signed (Data Subject): _______________________________   Date: _______________
Printed Name:          ${profile.fullName}

Signed (Representative): _____________________________   Date: _______________
Printed Name:            ${agentName}
========================================================================
`
  }

  #resolveJurisdiction(
    profile: FamilyProfile,
    broker: Broker
  ): { legalBasis: string; regulator: string } {
    if (profile.jurisdiction === 'uk') {
      return {
        legalBasis:
          'the UK General Data Protection Regulation (UK GDPR) and the Data Protection Act 2018',
        regulator: "the UK Information Commissioner's Office (ICO)",
      }
    }
    if (profile.jurisdiction === 'eu') {
      return {
        legalBasis: 'the EU General Data Protection Regulation (Regulation (EU) 2016/679)',
        regulator: 'the Irish Data Protection Commission (DPC)',
      }
    }
    if (broker.region === 'uk') {
      return {
        legalBasis:
          'the UK General Data Protection Regulation (UK GDPR) and Data Protection Act 2018',
        regulator: "the UK Information Commissioner's Office (ICO)",
      }
    }
    return {
      legalBasis:
        'the EU General Data Protection Regulation (Regulation (EU) 2016/679) and/or the UK General Data Protection Regulation (UK GDPR)',
      regulator:
        "the Irish Data Protection Commission (DPC) and/or the UK Information Commissioner's Office (ICO)",
    }
  }

  #buildExtraterritorialClause(profile: FamilyProfile, broker: Broker): string | null {
    if (broker.region !== 'us' && broker.region !== 'global') {
      return null
    }
    const regime =
      profile.jurisdiction === 'uk'
        ? 'UK GDPR Article 3(2)'
        : profile.jurisdiction === 'eu'
          ? 'EU GDPR Article 3(2)'
          : 'EU GDPR and UK GDPR Article 3(2)'
    return `\nWhere your processing involves offering services to or monitoring the behaviour of individuals in the relevant territory, ${regime} applies regardless of establishment. Even if you consider those provisions inapplicable, please honour this as a voluntary deletion and global suppression request.\n`
  }

  #buildRepresentation(profile: FamilyProfile): { note: string | null; signature: string } {
    if (!profile.agentName) {
      return { note: null, signature: profile.fullName }
    }
    const relationship = profile.agentRelationship ?? 'Authorised Representative'
    return {
      note: `\nNote on Authority: I (${profile.agentName}) am submitting this request on behalf of ${profile.fullName} as their ${relationship}. Signed authority (or parental responsibility evidence where applicable) can be provided upon reasonable request.\n`,
      signature: `${profile.agentName} (on behalf of ${profile.fullName} — ${relationship})`,
    }
  }

  #buildStagedIdentityBlock(profile: FamilyProfile): { block: string; fields: string[] } {
    const lines = [`- Full Name: ${profile.fullName}`]
    const fields = ['full_name']

    const emails = profile.emails
    if (emails.length > 0) {
      const discloseAllEmails =
        profile.disclosureLevel === 'standard' || profile.disclosureLevel === 'full'
      const disclosedEmails = discloseAllEmails ? emails : [emails[0]]
      lines.push(`- Email Address(es): ${disclosedEmails.join(', ')}`)
      fields.push(discloseAllEmails ? 'all_emails' : 'primary_email')
    }

    if (profile.disclosureLevel === 'full' && profile.aliases.length > 0) {
      lines.push(`- Previous / Alternative Names: ${profile.aliases.join(', ')}`)
      fields.push('aliases')
    }

    const location = profile.buildDisclosedLocationLines()
    for (const line of location.lines) {
      lines.push(`- ${line}`)
    }
    fields.push(...location.fields)

    return { block: lines.join('\n'), fields }
  }
}
