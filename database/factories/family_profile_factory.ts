import FamilyProfile from '#models/family_profile'
import factory from '@adonisjs/lucid/factories'

export const FamilyProfileFactory = factory
  .define(FamilyProfile, ({ faker }) => {
    const slug = `${faker.word.noun()}-${faker.string.alphanumeric(6)}`.toLowerCase()
    return {
      slug,
      fullName: faker.person.fullName(),
      aliasesJson: '[]',
      emailsJson: JSON.stringify([faker.internet.email().toLowerCase()]),
      ukCity: null,
      ukPostcode: null,
      ieCity: null,
      ieEircode: null,
      jurisdiction: 'both' as const,
      disclosureLevel: 'minimal' as const,
      agentName: null,
      agentRelationship: null,
      authorityConfirmedAt: null,
      fromEmail: null,
      replyToEmail: null,
    }
  })
  .build()
