import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import Invoice from '#models/invoice'
import InvoiceUpdateNotification from '#mails/invoice_update_notification'
import { deleteAccount } from '#services/account_deletion'
import { WorkRefused } from '#services/engagement_service'
import {
  creditInvoice,
  drafts,
  issueInvoice,
  markPaidOutside,
  saveBillingDetails,
  undoPaidOutside,
} from '#services/invoice_service'
import { checkLedger, post } from '#services/payments/ledger'
import { swapPaymentProvider, swapPlatformFee } from '#services/payments/registry'
import { addMember } from '#tests/helpers'
import {
  approvedWeek,
  correctedWeek,
  freshInvoice,
  hired,
  invoiceFor,
  invoiced,
  ledgerOf,
  its,
  ledgerProblems,
  plain,
} from '#tests/payment_helpers'

/** Without a payment provider: invoices that are paid outside the site. */
test.group('Invoices', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => swapPaymentProvider(null))
  group.each.setup(() => swapPlatformFee(250))
  group.each.teardown(() => mail.restore())

  test('has the approved weeks, the fee and who it is between', async ({ assert }) => {
    const { mails } = mail.fake()
    const set = await hired()
    await saveBillingDetails({ companyId: set.company.id }, 'Main Street 1\nVAT DE123')
    await saveBillingDetails({ userId: set.contractor.id }, 'Elm Road 2')
    await approvedWeek(set, ['7:20', '0:05'], 1)
    await approvedWeek(set, ['8'])
    const invoice = await invoiceFor(set)
    await invoice.load('lines')

    assert.deepInclude(invoice.serialize(), {
      label: `C${set.company.id}-0001`,
      number: 1,
      test: false,
      status: 'open',
      companyName: set.company.name,
      companyDetails: 'Main Street 1\nVAT DE123',
      contractorName: set.contractor.fullName,
      contractorDetails: 'Elm Road 2',
      // 7:25 at 42.50 is 315.208..., and 8:00 is 340.
      subtotal: 31_521 + 34_000,
      // 2.5 percent of 655.21 is 16.38025.
      fee: 1638,
      total: 67_159,
    })
    assert.deepEqual(
      invoice.lines.map(({ minutes, rate, amount }) => [minutes, rate, amount]),
      [
        [445, 4250, 31_521],
        [480, 4250, 34_000],
        [null, null, 1638],
      ]
    )
    assert.deepEqual(await ledgerOf(invoice), {
      company_owes: 67_159,
      contractor_due: -65_521,
      platform_fee: -1638,
    })
    assert.isEmpty(await ledgerProblems())
    // Made by the company, so it is news for the contractor only.
    mails.assertQueued(InvoiceUpdateNotification, (message) =>
      message.message.hasTo(set.contractor.email)
    )
  })

  test('a week is on one invoice only, whoever clicks', async ({ assert }) => {
    mail.fake()
    const set = await hired()
    await approvedWeek(set)
    const [{ weeks }] = await drafts({ contractorId: set.contractor.id })
    const first = await issueInvoice(set.engagement.id, set.contractor, weeks)
    await assert.rejects(() => issueInvoice(set.engagement.id, set.owner, weeks), /has changed/)
    assert.isEmpty(await drafts({ companyId: set.company.id }))
    assert.lengthOf(await Invoice.query().where('company_id', set.company.id), 1)

    // The page showed one week, and another one has been approved since.
    await approvedWeek(set, ['4'], 1)
    const [next] = await drafts({ companyId: set.company.id })
    await approvedWeek(set, ['4'], 2)
    await assert.rejects(
      () => issueInvoice(set.engagement.id, set.owner, next.weeks),
      /has changed/
    )
    const second = await invoiceFor(set)
    assert.deepEqual([first.number, second.number], [1, 2])
  })

  test('corrections wait until there is something to take them off', async ({ assert }) => {
    mail.fake()
    const set = await hired()
    await approvedWeek(set, ['8', '8'])
    await invoiceFor(set)
    await correctedWeek(set, ['8', '4'])
    const [draft] = await drafts({ companyId: set.company.id })
    assert.equal(draft.subtotal, -17_000)
    await assert.rejects(() => invoiceFor(set), /take off as much/)

    await approvedWeek(set, ['8'], 1)
    const invoice = await invoiceFor(set)
    assert.equal(invoice.subtotal, 34_000 - 17_000)
    // A number that was refused is not missing.
    assert.equal(invoice.number, 2)
    assert.isEmpty(await ledgerProblems())
  })

  test('each company counts for itself', async ({ assert }) => {
    mail.fake()
    const [a, b] = [await invoiced(), await invoiced()]
    assert.deepEqual([a.invoice.number, b.invoice.number], [1, 1])
    assert.notEqual(a.invoice.label, b.invoice.label)
  })

  test('the database refuses to change or delete what is issued', async ({ assert }) => {
    mail.fake()
    const { invoice } = await invoiced()
    // Otherwise what waits for the commit is in the way of the TRUNCATE below.
    await db.rawQuery('SET CONSTRAINTS ALL IMMEDIATE')
    const refused = async (sql: string) => {
      await assert.rejects(
        () => db.transaction((trx) => trx.rawQuery(sql)),
        /not (allowed|changed)/
      )
    }
    await refused(`UPDATE invoices SET total = total + 1, subtotal = subtotal + 1`)
    await refused(`UPDATE invoices SET contractor_name = 'Somebody else'`)
    await refused(`UPDATE invoices SET contractor_id = issued_by_id`)
    await refused(`DELETE FROM invoices WHERE id = ${invoice.id}`)
    await refused(`UPDATE invoice_lines SET amount = 1`)
    await refused(`DELETE FROM invoice_lines`)
    await refused(`UPDATE ledger_entries SET amount = 1`)
    await refused(`DELETE FROM ledger_entries`)
    await refused(`TRUNCATE ledger_entries`)
    await refused(`UPDATE ledger_transactions SET kind = 'x'`)
    await refused(`DELETE FROM ledger_transactions`)
  })

  test('the database refuses a ledger transaction that does not add up', async ({ assert }) => {
    mail.fake()
    const { invoice } = await invoiced()
    const write = (rows: Array<[string, number]>) =>
      db.transaction(async (trx) => {
        const [{ id }] = await trx
          .table('ledger_transactions')
          .insert({
            key: `made up ${rows.length}`,
            kind: 'issue',
            test: false,
            currency: 'EUR',
            invoice_id: invoice.id,
            created_at: new Date(),
          })
          .returning('id')
        for (const [account, amount] of rows) {
          await trx.table('ledger_entries').insert({ transaction_id: id, account, amount })
        }
        await trx.rawQuery('SET CONSTRAINTS ALL IMMEDIATE')
      })
    await assert.rejects(() => write([]), /does not add up/)
    await assert.rejects(() => write([['provider', 5]]), /does not add up/)
    await assert.rejects(
      () =>
        write([
          ['provider', 5],
          ['company_owes', -4],
        ]),
      /does not add up/
    )
  })

  test('the check finds what is on the wrong account', async ({ assert }) => {
    mail.fake()
    const { invoice } = await invoiced()
    assert.isEmpty(await its(checkLedger(), 'problems'))
    await db.transaction((trx) =>
      post(trx, {
        kind: 'received',
        of: 'made up',
        invoice,
        postings: { provider: 100, company_owes: -100 },
      })
    )
    const { problems } = await checkLedger()
    assert.lengthOf(problems, 1)
    assert.include(problems[0], invoice.label)
  })

  test('writes the same thing into the ledger once', async ({ assert }) => {
    mail.fake()
    const { invoice } = await invoiced()
    const before = await ledgerOf(invoice)
    await db.transaction((trx) =>
      post(trx, {
        kind: 'issue',
        of: invoice.id,
        invoice,
        postings: { company_owes: 1, contractor_due: -1 },
      })
    )
    assert.deepEqual(await ledgerOf(invoice), before)
  })

  test('paid outside the site, taken back and paid again', async ({ assert }) => {
    const { mails } = mail.fake()
    const { invoice, owner } = await invoiced()
    await markPaidOutside(invoice, owner)
    assert.deepInclude(await plain(freshInvoice(invoice)), {
      status: 'paid',
      paidHow: 'outside',
    })
    assert.deepEqual(await ledgerOf(invoice), { outside: 1700, platform_fee: -1700 })
    // The page is old by now.
    await assert.rejects(() => markPaidOutside(invoice, owner), WorkRefused as any)

    await undoPaidOutside(await freshInvoice(invoice), owner)
    assert.equal(await its(freshInvoice(invoice), 'status'), 'open')
    assert.equal(await its(ledgerOf(invoice), 'company_owes'), 69_700)
    await markPaidOutside(await freshInvoice(invoice), owner)
    assert.deepEqual(await ledgerOf(invoice), { outside: 1700, platform_fee: -1700 })
    assert.isEmpty(await ledgerProblems())
    mails.assertQueuedCount(InvoiceUpdateNotification, 4)
  })

  test('a credit note takes it all back and frees the weeks', async ({ assert }) => {
    mail.fake()
    const set = await invoiced()
    const { invoice, owner } = set
    const note = await creditInvoice(invoice, owner, 'Wrong address')
    await note.load('lines')
    assert.deepInclude(note.serialize(), {
      number: 2,
      creditsId: invoice.id,
      creditReason: 'Wrong address',
      subtotal: -68_000,
      fee: -1700,
      total: -69_700,
    })
    assert.equal(
      note.lines.reduce((sum, line) => sum + line.amount, 0),
      -69_700
    )
    assert.equal(await its(freshInvoice(invoice), 'status'), 'credited')
    assert.deepEqual(await ledgerOf(invoice), {})
    await assert.rejects(() => creditInvoice(invoice, owner, 'Again'), WorkRefused as any)
    await assert.rejects(() => creditInvoice(note, owner, 'Again'), WorkRefused as any)

    const next = await invoiceFor(set)
    assert.deepInclude(next.serialize(), { number: 3, total: 69_700, status: 'open' })
    assert.isEmpty(await ledgerProblems())
  })

  test('a paid invoice cannot be credited', async ({ assert }) => {
    mail.fake()
    const { invoice, owner } = await invoiced()
    await markPaidOutside(invoice, owner)
    await assert.rejects(
      async () => creditInvoice(await freshInvoice(invoice), owner, 'Why not'),
      WorkRefused as any
    )
  })

  test('invoices outlive the account of the contractor, without the link to it', async ({
    assert,
  }) => {
    mail.fake()
    const { invoice, contractor } = await invoiced()
    await saveBillingDetails({ userId: contractor.id }, 'Elm Road 2')
    await deleteAccount(contractor)
    const kept = await freshInvoice(invoice)
    assert.isNull(kept.contractorId)
    assert.equal(kept.contractorName, contractor.fullName)
    assert.isNull(await db.from('billing_profiles').where('user_id', contractor.id).first())
    assert.isEmpty(await ledgerProblems())
  })
})

