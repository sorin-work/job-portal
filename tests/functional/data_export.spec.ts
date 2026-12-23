import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiResponse } from '@japa/api-client'
import {
  EXPORT_KEEP_DAYS,
  INCLUDES_WHAT_WAS_WRITTEN,
  jsonName,
  type ExportFile,
} from '#domain/data_export'
import DataExportNotification from '#mails/data_export_notification'
import DataExport from '#models/data_export'
import type User from '#models/user'
import { storageRoot } from '#services/cv_storage'
import { writeArchive } from '#services/data_export/archive'
import { isLeftOut, placesOf, understood } from '#services/data_export/entry'
import { sweepExports } from '#services/data_export/service'
import { TABLES } from '#services/data_export/tables'
import { createApplication, createCompany, createJob, createUser, drainJobs } from '#tests/helpers'
import {
  Marks,
  fillEverything,
  referTo,
  sharedStage,
} from '#tests/functional/data_export_everything'
import { readZip } from '#tests/read_zip'

const PASSWORD = 'secret-password'
const LIMIT = 10_000_000

type Archive = {
  files: Map<string, Buffer>
  /** All of it, as somebody would search it. */
  text: string
  json: (file: ExportFile) => Record<string, any>
}

function open(zip: Buffer): Archive {
  const files = readZip(zip)
  return {
    files,
    text: [...files].map(([name, content]) => `${name}\n${content.toString('utf8')}`).join('\n'),
    json: (file) => JSON.parse(files.get(jsonName(file))!.toString('utf8')),
  }
}

async function archiveOf(user: { id: number }, files = LIMIT): Promise<Archive> {
  const path = app.makePath('tmp', `${randomUUID()}.zip`)
  await mkdir(app.makePath('tmp'), { recursive: true })
  await writeArchive(user.id, path, { files })
  const zip = await readFile(path)
  await rm(path)
  return open(zip)
}

/** The rows of a list, wherever it stands in a file. */
function rowsUnder(value: unknown, list: string): unknown[] {
  if (Array.isArray(value)) return value.flatMap((one) => rowsUnder(one, list))
  if (value === null || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([name, content]) => {
    const deeper = rowsUnder(content, list)
    if (name !== list || content === null) return deeper
    return [...(Array.isArray(content) ? content : [content]), ...deeper]
  })
}

