import { Link } from '@inertiajs/react'
import { useId, useState, type PointerEvent, type ReactNode } from 'react'
import { STAGE_LABELS } from '@domain/pipeline'
import type { MonthNumbers, StageNumbers } from '@domain/hiring_report'
import { monthText } from '@domain/llm_usage'
import { SMALL_GROUP, timeText } from '@domain/waiting_times'

/**
 * Charts for "Where hiring gets stuck": plain SVG with sizes in percent, so
 * they fit any width and their text keeps its size. Every chart is a picture
 * for a screen reader and has a table with the same numbers next to it; the
 * fills differ in lightness and pattern, not only in colour.
 */

const BLUE = '#1f5fbf'
const PALE = '#d9eaff'
const GREY = '#94a3b8'
const WHITE = '#ffffff'
const EDGE = '#64748b'
const GRID = '#e2e8f0'
const AXIS = '#94a3b8'

/** On the dashboard, under the applicants by stage. */
export function HiringLink() {
  return (
    <p className="mt-4 border-t border-slate-100 pt-3 text-sm">
      <Link href="/employer/hiring" className="text-brand-700 hover:underline">
        Where hiring gets stuck
      </Link>
      <span className="text-slate-600">: days per stage, and who waits now</span>
    </p>
  )
}

function Hatch({ id }: { id: string }) {
  return (
    <pattern
      id={id}
      width="6"
      height="6"
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(45)"
    >
      <rect width="6" height="6" fill={PALE} />
      <rect width="2.5" height="6" fill={BLUE} />
    </pattern>
  )
}

type Tip = { x: number; y: number; title: string; lines: string[] }

/** What a mark says when the pointer is on it. The tables say the same. */
function useTip() {
  const [tip, setTip] = useState<Tip | null>(null)
  const show = (title: string, lines: string[]) => ({
    onPointerMove: (event: PointerEvent) =>
      setTip({ x: event.clientX, y: event.clientY, title, lines }),
    onPointerLeave: () => setTip(null),
  })
  // Kept inside the window: to the left of the pointer in its right half.
  const right = tip !== null && tip.x > window.innerWidth / 2
  const box = tip ? (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed z-10 max-w-60 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 shadow-md"
      style={{
        top: tip.y + 14,
        ...(right ? { right: window.innerWidth - tip.x + 12 } : { left: tip.x + 12 }),
      }}
    >
      <p>{tip.title}</p>
      {tip.lines.map((line) => (
        <p key={line} className="font-semibold text-slate-900">
          {line}
        </p>
      ))}
    </div>
  ) : null
  return { show, box }
}

/** A round number at or above the largest value, with one tick in the middle. */
function niceTop(value: number) {
  if (value <= 2) return 2
  const step = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 4, 6, 8, 10].map((factor) => factor * step).find((top) => top >= value)!
}

/** Rows of a bar chart share one scale and one column for the names. */
const rowClass = 'grid grid-cols-[5.5rem_1fr] items-center gap-x-3 sm:grid-cols-[7rem_1fr]'

/**
 * Half of the applicants had left after the bar, four in five after the thin
 * line under it. A hatched bar means that it takes longer and nobody knows how long.
 */
