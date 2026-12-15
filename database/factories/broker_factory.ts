import Broker from '#models/broker'
import factory from '@adonisjs/lucid/factories'

export const BrokerFactory = factory
  .define(Broker, ({ faker }) => {
    const slug = `broker-${faker.string.alphanumeric(8).toLowerCase()}`
    return {
      slug,
      name: `${faker.company.name()} Data`,
      category: 'marketing_broker',
      region: 'uk',
      method: 'email',
      tier: 'core',
      difficulty: 'easy',
      isActive: true,
      bounceCount: 0,
      needsRegistryUpdate: false,
      privacyEmail: `privacy@${slug}.example`,
      optOutUrl: '',
      recheckDays: 90,
      notes: '',
    }
  })
  .build()
