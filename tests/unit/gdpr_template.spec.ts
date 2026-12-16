import Broker from '#models/broker'
import FamilyProfile from '#models/family_profile'
import { GdprTemplateService } from '#services/gdpr_template_service'
import { test } from '@japa/runner'

test.group('GDPR template service', () => {
  test('omits postcode, Eircode, and aliases at minimal disclosure level', ({ assert }) => {
    const service = new GdprTemplateService()
    const profile = new FamilyProfile()
    profile.fill({
      slug: 'alex',
      fullName: 'Alex Murphy',
      emailsJson: JSON.stringify(['alex@example.com', 'old@example.com']),
      aliasesJson: JSON.stringify(['A. Murphy']),
      ukCity: 'Manchester',
      ukPostcode: 'M1 1AE',
      ieCity: 'Dublin',
      ieEircode: 'D02 X285',
      jurisdiction: 'uk',
      disclosureLevel: 'minimal',
      agentName: null,
      agentRelationship: null,
    })

    const usBroker = new Broker()
    usBroker.fill({
      slug: 'people-data-labs',
      name: 'People Data Labs (US)',
      category: 'marketing_broker',
      region: 'us',
      method: 'both',
      tier: 'core',
      difficulty: 'easy',
      isActive: true,
      privacyEmail: 'privacy@peopledatalabs.com',
      optOutUrl: 'https://www.peopledatalabs.com/opt-out-form',
      recheckDays: 90,
      notes: '',
    })

    const rendered = service.buildInitialRequest(profile, usBroker, 'BE-20261215-PDL-9A8B')
    assert.deepEqual(rendered.disclosedFields, ['full_name', 'primary_email'])
    assert.include(rendered.body, 'alex@example.com')
    assert.notInclude(rendered.body, 'old@example.com')
    assert.notInclude(rendered.body, 'D02 X285')
    assert.notInclude(rendered.body, 'M1 1AE')
    assert.notInclude(rendered.body, 'A. Murphy')
    // Jurisdiction=uk must not assert EU GDPR Article 3(2)
    assert.include(rendered.body, 'UK GDPR Article 3(2)')
    assert.notInclude(rendered.body, 'EU GDPR Article 3(2)')

    // Empty history must not allege a statutory breach
    const complaint = service.buildRegulatorComplaint(profile, usBroker, null, [])
    assert.include(complaint, 'NOT READY TO FILE')
  })

  test('includes postcode, Eircode, and representative details at full disclosure level', ({
    assert,
  }) => {
    const service = new GdprTemplateService()
    const profile = new FamilyProfile()
    profile.fill({
      slug: 'mum',
      fullName: "Mary O'Brien",
      emailsJson: JSON.stringify(['mum@example.com']),
      aliasesJson: JSON.stringify(['M. OBrien']),
      ukCity: 'London',
      ukPostcode: 'SW1A 1AA',
      ieCity: 'Dublin',
      ieEircode: 'D02 X285',
      jurisdiction: 'both',
      disclosureLevel: 'full',
      agentName: "Kevin O'Brien",
      agentRelationship: 'Authorised Representative',
    })

    const broker = new Broker()
    broker.fill({
      slug: 'acxiom-uk',
      name: 'Acxiom UK',
      category: 'marketing_broker',
      region: 'uk',
      method: 'email',
      tier: 'core',
      difficulty: 'easy',
      isActive: true,
      privacyEmail: 'ukprivacy@acxiom.com',
      optOutUrl: '',
      recheckDays: 90,
      notes: '',
    })

    const initial = service.buildInitialRequest(profile, broker, 'BE-20261215-ACXIOM-1111')
    assert.include(initial.body, 'SW1A 1AA')
    assert.include(initial.body, 'D02 X285')
    assert.include(initial.body, "Kevin O'Brien")

    const letter = service.buildLetterOfAuthority(profile)
    assert.include(letter, "Mary O'Brien")
    assert.include(letter, "Kevin O'Brien")
  })
})
