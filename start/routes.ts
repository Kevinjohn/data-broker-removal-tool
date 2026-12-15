import { middleware } from '#start/kernel'
import { loginThrottle } from '#start/limiter'
import { controllers } from '#generated/controllers'
import router from '@adonisjs/core/services/router'

router.on('/').render('pages/home').as('home')

router
  .group(() => {
    router.get('login', [controllers.Session, 'create'])
    router.post('login', [controllers.Session, 'store']).use(loginThrottle)
  })
  .use(middleware.guest())

router
  .group(() => {
    router.on('/dashboard').redirect('monthly_wizard.index').as('dashboard')
    router.get('/monthly', [controllers.MonthlyWizard, 'index'])

    router
      .resource('brokers', controllers.Brokers)
      .only(['index', 'show', 'update'])
      .where('id', router.matchers.number())

    router
      .resource('family-profiles', controllers.FamilyProfiles)
      .where('id', router.matchers.number())

    router.post('/broker-cases', [controllers.BrokerCases, 'store'])
    router.post('/batch-runs', [controllers.BatchRuns, 'store'])
    router.post('/reply-scans', [controllers.ReplyScans, 'store'])

    router.get('/setup', [controllers.SystemChecks, 'index'])
    router.post('/setup', [controllers.SystemChecks, 'store'])

    router.post('logout', [controllers.Session, 'destroy'])
  })
  .use(middleware.auth())
