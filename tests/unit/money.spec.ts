import { test } from '@japa/runner'
import { CURRENCIES } from '#domain/job_options'
import { basisPointsFrom, divideRounded, hasHundredths, percentText, shareOf } from '#domain/money'

test.group('Money', () => {
  test('every currency of the site has hundredths', ({ assert }) => {
    // Adding yen to the list needs more than a line there; see hasHundredths.
    assert.deepEqual(
      CURRENCIES.filter((currency) => !hasHundredths(currency)),
      []
    )
    assert.isFalse(hasHundredths('JPY'))
    assert.isFalse(hasHundredths('KWD'))
  })

  test('{0} divided by {1} is {2}')
    .with([
      [0n, 60n, 0],
      [29n, 60n, 0],
      [30n, 60n, 1],
      [89n, 60n, 1],
      [90n, 60n, 2],
      [1n, 3n, 0],
      [2n, 3n, 1],
      [-29n, 60n, 0],
      [-31n, 60n, -1],
      [-90n, 60n, -1],
      [-91n, 60n, -2],
    ] as const)
    .run(({ assert }, [dividend, divisor, result]) => {
      assert.equal(divideRounded(dividend, divisor), result)
    })

  test('is what the plain formula says, and exact where that one is not', ({ assert }) => {
    for (let n = -500; n < 500; n++) {
      assert.equal(divideRounded(BigInt(n), 7n), Math.floor((n * 2 + 7) / 14))
    }
    assert.equal(divideRounded(90_071_992_547_409_895n, 10n), 9_007_199_254_740_990)
    assert.throws(() => divideRounded(10n ** 20n, 3n))
  })

  test('a share in basis points', ({ assert }) => {
    assert.equal(shareOf(175_175, 250), 4379)
    // 100.5 and, with floating point, 100.49999999999999.
    assert.equal(shareOf(1005, 1000), 101)
    assert.equal(shareOf(175_175, 0), 0)
  })

  test('the fee setting "{0}" is {1}')
    .with([
      ['0', 0],
      ['2.5', 250],
      ['2.05', 205],
      ['50', 5000],
      ['50.01', null],
      ['99', null],
      ['-1', null],
      ['2,5', null],
      ['1.005', null],
      ['', null],
    ] as const)
    .run(({ assert }, [text, points]) => assert.equal(basisPointsFrom(text), points))

  test('as people read it', ({ assert }) => {
    assert.equal(percentText(250), '2.5%')
    assert.equal(percentText(1000), '10%')
  })
})
