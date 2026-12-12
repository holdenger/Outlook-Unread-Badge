// Keep all OIDC and access tokens in memory. Never print response bodies, URLs or exceptions.

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const googleScope = 'https://www.googleapis.com/auth/'
const providerPath = /^projects\/[0-9]+\/locations\/global\/workloadIdentityPools\/github-actions\/providers\/github$/
const serviceAccount = /^cws-publisher@unread-badge-for-outlook\.iam\.gserviceaccount\.com$/

export class CheckError extends Error {}

function requireValue(value, pattern, field) {
  if (!value || typeof value !== 'string' || !pattern.test(value)) {
    throw new CheckError('Missing or invalid ' + field)
  }
  return value
}

export async function request(step, url, auth, body, operation = false) {
  try {
    const headers = { Accept: 'application/json', ...auth }
    if (Buffer.isBuffer(body)) headers['Content-Type'] = 'application/zip'
    else if (typeof body === 'string') headers['Content-Type'] = 'text/plain'
    else if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(body)
    }
    const response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(20000)
    })
    if (!response.ok) throw new CheckError(step + ' failed (HTTP ' + response.status + ')')
    if (operation) {
      if (response.status !== 202) throw new CheckError('Unexpected Edge response')
      // Accept only the operation ID. Never forward credentials to a Location URL.
      const id = response.headers.get('location')?.split('/').pop()
      return requireValue(id, uuid, 'Edge operation ID')
    }
    return await response.json()
  } catch (error) {
    if (error instanceof CheckError) throw error
    throw new CheckError(step + ' failed (connection or invalid response)')
  }
}

export async function chromeClient(env, readOnly = true) {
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
    { scope: [googleScope + (readOnly ? 'chromewebstore.readonly' : 'chromewebstore')], lifetime: '300s' })

  const auth = { Authorization: 'Bearer ' + requireValue(iam.accessToken, /^\S+$/, 'service account token') }
  const path = '/v2/publishers/' + publisher + '/items/' + item
  const base = 'https://chromewebstore.googleapis.com'
  return {
    item, auth, url: base + path, uploadUrl: base + '/upload' + path + ':upload',
    async status() {
      const result = await request('Chrome Web Store fetchStatus', base + path + ':fetchStatus', auth)
      if (result.itemId !== item) throw new CheckError('Unexpected Chrome item ID')
      return result
    }
  }
}

export function edgeClient(env) {
  const product = requireValue(env.EDGE_PRODUCT_ID, uuid, 'EDGE_PRODUCT_ID')
  const client = requireValue(env.EDGE_CLIENT_ID, uuid, 'EDGE_CLIENT_ID')
  const key = requireValue(env.EDGE_API_KEY, /^\S+$/, 'EDGE_API_KEY')
  const expiry = requireValue(env.EDGE_API_KEY_EXPIRY, /^\d{4}-\d{2}-\d{2}$/, 'EDGE_API_KEY_EXPIRY')
  const date = new Date(expiry)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== expiry || date <= new Date()) {
    throw new CheckError('Edge key expiry date is invalid or has been reached (UTC)')
  }
  const auth = { Authorization: 'ApiKey ' + key, 'X-ClientID': client }
  const url = 'https://api.addons.microsoftedge.microsoft.com/v1/products/' + product + '/submissions'
  const uploadUrl = url + '/draft/package'
  return {
    auth, url, uploadUrl,
    async status(id, upload = true) {
      requireValue(id, uuid, 'Edge operation ID')
      const result = await request('Edge operation status',
        (upload ? uploadUrl : url) + '/operations/' + id, auth)
      if (result.id !== id) throw new CheckError('Unexpected Edge operation ID')
      return result.status
    }
  }
}
