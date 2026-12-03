import { defineModule, type ModuleContext } from '@elvine-sk/platform-server'
import { shippedWorkflowFrom } from '../../shared/shipped-workflow.ts'
import { onAgreementCancelled } from '../agreements/events.ts'
import { paymentApproval, paymentResolvers } from './approval.ts'
import { cancelPaymentOf } from './batches.ts'
import { paymentStats } from './dashboard.ts'
import { paymentMessages } from './messages.ts'
import { paymentsMigrations } from './migrations.ts'
import { paymentRoutes } from './routes.ts'
import { paymentFields } from './schema.ts'

let moduleCtx: ModuleContext | undefined
const ctx = () => {
  if (!moduleCtx) throw new Error('payments module is not set up')
  return moduleCtx
}

/**
 * Payments of approved agreements (spec §9): Finance calculates the checking table, enters bills for nights from
 * day 8, and the payment moves on to approval, the upload file and posting.
 */
export const paymentsModule = defineModule({
  name: 'payments',
  dependsOn: ['authorization', 'auth-hrm', 'travel-master', 'agreements', 'audit', 'approval', 'notifications', 'dashboard'],
  migrations: paymentsMigrations,
  permissions: { payment: ['read', 'calculate', 'export'] },
  dashboardStats: paymentStats,
  dashboardWidgets: ['agreements_without_payment'],
  lists: { payments: { fields: paymentFields } },
  menus: [
    {
      key: 'payments',
      label: 'payments.nav.title',
      to: '/payments',
      icon: 'i-lucide-banknote',
      group: 'workspace',
      permission: 'payment.read',
    },
  ],
  approvalEntities: [paymentApproval(ctx)],
  approvalWorkflows: [shippedWorkflowFrom(new URL('./workflow.json', import.meta.url))],
  approvalResolvers: paymentResolvers,
  notificationTypes: { 'payments.approved': {}, 'payments.cancelled_after_export': {} },
  auditActions: ['payments.exported', 'payments.downloaded', 'payments.posted', 'payments.cancelled_after_export'],
  messages: paymentMessages,
  setup(c) {
    moduleCtx = c
    // Through `ctx()`, not the setup argument, so the listener always sees the module's current context.
    onAgreementCancelled((agreementId, reason) => cancelPaymentOf(ctx(), agreementId, reason))
  },
  routes: (api, c) => paymentRoutes(api, c),
})
