import { lineCredentials, push } from './notifications.ts'
import type { Ledger } from './notifications.ts'
import { linePath, read, write } from './storage.ts'

const credentials = lineCredentials(process.env)
if (credentials) {
  const ledger = await read<Ledger>(linePath)
  for (const message of Object.values(ledger.messages)) {
    if (message.status !== 'pending') continue
    message.status = await push(message,credentials,new Date())
    console.log('LINEの送信結果　' + message.status)
    await write(linePath,ledger)
  }
}
