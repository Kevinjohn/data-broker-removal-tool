const REF_PATTERN = /\[REF:(BE-\d{8}-[A-Z0-9]+-[A-Z0-9]+)\]/gi
const HTTPS_URL_PATTERN = /https:\/\/[^\s<>"'()[\]]+/gi
const HTML_HREF_PATTERN = /href\s*=\s*["'](https:\/\/[^"']+)["']/gi

const QUOTE_CUTOFF_PATTERNS = [
  /^on .+wrote:\s*$/i,
  /^-{2,}\s*original message\s*-{2,}/i,
  /^_{5,}\s*$/,
  /^from:\s+.+$/i,
]

const BOUNCE_SENDERS = ['mailer-daemon', 'postmaster@', 'mail-daemon']
const DELAY_PHRASES = [
  'delivery status notification (delay)',
  'delivery is delayed',
  'temporarily delayed',
  'will keep trying',
  '4.4.1',
  '4.4.2',
]
const BOUNCE_PHRASES = [
  'delivery status notification (failure)',
  'undelivered mail returned to sender',
  'address not found',
  '550 5.1.1',
  'user unknown',
  'mailbox unavailable',
  'permanent failure',
  'message not delivered',
]

const REFUSAL_PHRASES = [
  'cannot fulfill your request',
  'unable to fulfill your request',
  'request has been refused',
  'request has been denied',
  'declined your request',
  'data remains on file',
]

const NO_DATA_PHRASES = [
  'we do not hold any personal data',
  'no records found',
  'no personal data found',
  'could not locate any records',
]

const SUPPRESSION_PHRASES = [
  'added to our suppression list',
  'added you to our suppression list',
  'added to our do-not-sell list',
  'opted out of marketing',
]

const DELETION_PHRASES = [
  'your personal data has been deleted',
  'your personal data has been erased',
  'your personal data has been removed',
  'your profile has been removed',
  'your record has been deleted',
  'erasure request is complete',
]

const VERIFICATION_PHRASES = [
  'verify your identity',
  'confirm your email',
  'verification link',
  'verification code',
  'click the link below',
  'proof of identity',
  'additional information to verify',
  'please use our web form',
  'submit your request via our portal',
]

const STRONG_VERIFY_HINTS = [
  'verify',
  'confirm',
  'token',
  'optout',
  'opt-out',
  'remove',
  'delete',
  'request',
  'portal',
  'dsar',
  'continue',
]

const LOW_PRIORITY_URL_PATTERNS = [
  /privacy[-_]?policy/i,
  /\/terms/i,
  /unsubscribe/i,
  /facebook\.com/i,
  /twitter\.com/i,
  /x\.com/i,
  /linkedin\.com/i,
  /instagram\.com/i,
]

/** Advisory classification suggested from an inbound broker reply or bounce. */
export type ReplyClassification =
  | 'bounced'
  | 'refused'
  | 'awaiting_verification'
  | 'confirmed_removed'
  | 'suppressed'
  | 'no_data_found'
  | null

/** Options for classifying an inbound broker reply. */
export interface ClassifyReplyOptions {
  sender: string
  subject: string
  body: string
}

/** Parses inbound broker replies, strips quoted history, and produces advisory classifications. */
export class ReplyParserService {
  /** Removes quoted original message text so our outbound prompt never false-triggers matches. */
  stripQuotedReply(body: string): string {
    const kept: string[] = []
    for (const line of body.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (trimmed.startsWith('>')) {
        continue
      }
      if (QUOTE_CUTOFF_PATTERNS.some((pattern) => pattern.test(trimmed))) {
        break
      }
      kept.push(line)
    }
    return kept.join('\n').trim()
  }

  /** Extracts all unique `[REF:BE-...]` tracking IDs from text in uppercase. */
  extractRefIds(text: string): string[] {
    const found = new Set<string>()
    for (const match of text.matchAll(REF_PATTERN)) {
      if (match[1]) {
        found.add(match[1].toUpperCase())
      }
    }
    return [...found]
  }

  /** Converts HTML-only replies into line-preserved plain text, removing style/script/blockquote noise. */
  htmlToText(html: string): string {
    return html
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '\n')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '\n')
      .replace(/<blockquote\b[^>]*>[\s\S]*?<\/blockquote>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }

  /** Extracts HTTPS `href` URLs from raw HTML before tags are stripped. */
  extractLinksFromHtml(html: string): string[] {
    const links = new Set<string>()
    for (const match of html.matchAll(HTML_HREF_PATTERN)) {
      if (match[1]) {
        links.add(match[1].replace(/&amp;/gi, '&'))
      }
    }
    return [...links]
  }

  /** Returns whether the message is a permanent bounce/DSN (excluding temporary delay notices). */
  isBounceMessage(options: ClassifyReplyOptions): boolean {
    const unquoted = this.stripQuotedReply(options.body)
    const combinedLower = `${options.subject}\n${unquoted}`.toLowerCase()
    if (DELAY_PHRASES.some((phrase) => combinedLower.includes(phrase))) {
      return false
    }
    const senderLower = options.sender.toLowerCase()
    if (BOUNCE_SENDERS.some((marker) => senderLower.includes(marker))) {
      return true
    }
    return BOUNCE_PHRASES.some((phrase) => combinedLower.includes(phrase))
  }

  /** Produces an advisory classification from unquoted reply text; never auto-confirms ambiguous text. */
  classifyReply(options: ClassifyReplyOptions): ReplyClassification {
    if (this.isBounceMessage(options)) {
      return 'bounced'
    }
    const unquoted = this.stripQuotedReply(options.body)
    const lower = `${options.subject}\n${unquoted}`.toLowerCase()

    if (REFUSAL_PHRASES.some((phrase) => lower.includes(phrase))) {
      return 'refused'
    }
    if (VERIFICATION_PHRASES.some((phrase) => lower.includes(phrase))) {
      return 'awaiting_verification'
    }
    if (NO_DATA_PHRASES.some((phrase) => lower.includes(phrase))) {
      return 'no_data_found'
    }
    if (SUPPRESSION_PHRASES.some((phrase) => lower.includes(phrase))) {
      return 'suppressed'
    }
    if (DELETION_PHRASES.some((phrase) => lower.includes(phrase))) {
      return 'confirmed_removed'
    }
    return null
  }

  /** Extracts the most likely HTTPS verification/confirmation link, deprioritizing footer policy URLs. */
  extractVerificationUrl(body: string, extraHtmlLinks: string[] = []): string {
    const unquoted = this.stripQuotedReply(body)
    const textUrls = [...unquoted.matchAll(HTTPS_URL_PATTERN)].map((match) =>
      match[0].replace(/[.,;:!?]+$/, '')
    )
    const candidates = [...new Set([...extraHtmlLinks, ...textUrls])]
    if (candidates.length === 0) {
      return ''
    }

    const nonFooter = candidates.filter(
      (url) => !LOW_PRIORITY_URL_PATTERNS.some((pattern) => pattern.test(url))
    )
    const pool = nonFooter.length > 0 ? nonFooter : candidates

    const strong = pool.find((url) =>
      STRONG_VERIFY_HINTS.some((hint) => url.toLowerCase().includes(hint))
    )
    return strong ?? pool[0]
  }
}
