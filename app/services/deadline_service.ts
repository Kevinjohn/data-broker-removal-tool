import type { DateTime } from 'luxon'

/** Calculates statutory GDPR one-calendar-month deadlines per ICO and EU Regulation 1182/71 rules. */
export class DeadlineService {
  /**
   * Computes the statutory one-calendar-month response deadline from a receipt date.
   *
   * Month-end dates clamp to the last day of the following month (e.g. Jan 31 -> Feb 28/29),
   * and deadlines falling on a Saturday or Sunday roll forward to the next Monday.
   */
  computeStatutoryDueDate(receivedAt: DateTime, extensionMonths: number = 0): DateTime {
    const totalMonths = 1 + Math.max(0, Math.min(2, extensionMonths))
    let due = receivedAt.toUTC().plus({ months: totalMonths })
    // Luxon weekday: 6 = Saturday, 7 = Sunday.
    if (due.weekday === 6) {
      due = due.plus({ days: 2 })
    } else if (due.weekday === 7) {
      due = due.plus({ days: 1 })
    }
    return due
  }
}
