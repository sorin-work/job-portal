import { test } from '@japa/runner'
import {
  bearerToken,
  endOfDay,
  eventBody,
  fromCursor,
  handleOf,
  parseId,
  toCursor,
  tokenInQuery,
  tokenState,
} from '#domain/public_api'

const TOKEN = `jobportal_${'a'.repeat(12)}${'B'.repeat(40)}`

test.group('Public API: tokens', () => {
  test('only what looks like one of ours is looked up', ({ assert }) => {
    assert.equal(handleOf(TOKEN), 'a'.repeat(12))
    for (const other of ['', 'jobportal_', TOKEN.slice(1), `${TOKEN}x`, TOKEN.slice(0, -1)]) {
      assert.isNull(handleOf(other), other)
    }
    assert.isNull(handleOf(TOKEN.replace('B', '%')))
    assert.isNull(handleOf(`${TOKEN}\n`))
  })

  test('the header is read as programs write it', ({ assert }) => {
    assert.equal(bearerToken(`Bearer ${TOKEN}`), TOKEN)
    assert.equal(bearerToken(`bearer  ${TOKEN} `), TOKEN)
    for (const header of [undefined, '', 'Bearer', 'Bearer ', TOKEN, `Basic ${TOKEN}`]) {
      assert.isNull(bearerToken(header), header)
    }
  })

  test('a token in the address is noticed, whatever it is called', ({ assert }) => {
    for (const query of [
      { token: 'x' },
      { access_token: 'x' },
      { API_KEY: 'x' },
      { stage: TOKEN },
      { filter: { deep: [TOKEN] } },
    ]) {
      assert.isTrue(tokenInQuery(query), JSON.stringify(query))
    }
    assert.isFalse(tokenInQuery({ limit: '10', cursor: 'c1', stage: undefined }))
  })

  test('a token stops when it is revoked, over, or its maker is no owner', ({ assert }) => {
    const now = new Date('2027-01-31T12:00:00Z')
    const good = { revokedAt: null, expiresAt: null, makerIsOwner: true }
    assert.equal(tokenState(good, now), 'active')
    assert.equal(tokenState({ ...good, makerIsOwner: false }, now), 'maker_left')
    assert.equal(tokenState({ ...good, revokedAt: now }, now), 'revoked')
    assert.equal(tokenState({ ...good, expiresAt: endOfDay('2027-01-31') }, now), 'active')
    const midnight = new Date('2027-02-01T00:00:00Z')
    assert.equal(tokenState({ ...good, expiresAt: endOfDay('2027-01-31') }, midnight), 'expired')
  })
})

test.group('Public API: ids and cursors', () => {
  test('a cursor leads back to its record', ({ assert }) => {
    for (const id of [1, 35, 36, 123_456, 2_147_483_647]) {
      assert.equal(fromCursor(toCursor(id)), id)
    }
    for (const cursor of ['', 'c', 'c0', '12', 'c-1', 'czzzzzz', "c1'", 'C1', 'c1\n']) {
      assert.isNull(fromCursor(cursor), JSON.stringify(cursor))
    }
  })

  test('what the database could not take is no id', ({ assert }) => {
    assert.equal(parseId('42'), 42)
    for (const value of ['0', '-1', '1.5', '1e3', '2147483648', '99999999999', ' 1', '', 7, null]) {
      assert.isNull(parseId(value), String(value))
    }
  })
})

test('a body has the event, the time and ids', ({ assert }) => {
  const at = new Date('2027-01-31T12:00:00Z')
  const body = eventBody({ id: 'e1', type: 'application.moved', at, data: { application_id: 7 } })
  assert.equal(
    body,
    '{"id":"e1","type":"application.moved","created_at":"2027-01-31T12:00:00.000Z","data":{"application_id":7}}'
  )
})
