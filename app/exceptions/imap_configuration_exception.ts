import { Exception } from '@adonisjs/core/exceptions'

/** Raised when an IMAP reply scan is triggered without IMAP credentials configured. */
export default class ImapConfigurationException extends Exception {
  static status = 400
  static code = 'E_IMAP_NOT_CONFIGURED'
  static message = 'IMAP host, username, and password must be configured in your environment'
}
