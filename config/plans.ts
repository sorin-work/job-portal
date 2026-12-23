import env from '#start/env'
import { definePlans } from '#domain/plans'

/**
 * What companies get, and what of it is free. Only used when BILLING_PROVIDER is
 * set; without it nobody has a limit. See docs/plans.md.
 *
 * The numbers are a careful start and not a recommendation: whoever runs the
 * site has to set them. null is no limit. There are no amounts of money
 * here: a plan costs what its price at the provider says.
 *
 * A key is stored with the companies that have the plan, so it stays once
 * somebody has paid for it; names and numbers can change at any time and count
 * at once.
 */
const plans = definePlans({
  // For everybody without a subscription.
  free: {
    name: 'Free',
    limits: { open_adverts: 5, interviews: 50, talent_searches: 100 },
  },

  // From the smallest to the biggest. One without a price is not offered.
  paid: [
    {
      key: 'standard',
      name: 'Standard',
      price: env.get('STRIPE_BILLING_PRICE_STANDARD'),
      limits: { open_adverts: 25, interviews: 300, talent_searches: 1000 },
    },
    {
      key: 'plus',
      name: 'Plus',
      price: env.get('STRIPE_BILLING_PRICE_PLUS'),
      limits: { open_adverts: null, interviews: 2000, talent_searches: null },
    },
  ],
})

export default plans
