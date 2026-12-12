import test from 'node:test'
import assert from 'node:assert/strict'
import { check } from './check-stores.mjs'
import { deploy } from './stores.mjs'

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
  return mockStore(t, true, ...responses)
}

function mockStore(t, expectLogs, ...responses) {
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
    assert.equal(logs.length > 0, expectLogs)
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

const zip = Buffer.from('mock archive')
const version = '0.2.2'
const noWait = async () => {}
const chromeStatus = { itemId: item }
const accepted = () => new Response(null, { status: 202, headers: { Location: '/operations/' + id } })

test('Chrome draft upload polls async status without submitting', async t => {
  const { calls } = mockStore(t, false, ...credentials, chromeStatus,
    { itemId: item, uploadState: 'IN_PROGRESS' },
    { itemId: item, lastAsyncUploadState: 'SUCCEEDED' })
  await deploy('chrome', 'upload', version, zip, chrome, noWait)
  assert.deepEqual(JSON.parse(calls[2].body).scope, ['https://www.googleapis.com/auth/chromewebstore'])
  assert.deepEqual(calls.slice(3).map(c => c.method), ['GET', 'POST', 'GET'])
  assert.equal(calls[4].url.pathname, '/upload/v2/publishers/' + id + '/items/' + item + ':upload')
  assert.equal(calls[4].body, zip)
})

test('Chrome rejects a mismatched version without retrying upload', async t => {
  const { calls } = mockStore(t, false, ...credentials, chromeStatus,
    { itemId: item, uploadState: 'SUCCEEDED', crxVersion: '0.2.1' })
  await assert.rejects(deploy('chrome', 'upload', version, zip, chrome), /version/)
  assert.equal(calls.length, 5)
})

test('Chrome stops when a submission is already staged', async t => {
  const { calls } = mockStore(t, false, ...credentials, { itemId: item, submittedItemRevisionStatus: { state: 'STAGED' } })
  await assert.rejects(deploy('chrome', 'submit', version, undefined, chrome), /already exists/)
  assert.equal(calls.length, 4)
})

test('Chrome review has no upload, blocks on warnings and requires review', async t => {
  const { calls } = mockStore(t, false, ...credentials, chromeStatus, { itemId: item, state: 'PENDING_REVIEW' })
  await deploy('chrome', 'submit', version, undefined, chrome)
  assert.equal(calls.length, 5)
  assert.equal(calls[4].url.pathname, '/v2/publishers/' + id + '/items/' + item + ':publish')
  assert.deepEqual(JSON.parse(calls[4].body), { publishType: 'DEFAULT_PUBLISH', skipReview: false, blockOnWarnings: true })
})

test('Edge waits for draft validation without sending a submission', async t => {
  const { calls } = mockStore(t, false, accepted(), { id, status: 'InProgress' }, { id, status: 'Succeeded' })
  await deploy('edge', 'upload', version, zip, edge, noWait)
  assert.equal(calls[0].url.pathname, '/v1/products/' + id + '/submissions/draft/package')
  assert.equal(calls[0].headers['Content-Type'], 'application/zip')
  assert.equal(calls[0].body, zip)
  assert.deepEqual(calls.map(c => c.method), ['POST', 'GET', 'GET'])
  assert.equal(calls[2].url.pathname, calls[0].url.pathname + '/operations/' + id)
})

test('Edge submits only the existing draft and checks the submission operation', async t => {
  const { calls } = mockStore(t, false, accepted(), { id, status: 'Succeeded' })
  await deploy('edge', 'submit', version, undefined, edge, noWait)
  assert.equal(calls[0].url.pathname, '/v1/products/' + id + '/submissions')
  assert.match(calls[0].body, /Policy 2.2/)
  assert.equal(calls[1].url.pathname, calls[0].url.pathname + '/operations/' + id)
  assert.deepEqual(calls.map(c => c.method), ['POST', 'GET'])
})

test('Edge rejects a failed operation without displaying the store message', async t => {
  const { calls } = mockStore(t, false, accepted(), { id, status: 'Failed', message: secret })
  await assert.rejects(deploy('edge', 'upload', version, zip, edge, noWait), /Store operation failed/)
  assert.equal(calls.length, 2)
})

test('Invalid modes, missing packages and mixed actions cannot call store APIs', async t => {
  const fetchMock = t.mock.method(globalThis, 'fetch', () => { throw Error('unexpected request') })
  for (const [mode, file] of [['submit', zip], ['upload', undefined], ['publish', undefined]]) {
    await assert.rejects(deploy('chrome', mode, version, file, chrome), /Invalid operation/)
  }
  assert.equal(fetchMock.mock.callCount(), 0)
})
