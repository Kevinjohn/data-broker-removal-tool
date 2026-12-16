import { BatchRunFactory } from '#database/factories/batch_run_factory'
import { FamilyProfileFactory } from '#database/factories/family_profile_factory'
import { UserFactory } from '#database/factories/user_factory'
import testUtils from '@adonisjs/core/services/test_utils'
import { test } from '@japa/runner'

test.group('HTTP security, rendering, and tenancy', (group) => {
  group.each.setup(() => testUtils.db().wrapInGlobalTransaction())

  test('disables public signup and enforces cross-user profile tenancy', async ({ client }) => {
    const signup = await client.get('/signup')
    signup.assertStatus(404)

    const owner = await UserFactory.merge({
      fullName: 'Owner User',
      email: 'owner@example.com',
    }).create()
    const intruder = await UserFactory.merge({
      fullName: 'Other User',
      email: 'other@example.com',
    }).create()
    const profile = await FamilyProfileFactory.merge({
      userId: owner.id,
      slug: 'private-mum',
      fullName: "Mary O'Brien",
      emailsJson: JSON.stringify(['mum@example.com']),
    }).create()

    const forbidden = await client
      .visit('family_profiles.show', { id: profile.id })
      .loginAs(intruder)
    forbidden.assertStatus(404)

    const unknownProfile = await client
      .visit('brokers.index')
      .qs({ profile: 'nonexistent-slug' })
      .loginAs(owner)
    unknownProfile.assertStatus(404)
  })

  test('renders broker dashboard with batch output and profile forms cleanly for apostrophe surnames', async ({
    client,
    assert,
  }) => {
    const user = await UserFactory.merge({
      fullName: "Kevin O'Brien",
      email: 'kevin.obrien@example.com',
    }).create()
    const profile = await FamilyProfileFactory.merge({
      userId: user.id,
      slug: 'obrien',
      fullName: "Mary O'Brien",
      emailsJson: JSON.stringify(['mary@example.com']),
    }).create()

    await BatchRunFactory.merge({
      familyProfileId: profile.id,
      summaryJson: JSON.stringify([
        {
          brokerSlug: 'acxiom-uk',
          brokerName: 'Acxiom UK',
          recipient: 'ukprivacy@acxiom.com',
          subject: 'GDPR',
          refId: 'BE-20261215-ACXIOM-1234',
          disclosedFields: ['full_name', 'primary_email'],
          kind: 'would_send',
          detail: 'initial',
        },
      ]),
    }).create()

    const dashboard = await client.visit('brokers.index').qs({ profile: 'obrien' }).loginAs(user)
    dashboard.assertStatus(200)
    assert.include(dashboard.text(), 'Acxiom UK')
    assert.include(dashboard.text(), 'Full name, Primary email')

    const monthly = await client
      .visit('monthly_wizard.index')
      .qs({ profile: 'obrien' })
      .loginAs(user)
    monthly.assertStatus(200)
    assert.include(monthly.text(), 'Last Friday Monthly Routine')
    assert.include(monthly.text(), 'Step 1')
    assert.include(monthly.text(), 'Step 2')
    assert.include(monthly.text(), 'Step 3')

    const profilesPage = await client.visit('family_profiles.index').loginAs(user)
    profilesPage.assertStatus(200)
    assert.include(profilesPage.text(), `/family-profiles/${profile.id}`)

    const editPage = await client.visit('family_profiles.edit', { id: profile.id }).loginAs(user)
    editPage.assertStatus(200)
    assert.include(editPage.text(), `/family-profiles/${profile.id}`)
  })
})
