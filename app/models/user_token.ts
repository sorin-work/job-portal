import { DateTime } from 'luxon'
import { createHash, randomBytes } from 'node:crypto'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'

export type TokenKind = 'password_reset'

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

/**
 * Single-use tokens sent by email. Only a hash is stored, so a copy of the
 * database does not hand out working links.
 */
export default class UserToken extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare kind: TokenKind

  @column({ serializeAs: null })
  declare tokenHash: string

  @column.dateTime()
  declare expiresAt: DateTime

  @column.dateTime()
  declare usedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  static async issue(user: User, kind: TokenKind, minutes: number) {
    const token = randomBytes(32).toString('base64url')
    await UserToken.create({
      userId: user.id,
      kind,
      tokenHash: hashToken(token),
      expiresAt: DateTime.now().plus({ minutes }),
    })
    return token
  }

  /**
   * Finds a token that is unused and not expired. Returns null otherwise.
   */
  static async findUsable(token: string, kind: TokenKind) {
    if (!token || token.length > 100) return null
    return UserToken.query()
      .where('token_hash', hashToken(token))
      .where('kind', kind)
      .whereNull('used_at')
      .where('expires_at', '>', DateTime.now().toSQL()!)
      .preload('user')
      .first()
  }
}
