import limiter from '@adonisjs/limiter/services/main'

export const loginThrottle = limiter.define('login', (ctx) => {
  const email = String(ctx.request.input('email', '')).trim().toLowerCase()
  return limiter
    .allowRequests(5)
    .every('15 minutes')
    .usingKey(`login_${ctx.request.ip()}_${email}`)
    .blockFor('15 minutes')
})
