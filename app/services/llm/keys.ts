import encryption from '@adonisjs/core/services/encryption'

const KEY_PURPOSE = 'llm_api_key'

export function encryptKey(key: string) {
  return encryption.encrypt(key, undefined, KEY_PURPOSE)
}

/** Null when there is no key, or none this app key can read any more. */
export function decryptKey(connection: { apiKey: string | null }): string | null {
  return connection.apiKey ? encryption.decrypt<string>(connection.apiKey, KEY_PURPOSE) : null
}