test.group('Download my data: nothing is forgotten', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const describe = async () => {
    const { rows } = await db.rawQuery(
      `select c.table_name as table, c.column_name as column
       from information_schema.columns c
       join information_schema.tables t using (table_schema, table_name)
       where c.table_schema = 'public' and t.table_type = 'BASE TABLE'`
    )
    const tables = new Map<string, string[]>()
    for (const { table, column } of rows) {
      tables.set(table, [...(tables.get(table) ?? []), column])
    }
    return tables
  }

  test('somebody has decided about every table', async ({ assert }) => {
    const described = await describe()
    const tables = [...described.keys()]
    assert.isAbove(tables.length, 100)
    assert.deepEqual(
      tables.filter((table) => !(table in TABLES)),
      [],
      'These tables are new. Say in app/services/data_export/tables.ts whether they go into the archive (docs/data-export.md).'
    )
    assert.deepEqual(
      Object.keys(TABLES).filter((table) => !tables.includes(table)),
      [],
      'These tables are gone. Take their entries out of app/services/data_export/tables.ts.'
    )
  })

  test('and about every column of those that go into the archive', async ({ assert }) => {
    const tables = await describe()
    const forgotten: string[] = []
    const gone: string[] = []
    for (const [table, entry] of Object.entries(TABLES)) {
      for (const place of placesOf(entry)) {
        const known = [...understood(place), ...Object.keys(place.columns)]
        const real = tables.get(table)!
        forgotten.push(...real.filter((c) => !known.includes(c)).map((c) => `${table}.${c}`))
        gone.push(
          ...Object.keys(place.columns)
            .filter((c) => !real.includes(c))
            .map((c) => `${table}.${c}`)
        )
      }
    }
    assert.deepEqual(forgotten, [], 'Export these columns or say why not, in tables.ts.')
    assert.deepEqual(gone, [], 'These columns do not exist any more.')
  })

  test('no two columns of an entry get the same name', ({ assert }) => {
    const twice: string[] = []
    for (const [table, entry] of Object.entries(TABLES)) {
      for (const { columns, also = {}, list } of placesOf(entry)) {
        const names = Object.values(columns).flatMap((how) =>
          typeof how === 'string' ? [how] : isLeftOut(how) ? [] : [how.as]
        )
        const all = [...Object.keys(also), ...names]
        for (const name of all) {
          if (all.indexOf(name) !== all.lastIndexOf(name)) twice.push(`${table} ${list} ${name}`)
        }
      }
    }
    assert.deepEqual(twice, [])
  })

  test('a person with something in every table gets all of it, and nothing of the next', async ({
    assert,
  }) => {
    const { company, owner } = await createCompany({ name: 'Roofs & Co' })
    owner.fullName = 'COLLEAGUE-NAME'
    await owner.save()
    const job = await createJob(company)
    const stage = await sharedStage(company, job, owner)
    const ana = await createUser({ fullName: 'ANA-NAME', email: 'ana-mail@example.com' })
    const ben = await createUser({ fullName: 'BEN-NAME', email: 'ben-mail@example.com' })
    const marks = { ana: new Marks('ANA'), ben: new Marks('BEN') }
    const anas = await fillEverything(ana, stage, marks.ana)
    const bens = await fillEverything(ben, stage, marks.ben)
    // Each came through the link of the other, which neither may learn.
    await referTo(anas.application, bens.link)
    await referTo(bens.application, anas.link)

    const people = [
      { user: ana, own: marks.ana, other: 'BEN-', otherMail: ben.email },
      { user: ben, own: marks.ben, other: 'ANA-', otherMail: ana.email },
    ]
    for (const { user, own, other, otherMail } of people) {
      const archive = await archiveOf(user)

      assert.deepEqual(
        own.inside.filter((mark) => !archive.text.includes(mark)),
        [],
        'missing'
      )
      assert.deepEqual(
        own.outside.filter((mark) => archive.text.includes(mark)),
        [],
        'must not be in it'
      )
      for (const foreign of [
        other,
        otherMail,
        'COLLEAGUE-NAME',
        owner.email,
        user.password,
        'SPACE-CONNECTION',
        'SPACE-MODEL',
        'PROJECT-DESCRIPTION',
        'reviewing"',
      ]) {
        assert.notInclude(archive.text, foreign)
      }

      const empty = Object.entries(TABLES).flatMap(([table, entry]) =>
        placesOf(entry)
          // Files that are not made because of the switch have no rows to count.
          .filter(({ file }) => archive.files.has(jsonName(file)))
          .filter(({ file, list }) => !rowsUnder(archive.json(file), list).length)
          .map(({ list }) => `${table} (${list})`)
      )
      assert.deepEqual(empty, [], 'Give both people a row of these in data_export_everything.ts.')

      const [application] = archive.json('applications').applications
      assert.equal(application.advert, job.title)
      assert.equal(application.company, 'Roofs & Co')
      assert.lengthOf(archive.json('applications').applications, 1)
      assert.include(
        archive.files.get(application.cv.in_archive)!.toString(),
        'application-cv',
        'the copy of the application and not the CV of the profile'
      )
      assert.include(archive.files.get('files/cv/profile.pdf')!.toString(), 'profile-cv')
      assert.match(application.sent_at, /^2026-05-04T08:00:00\+00:00$/)
      assert.equal(archive.json('work').engagements[0].rates[0].per_hour, 42.5)
      assert.equal(archive.json('referrals').links[0].people_who_applied, 1)
      if (!INCLUDES_WHAT_WAS_WRITTEN) continue
      const [form] = archive.json('written').forms_about_talks
      assert.equal(form.corrections[0].is_now, 'Mostly shown')
      assert.equal(form.company, 'Roofs & Co')
    }
  })

  test('somebody with nothing gets files that say so', async ({ assert }) => {
    const user = await createUser({ fullName: '<b>Nobody</b> "Quote"' })
    const archive = await archiveOf(user)
    assert.deepEqual(archive.json('applications').applications, [])
    assert.isNull(archive.json('profile').profile)
    assert.equal(archive.json('account').account.name, user.fullName)
    assert.include(archive.files.get('README.html')!.toString(), '&lt;b&gt;Nobody&lt;/b&gt;')
    assert.notInclude(archive.files.get('README.html')!.toString(), '<b>Nobody')
    for (const name of archive.files.keys()) assert.match(name, /^[A-Za-z0-9_/.-]+$/)
  })
})

