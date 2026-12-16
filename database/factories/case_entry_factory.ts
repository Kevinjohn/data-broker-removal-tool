import CaseEntry from '#models/case_entry'
import factory from '@adonisjs/lucid/factories'
import { DateTime } from 'luxon'

export const CaseEntryFactory = factory
  .define(CaseEntry, () => {
    return {
      entryType: 'outbound_email',
      refId: 'BE-20260115-BROKER-1234',
      messageId: '',
      channel: 'email',
      recipientOrSender: 'privacy@broker.example',
      subject: 'GDPR Request',
      bodySnippet: 'initial request',
      disclosedFieldsJson: '[]',
      suggestedStatus: null,
      verificationUrl: '',
      occurredAt: DateTime.utc(),
      reviewedAt: DateTime.utc(),
      alertedAt: null,
    }
  })
  .build()
