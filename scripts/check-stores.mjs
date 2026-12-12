// Keep all OIDC and access tokens in memory. Never print response bodies, URLs or exceptions.
import { pathToFileURL } from 'node:url'

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const googleScope = 'https://www.googleapis.com/auth/'
const providerPath = /^projects\/[0-9]+\/locations\/global\/workloadIdentityPools\/github-actions\/providers\/github$/
const serviceAccount = /^cws-publisher@unread-badge-for-outlook\.iam\.gserviceaccount\.com$/

class CheckError extends Error {}

function requireValue(value, pattern, field) {
  if (!value || typeof value !== 'string' || !pattern.test(value)) {
    throw new CheckError('Missing or invalid ' + field)
  }
  return value
}

async function request(step, url, auth, body) {
  try {
    const headers = { Accept: 'application/json', ...auth }
    if (body) headers['Content-Type'] = 'application/json'
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(20000)
    })
    if (!response.ok) throw new CheckError(step + ' failed (HTTP ' + response.status + ')')
    return await response.json()
  } catch (error) {
    if (error instanceof CheckError) throw error
    throw new CheckError(step + ' failed (connection or invalid response)')
  }
}

async function chrome(env) {
  const publisher = requireValue(env.CWS_PUBLISHER_ID, uuid, 'CWS_PUBLISHER_ID')
  const item = requireValue(env.CWS_EXTENSION_ID, /^[a-p]{32}$/, 'CWS_EXTENSION_ID')
  const provider = requireValue(env.GCP_WORKLOAD_IDENTITY_PROVIDER, providerPath, 'GCP_WORKLOAD_IDENTITY_PROVIDER')
  const account = requireValue(env.GCP_SERVICE_ACCOUNT_EMAIL, serviceAccount, 'GCP_SERVICE_ACCOUNT_EMAIL')

  const github = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL)
  if (github.protocol !== 'https:' || !github.hostname.endsWith('.actions.githubusercontent.com')) {
    throw new CheckError('Unexpected GitHub OIDC endpoint')
  }
  const audience = '//iam.googleapis.com/' + provider
  github.searchParams.set('audience', 'https:' + audience)
  const oidc = await request('GitHub OIDC', github, {
    Authorization: 'Bearer ' + requireValue(env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, /^\S+$/, 'OIDC request token')
  })
  const sts = await request('Google identity federation', 'https://sts.googleapis.com/v1/token', null, {
    audience,
    grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
    requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
    subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
    subjectToken: requireValue(oidc.value, /^\S+$/, 'GitHub token'),
    scope: googleScope + 'cloud-platform'
  })
  const iam = await request('Service account impersonation',
    'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + account + ':generateAccessToken',
    { Authorization: 'Bearer ' + requireValue(sts.access_token, /^\S+$/, 'federated token') },
    { scope: [googleScope + 'chromewebstore.readonly'], lifetime: '300s' })

  const status = await request('Chrome Web Store fetchStatus',
    'https://chromewebstore.googleapis.com/v2/publishers/' + publisher + '/items/' + item + ':fetchStatus',
    { Authorization: 'Bearer ' + requireValue(iam.accessToken, /^\S+$/, 'service account token') })
  if (status.itemId !== item) throw new CheckError('Unexpected Chrome item ID')
  console.log('Chrome Web Store returned the status of the configured extension.')
}

async function edge(env, uploadId) {
  const product = requireValue(env.EDGE_PRODUCT_ID, uuid, 'EDGE_PRODUCT_ID')
  const client = requireValue(env.EDGE_CLIENT_ID, uuid, 'EDGE_CLIENT_ID')
  const key = requireValue(env.EDGE_API_KEY, /^\S+$/, 'EDGE_API_KEY')
  const expiry = requireValue(env.EDGE_API_KEY_EXPIRY, /^\d{4}-\d{2}-\d{2}$/, 'EDGE_API_KEY_EXPIRY')
  const date = new Date(expiry)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== expiry || date <= new Date()) {
    throw new CheckError('Edge key expiry date is invalid or has been reached (UTC)')
  }
  if (!uploadId) {
    console.log('::notice::Edge configuration and expiry checked. No upload ID supplied. API authentication untested.')
    return
  }
  requireValue(uploadId, uuid, 'Edge upload operation ID')
  const status = await request('Edge upload status',
    'https://api.addons.microsoftedge.microsoft.com/v1/products/' + product +
      '/submissions/draft/package/operations/' + uploadId,
    { Authorization: 'ApiKey ' + key, 'X-ClientID': client })
  if (status.id !== uploadId) throw new CheckError('Unexpected Edge operation ID')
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
