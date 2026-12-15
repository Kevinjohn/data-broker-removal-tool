import { ProcessedMessageSchema } from '#database/schema'

/** Deduplication log of inbound email Message-IDs already scanned from IMAP or webhooks. */
export default class ProcessedMessage extends ProcessedMessageSchema {}
