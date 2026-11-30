import type { PlatformModule } from '@elvine-sk/platform-server'
import { agreementsModule } from './agreements/module.ts'
import { authHrmModule } from './auth-hrm/module.ts'
import { hrmModule } from './hrm/module.ts'
import { hrmPasswordLoginModule } from './hrm-password-login/module.ts'
import { masterReviewModule } from './master-review/module.ts'
import { paymentsModule } from './payments/module.ts'
import { settlementsModule } from './settlements/module.ts'
import { travelMasterModule } from './travel-master/module.ts'

/** Your modules, registered after the platform modules. Each can bring routes, migrations and permissions. */
export const appModules: PlatformModule[] = [
    hrmModule, 
    authHrmModule,
    hrmPasswordLoginModule, // temporary: HRM password sign-in until the portal handoff is live
    travelMasterModule, 
    agreementsModule, 
    paymentsModule, 
    settlementsModule,
    masterReviewModule, // temporary: confirmation of the travel master data
]