export function StageDaysChart({ stages }: { stages: StageNumbers[] }) {
  const id = useId()
  const { show, box } = useTip()
  const longest = Math.max(
    ...stages.map(({ times }) => Math.max(times.half?.days ?? 0, times.slow?.days ?? 0))
  )
  const top = niceTop(longest)
  const at = (days: number) => `${(days / top) * 99}%`
  const label = stages
    .map(({ stage, times }) => `${STAGE_LABELS[stage]}: ${timeText(times.half)}`)
    .join('; ')
  const hatched = stages.some(({ times }) => times.half?.more)
  const lines = stages.some(({ times }) => times.slow)

  return (
    <figure>
      <div role="img" aria-label={`Days until half of the applicants had left. ${label}.`}>
        {stages.map(({ stage, times }) => {
          const { half, slow, count } = times
          const name = STAGE_LABELS[stage]
          return (
            <div key={stage} className={rowClass}>
              <span className="text-sm">{name}</span>
              {/* The number stands to the right of its bar, in the padding if need be. */}
              <div className={hatched ? 'pr-32' : 'pr-20'}>
                <svg
                  width="100%"
                  height="40"
                  className="overflow-visible"
                  {...(half
                    ? show(`${name}, ${count} ${count === 1 ? 'applicant' : 'applicants'}`, [
                        `Half: ${timeText(half)}`,
                        ...(slow ? [`Four in five: ${timeText(slow)}`] : []),
                      ])
                    : {})}
                >
                  <defs>
                    <Hatch id={`${id}${stage}`} />
                  </defs>
                  <rect width="100%" height="40" fill="transparent" />
                  {half ? (
                    // An svg of its own cuts off the left end, which is not round.
                    <svg width="100%" height="40">
                      <rect
                        x="-4"
                        y="6"
                        height="16"
                        rx="4"
                        fill={half.more ? `url(#${id}${stage})` : BLUE}
                        style={{ width: `calc(${at(half.days)} + 6px)` }}
                      />
                      {slow ? (
                        <g stroke={EDGE} strokeWidth="2">
                          <line x1="0" x2={at(slow.days)} y1="29" y2="29" />
                          <line
                            x1={at(slow.days)}
                            x2={at(slow.days)}
                            y1="24"
                            y2="34"
                            strokeDasharray={slow.more ? '2 2' : undefined}
                          />
                        </g>
                      ) : null}
                    </svg>
                  ) : null}
                  <line x1="0.5" x2="0.5" y1="0" y2="40" stroke={AXIS} />
                  <text
                    x={at(half?.days ?? 0)}
                    y="14"
                    dx="10"
                    dominantBaseline="central"
                    className="fill-slate-700 text-sm"
                  >
                    {half ? timeText(half) : 'nobody yet'}
                  </text>
                </svg>
              </div>
            </div>
          )
        })}
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
        <Key fill={BLUE}>Half had left</Key>
        {hatched ? <Key hatch>More than this, too many still wait</Key> : null}
        {lines ? (
          <span className="flex items-center gap-1.5">
            <svg width="18" height="12" aria-hidden="true">
              <path d="M0 6H16M16 1V11" stroke={EDGE} strokeWidth="2" />
            </svg>
            Four in five had left
          </span>
        ) : null}
      </figcaption>
      {box}
    </figure>
  )
}

function Key(props: { fill?: string; edge?: boolean; hatch?: boolean; children: ReactNode }) {
  const id = useId()
  return (
    <span className="flex items-center gap-1.5">
      <svg width="12" height="12" aria-hidden="true">
        {props.hatch ? (
          <defs>
            <Hatch id={id} />
          </defs>
        ) : null}
        <rect
          x="0.5"
          y="0.5"
          width="11"
          height="11"
          rx="2"
          fill={props.hatch ? `url(#${id})` : props.fill}
          stroke={props.edge ? EDGE : 'none'}
        />
      </svg>
      {props.children}
    </span>
  )
}

const PARTS = [
  { key: 'wentOn', label: 'Went on', fill: BLUE },
  { key: 'open', label: 'Not decided yet', hatch: true },
  { key: 'rejected', label: 'Rejected', fill: GREY },
  { key: 'left', label: 'Withdrew', fill: WHITE, edge: true },
] as const

