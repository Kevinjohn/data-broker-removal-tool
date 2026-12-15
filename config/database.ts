import env from '#start/env'
import app from '@adonisjs/core/services/app'
import { defineConfig } from '@adonisjs/lucid'

interface BetterSqliteConnection {
  pragma(source: string): unknown
}

/**
 * Resolve the SQLite file path.
 * Never honor deployment ERASER_DB_PATH during tests so `testUtils.db().migrate()` cannot touch live data.
 */
export function resolveSqliteFilename(inTest: boolean, dbPath: string | undefined, dbFile: string) {
  if (inTest) {
    return app.tmpPath(dbFile || 'test.sqlite3')
  }
  return dbPath || app.tmpPath(dbFile)
}

const sqliteFilename = resolveSqliteFilename(
  app.inTest,
  env.get('ERASER_DB_PATH'),
  env.get('DB_DATABASE')
)

const dbConfig = defineConfig({
  connection: 'sqlite',
  prettyPrintDebugQueries: true,

  connections: {
    sqlite: {
      client: 'better-sqlite3',
      connection: {
        filename: sqliteFilename,
      },
      pool: {
        afterCreate(conn: BetterSqliteConnection, done: (err?: Error | null) => void) {
          try {
            conn.pragma('journal_mode = WAL')
            conn.pragma('busy_timeout = 5000')
            conn.pragma('foreign_keys = ON')
            conn.pragma('synchronous = NORMAL')
            done(null)
          } catch (error) {
            done(error instanceof Error ? error : new Error(String(error)))
          }
        },
      },
      useNullAsDefault: true,
      migrations: {
        naturalSort: true,
        paths: ['database/migrations'],
        disableRollbacksInProduction: true,
      },
      schemaGeneration: {
        enabled: true,
        rulesPaths: ['./database/schema_rules.js'],
      },
      debug: app.inDev,
    },
  },
})

export default dbConfig
