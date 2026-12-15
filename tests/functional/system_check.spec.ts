import { UserFactory } from '#database/factories/user_factory'
import MailTestNotification from '#mails/mail_test_notification'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import { test } from '@japa/runner'

test.group('System check (/setup)', (group) => {
  group.each.setup(() => testUtils.db().wrapInGlobalTransaction())

  test('renders setup diagnostics and sends a test email to the signed-in operator', async ({
    client,
    assert,
  }) => {
    const user = await UserFactory.merge({
      fullName: 'Setup Operator',
      email: 'setup.operator@example.com',
    }).create()

    const unauth = await client.visit('system_checks.index').redirects(0)
    unauth.assertStatus(302)

    const page = await client.visit('system_checks.index').loginAs(user)
    page.assertStatus(200)
    assert.include(page.text(), 'Setup &amp; System Check')
    assert.include(page.text(), 'Send Test Email')

    using fake = mail.fake()

    const response = await client
      .visit('system_checks.store')
      .withCsrfToken()
      .loginAs(user)
      .form({ action: 'test_mail' })
      .redirects(0)

    response.assertStatus(302)
    fake.mails.assertSent(MailTestNotification, ({ message }) => {
      return message.hasTo('setup.operator@example.com')
    })
  })
})