test.group('Invoices: who may do what', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => swapPaymentProvider(null))
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('nobody sees the invoices of others', async ({ client }) => {
    const mine = await invoiced()
    const other = await invoiced()
    const paths: Array<[typeof mine.owner, string]> = [
      [mine.owner, `/employer/work/invoices/${other.invoice.id}`],
      [mine.contractor, `/work/invoices/${other.invoice.id}`],
      [mine.owner, `/work/invoices/${mine.invoice.id}`],
    ]
    for (const [user, path] of paths) {
      const response = await client.get(path).loginAs(user)
      response.assertStatus(404)
    }
    for (const action of ['pay', 'outside', 'credit']) {
      const response = await client
        .post(`/employer/work/invoices/${other.invoice.id}/${action}`)
        .json({ reason: 'Because' })
        .loginAs(mine.owner)
        .withCsrfToken()
      response.assertStatus(404)
    }
    const outsider = await client.get('/employer/work/invoices').loginAs(mine.contractor)
    outsider.assertStatus(403)
  })

  test('members issue invoices, owners settle them', async ({ client, assert }) => {
    const set = await hired()
    const sheet = await approvedWeek(set)
    const member = await addMember(set.company)
    const as = (user: typeof member) => ({
      post: (url: string, body: object = {}) =>
        client.post(url).json(body).withCsrfToken().loginAs(user).redirects(0),
    })
    await as(member).post('/employer/work/invoices', {
      engagementId: set.engagement.id,
      weeks: [sheet.id],
    })
    const invoice = await Invoice.findByOrFail('company_id', set.company.id)
    const base = `/employer/work/invoices/${invoice.id}`
    for (const action of ['pay', 'outside', 'credit']) {
      const response = await as(member).post(`${base}/${action}`, { reason: 'Because' })
      response.assertStatus(403)
    }
    assert.equal(await its(freshInvoice(invoice), 'status'), 'open')
    await as(set.owner).post(`${base}/outside`)
    assert.equal(await its(freshInvoice(invoice), 'paidHow'), 'outside')
  })

  test('a contractor makes the invoice for their own weeks only', async ({ client, assert }) => {
    const set = await hired()
    const sheet = await approvedWeek(set)
    const stranger = await hired()
    const send = (user: typeof set.owner) =>
      client
        .post('/work/invoices')
        .json({ engagementId: set.engagement.id, weeks: [sheet.id] })
        .withCsrfToken()
        .loginAs(user)
        .redirects(0)
    const refused = await send(stranger.contractor)
    refused.assertStatus(404)
    await send(set.contractor)
    const invoice = await Invoice.findByOrFail('contractor_id', set.contractor.id)
    assert.equal(invoice.issuedById, set.contractor.id)
  })

  test('without a provider nothing about payments is there', async ({ client }) => {
    const { contractor, owner, invoice } = await invoiced()
    for (const path of ['/work/payouts/open', '/work/payouts/return', '/payments/mock/account/x']) {
      const response = await client.get(path).loginAs(contractor)
      response.assertStatus(404)
    }
    const webhook = await client.post('/webhooks/payments/mock').json({})
    webhook.assertStatus(404)
    const pay = await client
      .post(`/employer/work/invoices/${invoice.id}/pay`)
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)
    pay.assertStatus(302)
  })
})
