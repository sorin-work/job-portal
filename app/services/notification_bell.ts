import logger from '@adonisjs/core/services/logger'
import { countUnread } from '#services/notification_service'

/**
 * For the top of every page, error pages too. A bell without a number is
 * better than a page that does not open.
 */
export async function unreadFor(userId: number, path: string): Promise<number> {
  try {
    return await countUnread(userId, path)
  } catch (error) {
    logger.error({ err: error, userId }, 'no number for the bell')
    return 0
  }
}
