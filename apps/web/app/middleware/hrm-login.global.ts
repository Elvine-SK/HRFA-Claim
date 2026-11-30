// TEMPORARY (with the hrm-password-login API module): staff sign in at /auth/hrm-login, so the platform's sign-in
// screens (where sign-out and an expired session land) send them there. `?local=1` still opens the administrators'
// local sign-in. Remove this file with that module.
export default defineNuxtRouteMiddleware((to) => {
  const platformScreen = to.path === '/auth/signed-out' || (to.path === '/auth/sign-in' && to.query.local !== '1')
  if (!platformScreen) return
  const redirect = typeof to.query.redirect === 'string' ? { redirect: to.query.redirect } : {}
  return navigateTo({ path: '/auth/hrm-login', query: redirect }, { replace: true })
})
