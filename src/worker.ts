import { Session } from './session'
import type { RequestData } from './protocol'

const session = new Session()
let queue = Promise.resolve()
self.onmessage = (event: MessageEvent<RequestData>) => {
  queue = queue.then(async () => {
    const reply = await session.handle(event.data)
    const transfer = reply.data instanceof Uint8Array ? [reply.data.buffer] : []
    try { self.postMessage(reply, { transfer }) }
    catch { self.postMessage({ ...reply, data: { failure: { code: 'worker' } } }) }
  })
}
self.postMessage({ ready: true })
