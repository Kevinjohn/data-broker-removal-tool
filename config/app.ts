import env from '#start/env'
import { defineConfig } from '@adonisjs/core/http'

/**
 * The app URL can be used in various places where you want to create absolute
 * URLs to your application. For example, when sending emails, images should
 * use absolute URLs.
 */
export const appUrl = env.get('APP_URL')

/**
 * The configuration settings used by the HTTP server
 */
export const http = defineConfig({
  /**
   * Trust loopback reverse proxies (e.g. Nginx managed by Laravel Forge).
   */
  trustProxy: (address: string) =>
    address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1',

  /**
   * Generate a unique request ID for each incoming HTTP request.
   * Useful for request tracing and debugging in logs.
   */
  generateRequestId: true,

  /**
   * Allow method spoofing via _method query parameter or form field.
   * Enables using PUT, PATCH, DELETE methods in HTML forms by spoofing
   * through POST requests with _method field.
   */
  allowMethodSpoofing: true,

  /**
   * Enabling async local storage will let you access HTTP context
   * from anywhere inside your application.
   */
  useAsyncLocalStorage: false,

  router: {
    matcher: 'tree',
  },

  /**
   * Redirect configuration controls the behavior of
   * response.redirect().back() and query string forwarding.
   */
  redirect: {
    /**
     * Disabled by default so method-spoofed PUT/DELETE forms (`?_method=PUT`)
     * never leak `_method` onto `toRoute()` redirects. Controllers that want
     * to preserve Referer query params opt in via `redirect().withQs().back()`.
     */
    forwardQueryString: false,
  },

  /**
   * Manage cookies configuration. The settings for the session id cookie are
   * defined inside the "config/session.ts" file.
   */
  cookie: {
    /**
     * The domain for which the cookie is valid.
     * Empty string means the cookie is valid for the current domain only.
     */
    domain: '',

    /**
     * The path for which the cookie is valid.
     * The cookie is accessible for all routes when the value is '/'.
     */
    path: '/',

    /**
     * Maximum age of the cookie.
     * After this time, the cookie will expire.
     */
    maxAge: '2h',

    /**
     * When true, the cookie is only accessible via HTTP(S) and not
     * by client-side JavaScript, helping prevent XSS attacks.
     */
    httpOnly: true,

    /**
     * When true, the cookie is only sent over HTTPS connections.
     * Derived from APP_URL so plain-HTTP local Docker setups do not drop cookies.
     */
    secure: env.get('APP_URL').startsWith('https://'),

    /**
     * Controls when cookies are sent with cross-site requests.
     * This setting provides reasonable security while allowing some cross-site
     * usage (value: 'lax').
     */
    sameSite: 'lax',
  },
})
