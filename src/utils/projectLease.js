import { msg, userError } from '../core/i18n/msg.js'
// One editable session per project. The browser releases held locks when a tab
// exits/crashes; switching releases the old project only after acquiring the new.
export async function acquireProjectLease(id) {
  if (!globalThis.navigator?.locks?.request) return () => {}
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(`websfm:project-session:${id}`, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          reject(userError(msg('error.projectOpenElsewhere')))
          return
        }
        resolve(release)
        await held
      })
      .catch(reject)
  })
}
