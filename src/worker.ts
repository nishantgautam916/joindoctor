import { Session } from './session'
import type { RequestData } from './protocol'

const session = new Session()
let queue = Promise.resolve()
self.onmessage = (event: MessageEvent<RequestData>) => {
  queue = queue.then(async () => {
    const reply = await session.handle(event.data)
    const transfer = reply.data instanceof Uint8Array ? [reply.data.buffer] : []
    self.postMessage(reply, { transfer })
  })
}
self.postMessage({ ready: true })
