import { requireUser } from '@elvine-sk/platform-auth'
import {
  createRoute,
  dataOf,
  defineModule,
  errorResponses,
  jsonBody,
  jsonContent,
  requirePermission,
  z,
} from '@elvine-sk/platform-server'
import { createGlAccount, createRow, editRow } from './edit.ts'
import { masterReviewMigrations } from './migrations.ts'
import {
  addComment,
  deleteComment,
  resolveComment,
  reviewExport,
  reviewOverview,
  COMMENT_SECTIONS,
  SECTION_KEYS,
  unvote,
  vote,
} from './review.ts'

const tags = ['Master review']
const MANAGE = 'travel_master.manage'
const EXPORT = 'master_review.export'

const SectionParam = z.object({ section: z.enum(SECTION_KEYS as [string, ...string[]]) })
const CommentSectionParam = z.object({ section: z.enum(COMMENT_SECTIONS as unknown as [string, ...string[]]) })
const VoteBody = z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/) }).openapi('MasterReviewVoteInput')
const Cell = z.union([z.string(), z.number(), z.boolean(), z.null()])
const Voter = z.object({ userId: z.string(), name: z.string(), at: z.string() })
const Comment = z.object({
  id: z.string(),
  name: z.string(),
  body: z.string(),
  at: z.string(),
  mine: z.boolean(),
  resolved: z.boolean(),
  resolvedBy: z.string().nullable(),
})
const CommentBody = z.object({ body: z.string().trim().min(1).max(2000) }).openapi('MasterReviewCommentInput')
const ResolveBody = z.object({ resolved: z.boolean() }).openapi('MasterReviewCommentResolve')
const CommentParam = z.object({ id: z.uuid() })
const RowParam = z.object({ section: z.enum(SECTION_KEYS as [string, ...string[]]), key: z.string().min(1).max(64) })
const GlAccountBody = z
  .object({ gl: z.string(), seq: z.string(), nameLo: z.string(), nameEn: z.string() })
  .openapi('MasterReviewGlAccountInput')
const RowEditBody = z
  .object({ values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])) })
  .openapi('MasterReviewRowEdit')
const SectionSchema = z
  .object({
    key: z.string(),
    edit: z.string().nullable(),
    editable: z.array(z.string()),
    creatable: z.array(z.object({ column: z.string(), options: z.array(z.string()).nullable() })),
    hash: z.string(),
    columns: z.array(z.string()),
    rows: z.array(z.record(z.string(), Cell)),
    votes: z.array(Voter),
    staleVotes: z.array(Voter),
    changed: z.boolean(),
    votedByMe: z.boolean(),
    comments: z.array(Comment),
  })
  .openapi('MasterReviewSection')

/**
 * Temporary review of the travel master data: everyone who manages it sees all sections on one page and confirms
 * ("votes") each one; a change of the data voids the votes given on the old data. Remove by unregistering this
 * module and dropping `master_review_votes` in a new migration.
 */
