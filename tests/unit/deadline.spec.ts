import { DeadlineService } from '#services/deadline_service'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'

test.group('Deadline service', () => {
  test('clamps month-end dates and rolls weekend deadlines to Monday', ({ assert }) => {
    const deadlines = new DeadlineService()

    // 2026-01-31 + 1 calendar month = 2026-02-28 (Saturday) -> rolls to Monday 2026-03-02
    const janEnd = deadlines.computeStatutoryDueDate(DateTime.utc(2026, 1, 31, 10, 0))
    assert.equal(janEnd.toISODate(), '2026-03-02')

    // 2026-03-10 + 1 calendar month = 2026-04-10 (Friday)
    const weekday = deadlines.computeStatutoryDueDate(DateTime.utc(2026, 3, 10, 10, 0))
    assert.equal(weekday.toISODate(), '2026-04-10')

    // 2-month statutory extension
    const extended = deadlines.computeStatutoryDueDate(DateTime.utc(2026, 3, 10, 10, 0), 2)
    assert.equal(extended.toISODate(), '2026-06-10')
  })
})
