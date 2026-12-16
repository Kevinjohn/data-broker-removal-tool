import edge from 'edge.js'
import { addCollection, edgeIconify } from 'edge-iconify'
import lucideIcons from '@iconify-json/lucide/icons.json' with { type: 'json' }

const STATUS_LABELS: Record<string, string> = {
  not_started: 'Not started',
  queued: 'Queued',
  sent: 'Sent',
  delivery_unknown: 'Needs check',
  awaiting_verification: 'Verify needed',
  confirmed_removed: 'Removed',
  suppressed: 'Suppressed',
  no_data_found: 'No data found',
  manual_pending: 'Form pending',
  overdue: 'Overdue',
  bounced: 'Bounced',
  refused: 'Refused',
}

const STATUS_TONES: Record<string, string> = {
  confirmed_removed: 'ok',
  suppressed: 'ok',
  no_data_found: 'ok',
  sent: 'info',
  queued: 'info',
  awaiting_verification: 'warn',
  manual_pending: 'warn',
  delivery_unknown: 'warn',
  overdue: 'err',
  bounced: 'err',
  refused: 'err',
}

const FIELD_LABELS: Record<string, string> = {
  full_name: 'Full name',
  primary_email: 'Primary email',
  all_emails: 'All emails',
  aliases: 'Previous names',
  uk_city: 'UK city',
  uk_city_postcode: 'UK city & postcode',
  ie_city: 'Irish city',
  ie_city_eircode: 'Irish city & Eircode',
}

const DISCLOSURE_LABELS: Record<string, string> = {
  minimal: 'Minimal',
  standard: 'Standard',
  full: 'Full',
}

edge.use(edgeIconify)
addCollection(lucideIcons)

edge.global('statusLabel', (status: string) => STATUS_LABELS[status] ?? status)
edge.global('statusTone', (status: string) => STATUS_TONES[status] ?? 'muted')
edge.global('fieldLabel', (field: string) => FIELD_LABELS[field] ?? field)
edge.global('disclosureLabel', (level: string) => DISCLOSURE_LABELS[level] ?? level)
