// Knex connection for the world database (Postgres when DB_URI is a postgres URL, else sqlite in the world
// folder). Dependency-free on purpose so plain Node scripts (scripts/world-config.mjs) can use it too.
import Knex from 'knex'
import path from 'node:path'

export function isPostgres(env = process.env) {
  return env.DB_URI?.startsWith('postgres://') || env.DB_URI?.startsWith('postgresql://') || false
}

export function createKnex({ worldDir, env = process.env }) {
  if (isPostgres(env)) {
    return Knex({
      client: 'pg',
      connection: env.DB_URI,
      pool: { min: 2, max: 10 },
      searchPath: [env.DB_SCHEMA || 'public'],
      useNullAsDefault: true,
    })
  }
  return Knex({
    client: 'better-sqlite3',
    connection: { filename: path.join(worldDir, '/db.sqlite') },
    useNullAsDefault: true,
  })
}
