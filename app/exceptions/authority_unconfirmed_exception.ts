import { Exception } from '@adonisjs/core/exceptions'

/** Raised when live sending is attempted on behalf of a family member without confirmed authority. */
export default class AuthorityUnconfirmedException extends Exception {
  static status = 422
  static code = 'E_AUTHORITY_UNCONFIRMED'
  static message =
    'Confirm signed Letter of Authority or parental responsibility before sending live requests on behalf of this person'
}