export const masterReviewModule = defineModule({
  name: 'master-review',
  dependsOn: ['travel-master', 'audit'],
  // Export of everything collected: no role holds it at first, a super administrator has it.
  permissions: { master_review: ['export'] },
  auditActions: ['master_review.row_edited', 'master_review.row_created'],
  migrations: masterReviewMigrations,
  // In the workspace group so HR, FA and the auditor find it without opening the admin menu.
  menus: [
    {
      key: 'master-review',
      label: 'master.review.title',
      to: '/master/review',
      icon: 'i-lucide-list-checks',
      group: 'workspace',
      permission: MANAGE,
    },
  ],
  messages: {
    en: {
      'master_review.data_changed': 'The data changed since you loaded it; reload and check again',
      'master_review.comment_not_found': 'This comment no longer exists',
      'master_review.not_your_comment': 'Only the author can delete this comment',
      'master_review.invalid_value': 'This value is not valid for this column',
      'master_review.row_not_found': 'This row no longer exists; reload the page',
      'master_review.gl_exists': 'This GL account and SEQ already exist',
    },
    lo: {
      'master_review.data_changed': 'ຂໍ້ມູນມີການປ່ຽນແປງຫຼັງຈາກທີ່ທ່ານເປີດ, ກະລຸນາໂຫຼດໃໝ່ ແລະ ກວດຄືນ',
      'master_review.comment_not_found': 'ຄຳເຫັນນີ້ບໍ່ມີແລ້ວ',
      'master_review.not_your_comment': 'ສະເພາະຜູ້ຂຽນເທົ່ານັ້ນທີ່ລຶບຄຳເຫັນນີ້ໄດ້',
      'master_review.invalid_value': 'ຄ່ານີ້ບໍ່ຖືກຕ້ອງສຳລັບຖັນນີ້',
      'master_review.row_not_found': 'ແຖວນີ້ບໍ່ມີແລ້ວ, ກະລຸນາໂຫຼດໜ້າໃໝ່',
      'master_review.gl_exists': 'ມີບັນຊີ GL ແລະ SEQ ນີ້ຢູ່ແລ້ວ',
    },
  },
  routes: (api, ctx) => {
    api.openapi(
      createRoute({
        method: 'get',
        path: '/master-review/export',
        tags,
        summary: 'Everything the review collected, as one JSON file (for the migration into the app)',
        responses: {
          200: { description: 'The export, as a JSON attachment', content: { 'application/json': { schema: z.any() } } },
          ...errorResponses(401, 403),
        },
      }),
      async (c) => {
        await requirePermission(ctx, c, EXPORT)
        const data = await reviewExport(requireUser(c).user.id)
        const day = data.exportedAt.slice(0, 10)
        return c.json(data, 200, {
          'content-disposition': `attachment; filename="master-review-${day}.json"`,
          'cache-control': 'private, no-store',
        })
      },
    )

    api.openapi(
      createRoute({
        method: 'get',
        path: '/master-review',
        tags,
        summary: 'All master data sections with their confirmations',
        responses: {
          200: jsonContent(dataOf(z.object({ sections: z.array(SectionSchema), general: z.array(Comment) })), 'Sections'),
          ...errorResponses(401, 403),
        },
      }),
      async (c) => {
        await requirePermission(ctx, c, MANAGE)
        return c.json({ data: await reviewOverview(requireUser(c).user.id) }, 200)
      },
    )

    api.openapi(
      createRoute({
        method: 'post',
        path: '/master-review/{section}/vote',
        tags,
        summary: 'Confirm a section as it is now',
        request: { params: SectionParam, ...jsonBody(VoteBody) },
        responses: { 204: { description: 'Confirmed' }, ...errorResponses(401, 403, 409, 422) },
      }),
      async (c) => {
        await requirePermission(ctx, c, MANAGE)
        await vote(c.req.valid('param').section as never, requireUser(c).user.id, c.req.valid('json').hash)
        return c.body(null, 204)
      },
    )

    api.openapi(
      createRoute({
        method: 'delete',
        path: '/master-review/{section}/vote',
        tags,
        summary: 'Take back my confirmation of a section',
        request: { params: SectionParam },
        responses: { 204: { description: 'Taken back' }, ...errorResponses(401, 403, 422) },
      }),
      async (c) => {
        await requirePermission(ctx, c, MANAGE)
        await unvote(c.req.valid('param').section as never, requireUser(c).user.id)
        return c.body(null, 204)
      },
    )

    api.openapi(
      createRoute({
        method: 'patch',
        path: '/master-review/{section}/rows/{key}',
        tags,
        summary: 'Quick correction of one row (temporary; skips the /master page rules, audited)',
        request: { params: RowParam, ...jsonBody(RowEditBody) },
        responses: { 204: { description: 'Saved' }, ...errorResponses(401, 403, 404, 422) },
      }),
      async (c) => {
        await requirePermission(ctx, c, MANAGE)
        const { section, key } = c.req.valid('param')
        await editRow(ctx, section as never, key, c.req.valid('json').values, requireUser(c).user.id)
        return c.body(null, 204)
      },
    )

    api.openapi(
      createRoute({
        method: 'post',
        path: '/master-review/gl-accounts',
        tags,
        summary: 'Add a GL account (temporary; audited)',
        request: jsonBody(GlAccountBody),
        responses: { 204: { description: 'Added' }, ...errorResponses(401, 403, 409, 422) },
      }),
      async (c) => {
        await requirePermission(ctx, c, MANAGE)
        await createGlAccount(ctx, c.req.valid('json'))
        return c.body(null, 204)
      },
    )

    api.openapi(
      createRoute({
        method: 'post',
        path: '/master-review/{section}/rows',
        tags,
        summary: 'Add a row to a section (temporary; skips the /master set rules, audited)',
        request: { params: SectionParam, ...jsonBody(RowEditBody) },
        responses: { 204: { description: 'Added' }, ...errorResponses(401, 403, 409, 422) },
      }),
      async (c) => {
        await requirePermission(ctx, c, MANAGE)
        await createRow(ctx, c.req.valid('param').section as never, c.req.valid('json').values)
        return c.body(null, 204)
      },
    )

    api.openapi(
      createRoute({
        method: 'post',
        path: '/master-review/{section}/comments',
        tags,
        summary: 'Leave a comment for the developers on a section, or "general" for missing data and anything else',
        request: { params: CommentSectionParam, ...jsonBody(CommentBody) },
        responses: { 204: { description: 'Added' }, ...errorResponses(401, 403, 422) },
      }),
      async (c) => {
        await requirePermission(ctx, c, MANAGE)
        await addComment(c.req.valid('param').section as never, requireUser(c).user.id, c.req.valid('json').body)
        return c.body(null, 204)
      },
    )

    api.openapi(
      createRoute({
        method: 'patch',
        path: '/master-review/comments/{id}',
        tags,
        summary: 'Mark a comment done, or open it again',
        request: { params: CommentParam, ...jsonBody(ResolveBody) },
        responses: { 204: { description: 'Updated' }, ...errorResponses(401, 403, 404, 422) },
      }),
      async (c) => {
        await requirePermission(ctx, c, MANAGE)
        await resolveComment(c.req.valid('param').id, requireUser(c).user.id, c.req.valid('json').resolved)
        return c.body(null, 204)
      },
    )

    api.openapi(
      createRoute({
        method: 'delete',
        path: '/master-review/comments/{id}',
        tags,
        summary: 'Delete my comment',
        request: { params: CommentParam },
        responses: { 204: { description: 'Deleted' }, ...errorResponses(401, 403, 404) },
      }),
      async (c) => {
        await requirePermission(ctx, c, MANAGE)
        await deleteComment(c.req.valid('param').id, requireUser(c).user.id)
        return c.body(null, 204)
      },
    )
  },
})