/** What became of everyone who came into a stage. The parts add up to the bar. */
export function WentOnChart({ stages }: { stages: StageNumbers[] }) {
  const id = useId()
  const { show, box } = useTip()
  const top = Math.max(1, ...stages.map((row) => row.came))
  const label = stages
    .map(
      (row) =>
        `${STAGE_LABELS[row.stage]}: ${PARTS.map((part) => `${part.label.toLowerCase()} ${row[part.key]}`).join(', ')}`
    )
    .join('; ')

  return (
    <figure>
      <div role="img" aria-label={`What became of the applicants in each stage. ${label}.`}>
        {stages.map((row) => {
          let start = 0
          return (
            <div key={row.stage} className={rowClass}>
              <span className="text-sm">{STAGE_LABELS[row.stage]}</span>
              <div className="pr-16">
                <svg width="100%" height="34" className="overflow-visible">
                  <defs>
                    <Hatch id={`${id}${row.stage}`} />
                  </defs>
                  <line x1="0.5" x2="0.5" y1="0" y2="34" stroke={AXIS} />
                  {PARTS.filter((part) => row[part.key] > 0).map((part) => {
                    const x = (start / top) * 100
                    const width = (row[part.key] / top) * 100
                    start += row[part.key]
                    const edge = 'edge' in part
                    return (
                      <svg
                        key={part.key}
                        x={`${x}%`}
                        width={`${width}%`}
                        height="34"
                        {...show(`${STAGE_LABELS[row.stage]}, ${row.came} applicants`, [
                          `${part.label}: ${row[part.key]}`,
                        ])}
                      >
                        <rect width="100%" height="34" fill="transparent" />
                        <rect
                          x={edge ? 1.5 : 1}
                          y={edge ? 9.5 : 9}
                          height={edge ? 15 : 16}
                          fill={'hatch' in part ? `url(#${id}${row.stage})` : part.fill}
                          stroke={edge ? EDGE : 'none'}
                          // Two pixels of white between the parts, and one part
                          // of thousands is still a line.
                          style={{ width: `max(1px, calc(100% - ${edge ? 3 : 2}px))` }}
                        />
                      </svg>
                    )
                  })}
                  <text
                    x={`${(row.came / top) * 100}%`}
                    y="17"
                    dx="8"
                    dominantBaseline="central"
                    className="fill-slate-700 text-sm"
                  >
                    {row.came.toLocaleString('en-GB')}
                  </text>
                </svg>
              </div>
            </div>
          )
        })}
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
        {PARTS.map((part) => (
          <Key
            key={part.key}
            hatch={'hatch' in part}
            edge={'edge' in part}
            fill={'fill' in part ? part.fill : undefined}
          >
            {part.label}
          </Key>
        ))}
      </figcaption>
      {box}
    </figure>
  )
}

const HEIGHT = 120

const shortMonth = (month: string) => monthText(month).slice(0, 3)
/** Over more than a year "Jun" is not enough. */
const longMonth = (month: string) => `${shortMonth(month)} ${month.slice(0, 4)}`

type Column = { month: string; value: number | null; text: string; careful?: boolean }