test.group('Download my data: what waits for its time', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function filled() {
    const { company, owner } = await createCompany()
    const stage = await sharedStage(company, await createJob(company), owner)
    const user = await createUser()
    const marks = new Marks('ANA')
    return { user, marks, company, stage, ...(await fillEverything(user, stage, marks)) }
  }
  const SCORES = ['score-reason', 'score-quote', 'correction"', 'score-before']

  test('scores are not in it while the company decides, and nothing says that there are any', async ({
    assert,
  }) => {
    const { user, application, card } = await filled()
    const set = (status: string) =>
      db.from('applications').where('id', application).update({ status })
    for (const status of ['new', 'reviewing', 'interview', 'offer']) {
      await set(status)
      const archive = await archiveOf(user)
      assert.deepEqual(archive.json('written').suggested_scores, [], status)
      assert.deepEqual(archive.json('written').corrected_by_a_person ?? [], [])
      for (const text of SCORES) assert.notInclude(archive.text, `ANA-in-${text}`)
    }

    // The company lets them read it before it decides.
    await db.from('interview_scorecards').where('id', card).update({ released_at: new Date() })
    const shown = await archiveOf(user)
    for (const text of SCORES) assert.include(shown.text, `ANA-in-${text}`)
  }).skip(!INCLUDES_WHAT_WAS_WRITTEN, 'The switch leaves out the file they are in')

  test('scores of a general interview wait for every open application that shows it', async ({
    assert,
  }) => {
    const { user, stage, company } = await filled()
    const general = await db.from('interviews').where('candidate_id', user.id).firstOrFail()
    const [card] = await db
      .table('interview_scorecards')
      .insert({
        interview_id: general.id,
        topics: JSON.stringify([
          { title: 'T', score: 2, gap: null, reason: 'GENERAL-REASON', quotes: [] },
        ]),
        scored_at: new Date(),
        tries: 1,
        created_at: new Date(),
      })
      .returning('id')
    await db.table('interview_score_corrections').insert({
      scorecard_id: card.id,
      company_id: company.id,
      topic: 0,
      score: 3,
      reason: 'GENERAL-CORRECTION',
      corrected_at: new Date(),
    })
    let archive = await archiveOf(user)
    assert.include(archive.text, 'GENERAL-REASON')
    assert.include(archive.text, 'GENERAL-CORRECTION')

    // The same company has another application, which does not show the interview.
    const [another] = await db
      .table('applications')
      .insert({
        job_id: stage.secondJob,
        candidate_id: user.id,
        candidate_name: 'x',
        status: 'new',
        fetchable: false,
        created_at: new Date(),
      })
      .returning('id')
    archive = await archiveOf(user)
    assert.include(archive.text, 'GENERAL-REASON')
    assert.notInclude(archive.text, 'GENERAL-CORRECTION')

    await db.table('application_general_interviews').insert({
      application_id: another.id,
      field: 'software',
      created_at: new Date(),
    })
    archive = await archiveOf(user)
    assert.notInclude(archive.text, 'GENERAL-REASON')
  }).skip(!INCLUDES_WHAT_WAS_WRITTEN, 'The switch leaves out the file they are in')

  test('an exercise that runs is not in it, neither text nor code', async ({ assert }) => {
    const { user, application } = await filled()
    await db.from('applications').where('id', application).update({ status: 'interview' })
    await db.from('coding_attempts').where('application_id', application).update({
      status: 'active',
    })
    const archive = await archiveOf(user)
    for (const text of ['exercise', 'code', 'run-code', 'run-result']) {
      assert.notInclude(archive.text, `ANA-in-${text}"`)
    }
    assert.equal(archive.json('applications').applications[0].coding_exercise.status, 'active')
  })

  test('an invitation to a company is only for an address that is confirmed', async ({
    assert,
  }) => {
    const { user } = await filled()
    const invitations = async () => {
      const archive = await archiveOf(user)
      return archive.json('account').invitations_to_join_a_company
    }
    assert.lengthOf(await invitations(), 1)
    user.emailVerifiedAt = null
    await user.save()
    assert.lengthOf(await invitations(), 0)
  })

  test('files above the limit become links that work, the smallest go in first', async ({
    assert,
    client,
  }) => {
    const { user, marks } = await filled()
    await writeFile(join(storageRoot(), marks.files.get('video')!), Buffer.alloc(5000, 'v'))
    const archive = await archiveOf(user, 1000)
    const [application] = archive.json('applications').applications
    const { video } = application.questions_on_video_or_in_writing.answers[0]
    assert.isNull(video.in_archive)
    assert.include(video.link, '/account/export/files/video/')
    assert.include(archive.files.get('README.html')!.toString(), video.link)
    assert.isTrue(archive.files.has(application.cv.in_archive))
    assert.isFalse([...archive.files.keys()].some((name) => name.includes('video')))

    const path = new URL(video.link).pathname
    const led = await client.get(path).loginAs(user)
    led.assertStatus(200)
    assert.equal(led.header('content-length'), '5000')
    const other = await client.get(path).loginAs(await createUser())
    other.assertStatus(404)
    const signedOut = await client.get(path).redirects(0)
    signedOut.assertStatus(302)
    const odd = await client.get('/account/export/files/constructor/1').loginAs(user)
    odd.assertStatus(404)
  })

  test('a file that the disk lost does not stop the rest', async ({ assert }) => {
    const { user, marks } = await filled()
    await rm(join(storageRoot(), marks.files.get('recording')!))
    const archive = await archiveOf(user)
    const [interview] = archive.json('interviews').interviews
    assert.isNull(interview.recordings[0].sound)
    assert.include(interview.recordings[0].written_down_as, 'transcript')
  })
})

