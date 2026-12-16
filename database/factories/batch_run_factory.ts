import BatchRun from '#models/batch_run'
import factory from '@adonisjs/lucid/factories'

export const BatchRunFactory = factory
  .define(BatchRun, () => {
    return {
      tier: 'core' as const,
      status: 'completed' as const,
      dryRun: true,
      limitCount: 1,
      selectedBrokerIdsJson: '[]',
      summaryJson: '[]',
    }
  })
  .build()
