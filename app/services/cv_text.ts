import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import type { Readable } from 'node:stream'
import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import { hasReadableText, readPages, withoutPrivateDetails, type PdfPage } from '#domain/cv_text'
import { readCv } from '#services/cv_storage'

export const PDF_LIMITS = {
  pages: 15,
  characters: 40_000,
  /** Pieces of text; a page has a few hundred. */
  pieces: 20_000,
  seconds: 20,
  /** 2 KB can unpack to gigabytes, and those are outside the heap of Node. */
  megabytes: 512,
  atOnce: 2,
}

const PROBLEMS = {
  no_text:
    'There is no text in this PDF, so it is probably a scan or a picture. Export your CV as PDF from the program you wrote it in and upload that.',
  encrypted: 'This PDF needs a password. Save it without one and upload it again.',
  broken: 'This PDF cannot be read. Export your CV as PDF once more and upload that.',
  too_big: 'This PDF takes too long to read. A simpler file, without large pictures, may help.',
} as const

/** Nothing to work with. The message is for the candidate. */
export class CvUnreadable extends Error {
  constructor(readonly reason: keyof typeof PROBLEMS) {
    super(PROBLEMS[reason])
  }
}

type ReaderAnswer = { error: 'encrypted' | 'broken' } | { pages: PdfPage[]; cut: boolean }

/**
 * The text of a stored CV in reading order, without what is nobody's business
 * (see withoutPrivateDetails). `cut` says that the CV is longer than what is
 * read.
 */
export async function readCvText(key: string): Promise<{ text: string; cut: boolean }> {
  const { text, cut } = await readPdfText(() => readCv(key))
  return { text: withoutPrivateDetails(text), cut }
}

/**
 * The same for any other PDF that somebody uploaded, with all that it says. No
 * other code opens a PDF. The messages of CvUnreadable are about a CV; the
 * reason is what others go by.
 */
export async function readPdfText(open: () => Readable): Promise<{ text: string; cut: boolean }> {
  const release = await turn()
  let answer: ReaderAnswer
  try {
    answer = await runReader(open)
  } finally {
    release()
  }
  if ('error' in answer) throw new CvUnreadable(answer.error)
  // Some single characters turn into many when they are normalised.
  const text = readPages(answer.pages).slice(0, PDF_LIMITS.characters)
  if (!hasReadableText(text)) throw new CvUnreadable('no_text')
  return { text, cut: answer.cut }
}

/** So that many uploads at once cannot take the whole machine. */
let running = 0
const waiting: Array<() => void> = []
async function turn() {
  if (running >= PDF_LIMITS.atOnce) await new Promise<void>((resolve) => waiting.push(resolve))
  else running++
  return () => {
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

/**
 * Runs pdf_reader.mjs on one file. Its environment is empty: the keys of this
 * app are none of its business.
 */
function runReader(open: () => Readable): Promise<ReaderAnswer> {
  const { pages, pieces, characters, seconds, megabytes } = PDF_LIMITS
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        '--max-old-space-size=256',
        app.makePath('app/services/pdf_reader.mjs'),
        ...[pages, pieces, characters].map(String),
      ],
      { env: {}, stdio: ['pipe', 'pipe', 'ignore'] }
    )

    let stopped = false
    const stop = () => {
      stopped = true
      child.kill('SIGKILL')
    }
    const timer = setTimeout(stop, seconds * 1000)
    const watch = setInterval(async () => {
      if ((await memoryOf(child.pid)) > megabytes) stop()
    }, 50)

    const chunks: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))

    const file = open()
    // The reader may be gone before it has read everything.
    child.stdin.on('error', () => file.destroy())
    file.on('error', (error) => {
      logger.warn({ err: error }, 'could not open a pdf to read it')
      child.kill('SIGKILL')
    })
    file.pipe(child.stdin)

    const finish = () => {
      clearTimeout(timer)
      clearInterval(watch)
      file.destroy()
    }
    child.on('error', (error) => {
      finish()
      reject(error)
    })
    child.on('close', (code, signal) => {
      finish()
      if (stopped) {
        logger.warn({ seconds, megabytes }, 'reading a pdf was stopped at its limits')
        return reject(new CvUnreadable('too_big'))
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        logger.warn({ code, signal }, 'the pdf reader ended without an answer')
        reject(new CvUnreadable('broken'))
      }
    })
  })
}

/**
 * Megabytes a process holds. Zero where there is no /proc: a Mac used for
 * development has the time limit only.
 */
async function memoryOf(pid: number | undefined) {
  try {
    const statm = await readFile(`/proc/${pid}/statm`, 'utf8')
    return (Number(statm.split(' ')[1]) * 4096) / 1024 / 1024
  } catch {
    return 0
  }
}
