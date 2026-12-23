import limiter from '@adonisjs/limiter/services/main'

/**
 * Searches of the talent pool that ask the model, per company. When they are
 * used up the search goes by words alone. Pages of one search count once.
 */
export const meaningSearches = () => limiter.use({ requests: 300, duration: '1 hour' })
