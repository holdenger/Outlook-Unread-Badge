import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { CheckError, chromeClient, edgeClient, request } from './store-api.mjs'

// Retry only status reads. Repeating a POST could replace a draft or resubmit it.
async function poll(read, pending, success, pause) {
  for (let attempt = 0; attempt < 36; attempt++) {
    await pause(5000)
    const state = await read()
    if (success.includes(state)) return
    if (!pending.includes(state)) throw new CheckError('Store operation failed or returned an unknown state')
  }
  throw new CheckError('Timed out waiting for the store. Check its dashboard before retrying')
}

async function chrome(env, version, zip, pause) {
  const client = await chromeClient(env, false)
  const status = await client.status()
  const state = status.submittedItemRevisionStatus?.state
  if (state && !['CANCELLED', 'REJECTED'].includes(state)) {
    throw new CheckError('A Chrome submission already exists. Check the dashboard')
  }
  const pending = ['IN_PROGRESS', 'UPLOAD_IN_PROGRESS']
  const success = ['SUCCEEDED', 'UPLOAD_SUCCESS', 'SUCCESS']
  if (pending.includes(status.lastAsyncUploadState)) throw new CheckError('Chrome upload still in progress')
  if (zip) {
    const result = await request('Chrome draft upload', client.uploadUrl, client.auth, zip)
    if (result.itemId !== client.item || (result.crxVersion && result.crxVersion !== version)) {
      throw new CheckError('Unexpected Chrome upload item or version')
    }
    if (pending.includes(result.uploadState)) {
      await poll(async () => (await client.status()).lastAsyncUploadState, pending, success, pause)
    } else if (!success.includes(result.uploadState) || result.crxVersion !== version) {
      throw new CheckError('Chrome did not confirm the requested draft version')
    }
    return
  }

  if (status.lastAsyncUploadState === 'FAILED') throw new CheckError('Last Chrome upload failed')
  const result = await request('Chrome submission', client.url + ':publish', client.auth, {
    publishType: 'DEFAULT_PUBLISH', skipReview: false, blockOnWarnings: true
  })
  if (result.itemId !== client.item || !['PENDING_REVIEW', 'PUBLISHED', 'PUBLISHED_TO_TESTERS'].includes(result.state)) {
    throw new CheckError('Chrome submission not confirmed. Check the dashboard')
  }
}

async function edge(env, version, zip, pause) {
  const client = edgeClient(env)
  const notes = version === '0.2.2'
    ? 'Policy 2.2: Holdenger renamed the extension to Unread Badge for Outlook and replaced the Microsoft product icons with original artwork. Outlook identifies the compatible service. This independent extension is not affiliated with or endorsed by Microsoft.'
    : 'Unread Badge for Outlook version ' + version
  const id = await request(zip ? 'Edge draft upload' : 'Edge submission',
    zip ? client.uploadUrl : client.url, client.auth, zip || notes, true)
  await poll(() => client.status(id, Boolean(zip)), ['InProgress'], ['Succeeded'], pause)
}

export async function deploy(store, mode, version, zip, env, pause = sleep) {
  if (!['upload', 'submit'].includes(mode) ||
      (mode === 'upload' ? !Buffer.isBuffer(zip) || !zip.length : zip !== undefined)) {
    throw new CheckError('Invalid operation or package')
  }
  if (store === 'chrome') return chrome(env, version, zip, pause)
  if (store === 'edge') return edge(env, version, zip, pause)
  throw new CheckError('Unknown store')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [store, mode, tag, file] = process.argv.slice(2)
    const { version } = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url)))
    if (tag !== 'v' + version || process.env.GITHUB_REF !== 'refs/tags/' + tag ||
        (mode === 'submit' && process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch')) {
      throw new CheckError('Wrong release ref or event')
    }
    const zip = mode === 'upload' ? readFileSync(file) : undefined
    await deploy(store, mode, version, zip, process.env)
    console.log(zip ? 'Draft uploaded. No submission requested.' : 'Submission accepted. Check the store for review results.')
  } catch (error) {
    console.log('::error::' + (error instanceof CheckError ? error.message : 'Unexpected store operation error'))
    process.exitCode = 1
  }
}
