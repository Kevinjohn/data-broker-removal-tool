import { Exception } from '@adonisjs/core/exceptions'

/** Raised when stored profile identity JSON is corrupted and unsafe to use for outbound requests. */
export default class CorruptProfileIdentityException extends Exception {
  static status = 500
  static code = 'E_CORRUPT_PROFILE_IDENTITY'
  static message = 'Stored family profile identity data is corrupted and cannot be disclosed safely'
}