test.group('Download my data: asking and getting it', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  // Archives are files, which no transaction takes back.
  group.each.teardown(() => rm(join(storageRoot(), 'exports'), { recursive: true, force: true }))

  type Client = Parameters<Parameters<typeof test>[1] & {}>[0]['client']
  const post = (client: Client, user: User, path: string, password = PASSWORD) =>
    client.post(path).form({ password }).withCsrfToken().loginAs(user).redirects(0)
  const ask = (client: Client, user: User, password?: string) =>
    post(client, user, '/account/export', password)
  const download = (client: Client, user: User, password?: string) =>
    post(client, user, '/account/export/download', password)
  const page = async (client: Client, user: User) => {
    const response = await client.get('/account/export').loginAs(user).withInertia()
    return response.inertiaProps as Record<string, any>
  }
  const state = async (client: Client, user: User) => {
    const props = await page(client, user)
    return props.state as string
  }
  const linkFor = async (client: Client, user: User) => {
    const response = await download(client, user)
    return response.header('location')!
  }
  const statusOf = async (client: Client, user: User, path: string) => {
    const response = await client.get(path).loginAs(user)
    return response.status()
  }
  const keys = () => readdir(join(storageRoot(), 'exports')).catch(() => [] as string[])
  const flashed = (response: ApiResponse) => response.flashMessages() as Record<string, any>

  async function ready(client: Client, user: User) {
    await ask(client, user)
    await drainJobs()
    return DataExport.findByOrFail('userId', user.id)
  }

  test('ask with the password, get an email, download with the password', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const user = await createUser()
    assert.equal(await state(client, user), 'none')

    const asked = await ask(client, user)
    asked.assertHeader('location', '/account/export')
    assert.equal(await state(client, user), 'waiting')
    const [result] = await drainJobs()
    assert.equal(result.result, 'made')
    mails.assertQueued(DataExportNotification, (message) => message.userId === user.id)
    mail.restore()

    const now = await page(client, user)
    assert.equal(now.state, 'ready')
    assert.isAbove(now.size, 1000)

    const allowed = await download(client, user)
    allowed.assertStatus(302)
    const got = await client.get(allowed.header('location')!).loginAs(user)
    got.assertStatus(200)
    got.assertHeader('content-type', 'application/zip')
    assert.match(got.header('content-disposition')!, /^attachment; filename="my-data-[\d-]+\.zip"$/)
    assert.include(got.header('cache-control')!, 'no-store')
    const row = await DataExport.findByOrFail('userId', user.id)
    const zip = await readFile(join(storageRoot(), row.fileKey!))
    assert.equal(got.header('content-length'), String(zip.length))
    assert.equal(open(zip).json('account').account.email, user.email)

    const part = await client
      .get(allowed.header('location')!)
      .loginAs(user)
      .header('range', 'bytes=0-1')
    part.assertStatus(206)
    assert.equal(part.header('content-range'), `bytes 0-1/${zip.length}`)

    const log = await db.from('audit_logs').where('actor_id', user.id).orderBy('id')
    assert.deepEqual(
      log.map((entry) => entry.action),
      ['account.export_ask', 'account.export_download']
    )
    assert.deepEqual(log[1].meta, {})
  })

  test('a session without the password gets nothing', async ({ client, assert }) => {
    const user = await createUser()
    const wrong = await ask(client, user, 'guess')
    assert.property(flashed(wrong).errorsBag, 'password')
    assert.isNull(await DataExport.findBy('userId', user.id))
    // The mistake did not cost the hour.
    await ready(client, user)
    const refused = await download(client, user, 'guess')
    assert.property(flashed(refused).errorsBag, 'password')
    assert.notInclude(refused.header('location') ?? '', 'signature')
    const bare = await client.get('/account/export/archive').loginAs(user)
    bare.assertStatus(404)
  })

  test('the link is for its owner only, and for minutes', async ({ client, assert }) => {
    const user = await createUser()
    await ready(client, user)
    const link = await linkFor(client, user)
    const other = await createUser()
    await ready(client, other)
    assert.equal(await statusOf(client, other, link), 404)
    const signedOut = await client.get(link).redirects(0)
    assert.include(signedOut.header('location')!, '/login')
    assert.equal(await statusOf(client, user, `${link}0`), 404)
    assert.equal(await statusOf(client, user, link.replace(/export=\d+/, 'export=1')), 404)
  })

  test('one an hour, and the new one takes the place of the old', async ({ client, assert }) => {
    const user = await createUser()
    const first = await ready(client, user)
    const again = await ask(client, user)
    assert.match(flashed(again).error, /once an hour. Try again in (59|60) minutes/)
    assert.isNotNull(await DataExport.find(first.id))

    await db
      .from('data_exports')
      .where('id', first.id)
      .update({ asked_at: DateTime.now().minus({ minutes: 61 }).toJSDate() })
    const second = await ready(client, user)
    assert.notEqual(second.id, first.id)
    assert.deepEqual(await keys(), [second.fileKey!.replace('exports/', '')])
  })

  test('two clicks make one', async ({ client, assert }) => {
    const user = await createUser()
    await ask(client, user)
    const again = await ask(client, user)
    assert.include(flashed(again).error, 'already')
    assert.lengthOf(await db.from('background_jobs').where('kind', 'data_export'), 1)
  })

  test('guessing the password is stopped', async ({ client, assert }) => {
    const user = await createUser()
    for (let i = 0; i < 10; i++) await download(client, user, 'guess')
    const stopped = await download(client, user)
    assert.notInclude(stopped.header('location') ?? '', 'signature')
  })

  test('one that fails says so, leaves no file and does not cost the hour', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const user = await createUser()
    // A file where the folder should be.
    await rm(join(storageRoot(), 'exports'), { recursive: true, force: true })
    await writeFile(join(storageRoot(), 'exports'), '')
    await ask(client, user)
    await drainJobs()
    assert.equal(await state(client, user), 'waiting', 'it is tried again')
    await drainJobs(DateTime.now().plus({ minutes: 2 }))
    await drainJobs(DateTime.now().plus({ minutes: 30 }))
    assert.equal(await state(client, user), 'failed')
    mails.assertQueued(DataExportNotification, (message) =>
      message.subject.includes('could not be put together')
    )
    mail.restore()

    await rm(join(storageRoot(), 'exports'))
    const row = await ready(client, user)
    assert.equal(row.status, 'ready')
  })

  test('it is deleted after some days, and what a dead worker left as well', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const row = await ready(client, user)
    const link = await linkFor(client, user)
    const left = join(storageRoot(), 'exports', `${randomUUID()}.zip`)
    const fresh = join(storageRoot(), 'exports', `${randomUUID()}.zip`)
    await writeFile(left, 'half')
    await writeFile(fresh, 'half')
    const old = new Date(Date.now() - 25 * 3_600_000)
    await utimes(left, old, old)
    await utimes(join(storageRoot(), row.fileKey!), old, old)

    assert.equal(await sweepExports(), 1)
    assert.sameMembers(await keys(), [
      row.fileKey!.replace('exports/', ''),
      fresh.split('/').at(-1)!,
    ])

    const late = DateTime.now().plus({ days: EXPORT_KEEP_DAYS, minutes: 1 })
    await db.from('data_exports').where('id', row.id).update({ expires_at: new Date() })
    assert.equal(await state(client, user), 'none')
    assert.equal(await statusOf(client, user, link), 404)
    assert.equal(await sweepExports(late), 2)
    assert.isNull(await DataExport.find(row.id))
    assert.deepEqual(await keys(), [])
  })

  test('deleting the account deletes the archive and its log', async ({ client, assert }) => {
    const user = await createUser()
    await ready(client, user)
    assert.lengthOf(await keys(), 1)
    await post(client, user, '/account/delete')
    assert.lengthOf(await keys(), 0)
    assert.lengthOf(await db.from('audit_logs').where('actor_email', user.email), 0)
  })

  test('an account that goes while its archive is made leaves none', async ({ client, assert }) => {
    const user = await createUser()
    await ask(client, user)
    const job = await db.from('background_jobs').where('kind', 'data_export').firstOrFail()
    await db.from('users').where('id', user.id).delete()
    assert.isNotNull(job)
    await drainJobs()
    assert.lengthOf(await keys(), 0)
  })

  test('employers and admins are told what there is and whom to ask', async ({
    client,
    assert,
  }) => {
    const { owner } = await createCompany()
    for (const user of [owner, await createUser({ role: 'admin' })]) {
      const account = await client.get('/account').loginAs(user).withInertia()
      assert.equal((account.inertiaProps as any).contact, 'jobs@example.com')
      const led = await client.get('/account/export').loginAs(user).redirects(0)
      led.assertHeader('location', '/account')
      await ask(client, user)
      assert.isNull(await DataExport.findBy('userId', user.id))
    }
  })

  test('the CV of an application stays the one that was sent', async ({ client, assert }) => {
    const { company } = await createCompany()
    const user = await createUser()
    const application = await createApplication(await createJob(company), user)
    const marks = new Marks('ANA')
    application.cvPath = await marks.file('cvs', 'pdf', 'sent')
    await application.save()
    await db.table('candidate_profiles').insert({
      user_id: user.id,
      cv_path: await marks.file('cvs', 'pdf', 'newer'),
      created_at: new Date(),
    })
    const row = await ready(client, user)
    const archive = open(await readFile(join(storageRoot(), row.fileKey!)))
    const [sent] = archive.json('applications').applications
    assert.include(archive.files.get(sent.cv.in_archive)!.toString(), 'ANA-in-sent')
  })
})
