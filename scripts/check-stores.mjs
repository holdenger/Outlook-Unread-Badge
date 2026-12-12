import { pathToFileURL } from 'node:url'
import { CheckError, chromeClient, edgeClient } from './store-api.mjs'

async function chrome(env) {
  const client = await chromeClient(env)
  await client.status()
  console.log('Chrome Web Store returned the status of the configured extension.')
}

async function edge(env, uploadId) {
  const client = edgeClient(env)
  if (!uploadId) {
    console.log('::notice::Edge configuration and expiry checked. No upload ID supplied. API authentication untested.')
    return
  }
  await client.status(uploadId)
  console.log('Edge returned the status of the requested upload operation.')
}

export async function check(store, env, uploadId) {
  try {
    if (store === 'chrome') await chrome(env)
    else if (store === 'edge') await edge(env, uploadId)
    else throw new CheckError('Unknown store')
    return true
  } catch (error) {
    console.log('::error::' + (error instanceof CheckError ? error.message : 'Unexpected store check error'))
    return false
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!await check(process.argv[2], process.env, process.argv[3])) process.exitCode = 1
}
