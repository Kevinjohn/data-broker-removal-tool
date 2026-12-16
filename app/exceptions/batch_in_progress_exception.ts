import { Exception } from '@adonisjs/core/exceptions'

/** Raised when a live erasure batch is already running for the requested family profile. */
export default class BatchInProgressException extends Exception {
  static status = 409
  static code = 'E_BATCH_IN_PROGRESS'
  static message = 'A live erasure batch is already running for this family profile'
}
