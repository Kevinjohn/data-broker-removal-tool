import { ReplyParserService } from '#services/reply_parser_service'
import { test } from '@japa/runner'

test.group('Reply parser service', () => {
  test('strips quoted outbound text and rejects false-positive deletion phrasing', ({ assert }) => {
    const parser = new ReplyParserService()

    const quotedReply = [
      'We have received your ticket #9912 and will review it.',
      '',
      'On Tue, Dec 15, 2026 at 10:00 AM Alex wrote:',
      '> If you do not hold any personal data relating to Alex Murphy, please confirm.',
    ].join('\n')
    assert.isNull(
      parser.classifyReply({ sender: 'dpo@broker.example', subject: 'Re: GDPR', body: quotedReply })
    )

    // Must not falsely mark confirmed_removed when data remains on file or ticket was removed
    assert.equal(
      parser.classifyReply({
        sender: 'dpo@broker.example',
        subject: 'Update',
        body: 'Your verification email has been deleted, your data remains on file.',
      }),
      'refused'
    )
    assert.isNull(
      parser.classifyReply({
        sender: 'dpo@broker.example',
        subject: 'Update',
        body: 'This email confirms only that your ticket has been removed from our queue.',
      })
    )
  })

  test('distinguishes deletion, suppression, no data found, verification, refusal, and bounces', ({
    assert,
  }) => {
    const parser = new ReplyParserService()

    assert.equal(
      parser.classifyReply({
        sender: 'privacy@broker.example',
        subject: 'Done',
        body: 'Your personal data has been deleted from our database.',
      }),
      'confirmed_removed'
    )
    assert.equal(
      parser.classifyReply({
        sender: 'privacy@broker.example',
        subject: 'Done',
        body: 'We have added you to our suppression list.',
      }),
      'suppressed'
    )
    assert.equal(
      parser.classifyReply({
        sender: 'privacy@broker.example',
        subject: 'Done',
        body: 'No records found for your email.',
      }),
      'no_data_found'
    )
    assert.equal(
      parser.classifyReply({
        sender: 'privacy@broker.example',
        subject: 'Action required',
        body: 'Please click the link below to verify your identity: https://privacy.broker.example/verify?token=abc.',
      }),
      'awaiting_verification'
    )
    assert.equal(
      parser.extractVerificationUrl(
        'Confirm: https://privacy.broker.example/verify?token=abc.\n\nOn Tue wrote:\n> https://ignored.example/verify'
      ),
      'https://privacy.broker.example/verify?token=abc'
    )
    assert.equal(
      parser.classifyReply({
        sender: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>',
        subject: 'Delivery Status Notification (Failure)',
        body: '550 5.1.1 User unknown',
      }),
      'bounced'
    )
  })
})
