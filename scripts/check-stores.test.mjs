import test from 'node:test'
import assert from 'node:assert/strict'
import { check } from './check-stores.mjs'

const id = '11111111-2222-3333-4444-555555555555'
const item = 'abcdefghijklmnopabcdefghijklmnop'
const secret = 'sensitive-fixture'
const chrome = {
  CWS_PUBLISHER_ID: id, CWS_EXTENSION_ID: item,
  GCP_SERVICE_ACCOUNT_EMAIL: 'cws-publisher@unread-badge-for-outlook.iam.gserviceaccount.com',
  GCP_WORKLOAD_IDENTITY_PROVIDER: 'projects/123/locations/global/workloadIdentityPools/github-actions/providers/github',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://test.actions.githubusercontent.com/oidc?x=y',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: secret
}
const edge = { EDGE_PRODUCT_ID: id, EDGE_CLIENT_ID: id, EDGE_API_KEY: secret, EDGE_API_KEY_EXPIRY: '2099-12-31' }

function simulate(t, ...responses) {
  const calls = []
  const logs = []
  t.mock.method(console, 'log', message => logs.push(message))
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url: new URL(url), ...options })
    const response = responses.shift()
    if (response instanceof Error) throw response
    return response instanceof Response ? response : Response.json(response)
  })
  t.after(() => {
    assert.ok(logs.length)
    assert.ok(!logs.join('').includes(secret))
  })
  return { calls, logs }
}

const credentials = [{ value: secret }, { access_token: secret }, { accessToken: secret }]

test('Chrome exchanges credentials only at auth endpoints and reads one item', async t => {
  const { calls } = simulate(t, ...credentials, { itemId: item })
  assert.ok(await check('chrome', chrome))
  assert.deepEqual(calls.map(c => [c.method, c.url.hostname]), [
    ['GET', 'test.actions.githubusercontent.com'], ['POST', 'sts.googleapis.com'],
    ['POST', 'iamcredentials.googleapis.com'], ['GET', 'chromewebstore.googleapis.com']
  ])
  assert.ok(calls.every(c => c.redirect === 'error'))
  const sts = JSON.parse(calls[1].body)
  assert.equal(sts.audience, '//iam.googleapis.com/' + chrome.GCP_WORKLOAD_IDENTITY_PROVIDER)
  assert.equal(calls[0].url.searchParams.get('audience'), 'https:' + sts.audience)
  assert.deepEqual(JSON.parse(calls[2].body).scope, ['https://www.googleapis.com/auth/chromewebstore.readonly'])
  assert.equal(calls[3].url.pathname, '/v2/publishers/' + id + '/items/' + item + ':fetchStatus')
  assert.equal(calls[3].headers.Authorization, 'Bearer ' + secret)
})

test('Chrome rejects failed federation without printing the response', async t => {
  const { calls, logs } = simulate(t, credentials[0], new Response(secret, { status: 403 }))
  assert.equal(await check('chrome', chrome), false)
  assert.equal(calls.length, 2)
  assert.match(logs[0], /403/)
})

test('Chrome rejects an unexpected item', async t => {
  simulate(t, ...credentials, { itemId: secret })
  assert.equal(await check('chrome', chrome), false)
})

test('Edge has no network access without a previous operation', async t => {
  const { calls, logs } = simulate(t)
  assert.ok(await check('edge', edge))
  assert.match(logs[0], /untested/)
  assert.equal(await check('edge', { ...edge, EDGE_API_KEY_EXPIRY: '2021-01-01' }), false)
  assert.equal(await check('edge', { ...edge, EDGE_API_KEY: '' }), false)
  assert.equal(await check('edge', edge, '../invalid'), false)
  assert.equal(calls.length, 0)
})

test('Edge only reads an existing upload and hides connection errors', async t => {
  const { calls } = simulate(t, { id }, new Error(secret))
  assert.ok(await check('edge', edge, id))
  assert.equal(await check('edge', edge, id), false)
  assert.equal(calls.length, 2)
  for (const c of calls) {
    assert.equal(c.method, 'GET')
    assert.equal(c.url.href, 'https://api.addons.microsoftedge.microsoft.com/v1/products/' + id +
      '/submissions/draft/package/operations/' + id)
    assert.equal(c.headers.Authorization, 'ApiKey ' + secret)
    assert.equal(c.headers['X-ClientID'], id)
    assert.equal(c.redirect, 'error')
  }
})
