import { createTable, datetimeType, sql, uuidType, type Kysely, type MigrationSet } from '@elvine-sk/platform-db'

/**
 * Temporary: confirmations ("votes") of the travel master data and the reviewers' comments. To remove the review,
 * add a migration here that drops `master_review_votes` and `master_review_comments`, then unregister the module.
 */
export const masterReviewMigrations: MigrationSet = {
  '202611300100_master-review_create': {
    async up(db: Kysely<any>) {
      await createTable(db, 'master_review_votes')
        .addColumn('id', uuidType, (c) => c.primaryKey().notNull())
        .addColumn('section', sql`varchar(40)`, (c) => c.notNull())
        .addColumn('user_id', uuidType, (c) => c.notNull())
        // SHA-256 of the section's data as the voter saw it: a vote counts only while the data still matches.
        .addColumn('data_hash', sql`char(64)`, (c) => c.notNull())
        .addColumn('created_at', datetimeType, (c) => c.notNull())
        .addUniqueConstraint('uq_master_review_votes', ['section', 'user_id', 'data_hash'])
        .execute()
      await db.schema.createIndex('ix_master_review_votes_section').on('master_review_votes').column('section').execute()
    },
  },

  // Notes from the reviewers to the developers, per section; a developer marks one done when handled.
  '202611300200_master-review_comments': {
    async up(db: Kysely<any>) {
      await createTable(db, 'master_review_comments')
        .addColumn('id', uuidType, (c) => c.primaryKey().notNull())
        .addColumn('section', sql`varchar(40)`, (c) => c.notNull())
        .addColumn('user_id', uuidType, (c) => c.notNull())
        .addColumn('body', sql`text`, (c) => c.notNull())
        .addColumn('resolved', sql`tinyint(1)`, (c) => c.notNull().defaultTo(0))
        .addColumn('resolved_by', uuidType)
        .addColumn('created_at', datetimeType, (c) => c.notNull())
        .execute()
      await db.schema
        .createIndex('ix_master_review_comments_section')
        .on('master_review_comments')
        .column('section')
        .execute()
    },
  },
}