/** One number per month, as columns. */
function MonthColumns(props: { title: string; note: string; columns: Column[] }) {
  const id = useId()
  const { show, box } = useTip()
  const { columns } = props
  const top = niceTop(Math.max(...columns.map((column) => column.value ?? 0)))
  const band = 100 / columns.length
  // Every month has a name while there are few; later ones have no room for it.
  const long = columns.length > 12
  const every = long ? Math.ceil(columns.length / 3) : columns.length > 6 ? 3 : 1
  const label = columns.map((column) => `${monthText(column.month)}: ${column.text}`).join('; ')

  return (
    <figure className="min-w-0">
      <figcaption className="mb-2">
        <span className="block text-sm font-medium">{props.title}</span>
        <span className="text-xs text-slate-600">{props.note}</span>
      </figcaption>
      <div role="img" aria-label={`${props.title}. ${label}.`} className="flex gap-2">
        <svg width="38" height={HEIGHT + 26} className="shrink-0 fill-slate-600 text-xs">
          {[top, top / 2, 0].map((tick) => (
            <text
              key={tick}
              x="38"
              y={8 + HEIGHT - (tick / top) * HEIGHT}
              textAnchor="end"
              dominantBaseline="central"
              className="tabular-nums"
            >
              {tick.toLocaleString('en-GB')}
            </text>
          ))}
        </svg>
        <svg
          width="100%"
          height={HEIGHT + 26}
          className="min-w-0 overflow-visible fill-slate-600 text-xs"
        >
          <defs>
            <Hatch id={id} />
          </defs>
          {[1, 0.5].map((part) => (
            <line
              key={part}
              x1="0"
              x2="100%"
              y1={8.5 + HEIGHT * (1 - part)}
              y2={8.5 + HEIGHT * (1 - part)}
              stroke={GRID}
            />
          ))}
          {/* Cut off at the axis, so that only the upper corners are round. */}
          <svg y="8" width="100%" height={HEIGHT}>
            {columns.map((column, index) => {
              const height = ((column.value ?? 0) / top) * HEIGHT
              return (
                <svg
                  key={column.month}
                  x={`${index * band}%`}
                  width={`${band}%`}
                  height={HEIGHT}
                  {...show(monthText(column.month), [column.text])}
                >
                  <rect width="100%" height={HEIGHT} fill="transparent" />
                  {height > 0 ? (
                    <rect
                      x="20%"
                      width="60%"
                      y={HEIGHT - Math.max(2, height)}
                      height={height + 8}
                      rx="4"
                      // Not wider than a bar should be when there are few months.
                      style={{ x: 'calc(50% - min(30%, 12px))', width: 'min(60%, 24px)' }}
                      fill={column.careful ? `url(#${id})` : BLUE}
                    />
                  ) : null}
                </svg>
              )
            })}
          </svg>
          <line x1="0" x2="100%" y1={8.5 + HEIGHT} y2={8.5 + HEIGHT} stroke={AXIS} />
          {columns.map((column, index) =>
            (columns.length - 1 - index) % every === 0 ? (
              <text
                key={column.month}
                // A long name under the last month would leave the card.
                x={`${long && index === columns.length - 1 ? 100 : (index + 0.5) * band}%`}
                y={HEIGHT + 23}
                textAnchor={long && index === columns.length - 1 ? 'end' : 'middle'}
              >
                {long ? longMonth(column.month) : shortMonth(column.month)}
              </text>
            ) : null
          )}
        </svg>
      </div>
      {box}
    </figure>
  )
}

/** Three small charts with the same months, each with a scale of its own. */
export function MonthCharts({ months }: { months: MonthNumbers[] }) {
  const many = (count: number, word: string) => `${count.toLocaleString('en-GB')} ${word}`
  const careful = (month: MonthNumbers) =>
    month.stages.new.count < SMALL_GROUP || month.stages.new.half?.more === true
  return (
    <>
      <div className="grid gap-8 md:grid-cols-3">
        <MonthColumns
          title="Applications"
          note="By the month they came in"
          columns={months.map((row) => ({
            month: row.month,
            value: row.applied,
            text: many(row.applied, row.applied === 1 ? 'application' : 'applications'),
          }))}
        />
        <MonthColumns
          title="Hires"
          note="By the month of the hire"
          columns={months.map((row) => ({
            month: row.month,
            value: row.hired,
            text: many(row.hired, row.hired === 1 ? 'hire' : 'hires'),
          }))}
        />
        <MonthColumns
          title="Days until half had left New"
          note="By the month they applied"
          columns={months.map((row) => {
            const { half, count } = row.stages.new
            return {
              month: row.month,
              value: half?.days ?? null,
              careful: careful(row),
              text: half
                ? `${timeText(half)} (${count} ${count === 1 ? 'applicant' : 'applicants'})`
                : 'nobody applied',
            }
          })}
        />
      </div>
      {months.some((row) => row.stages.new.half && careful(row)) ? (
        <p className="mt-3 text-xs text-slate-600">
          <Key hatch>
            Read with care: fewer than {SMALL_GROUP} applicants, or it takes longer than this
          </Key>
        </p>
      ) : null}
    </>
  )
}
