import { createPlatformApp, loadConfig, type PlatformApp } from '@elvine-sk/platform-server'
import { authHrmConfigSchema } from './modules/auth-hrm/config.ts'
import { hrmPasswordConfigSchema } from './modules/hrm-password-login/client.ts'
import { appModules } from './modules/index.ts'
import { APP_TITLE, platformConfigSchema, platformModules } from './platform.modules.ts'

export function modules() {
  return [...platformModules(), ...appModules]
}

export async function buildApp(): Promise<PlatformApp> {
  // hrmPasswordConfigSchema: TEMPORARY, with the hrm-password-login module.
  const config = loadConfig({ ...platformConfigSchema, ...authHrmConfigSchema, ...hrmPasswordConfigSchema })
  return createPlatformApp({ config, modules: modules(), title: `${APP_TITLE} API`, version: '0.1.0' })
}
