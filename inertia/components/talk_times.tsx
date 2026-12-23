import { ZoneField } from '~/components/time_zone'
import { Button, Select, TextInput } from '~/components/ui'
import { formatTimeZone, isCalendarDate, isTimeZone } from '@domain/availability'
import { dayIn, formatDay, formatOffset, formatSpan, formatZone } from '@domain/local_time'
import { TALK_LIMITS, readTime, type TypedTime } from '@domain/talk'

export type TimesForm = { zone: string; times: TypedTime[] }

/** An empty row; the day stays, because times are often on the same one. */
export const nextTime = (times: TypedTime[]): TypedTime => ({
  date: times.at(-1)?.date ?? '',
  time: '',
})

/**
 * Days and times as the clocks show them in one zone. Each row says at once
 * what it means, for the applicant as well if their zone is known.
 */
export default function TimesFields(props: {
  value: TimesForm
  onChange: (value: Partial<TimesForm>) => void
  minutes: number
  applicantZone: string | null
  errors: Record<string, string | undefined>
}) {
  const { value, onChange, minutes, applicantZone, errors } = props
  const { zone, times } = value
  const now = new Date()
  const set = (index: number, patch: Partial<TypedTime>) =>
    onChange({ times: times.map((row, i) => (i === index ? { ...row, ...patch } : row)) })

  return (
    <div className="space-y-4">
      <ZoneField
        label="Time zone of these times"
        value={zone}
        onChange={(next) => onChange({ zone: next })}
        error={errors.zone}
      />
      <ul className="space-y-3">
        {times.map((row, index) => {
          const typed = row.date !== '' && row.time !== ''
          const read = typed ? readTime(row, zone, now) : null
          const problem = read && 'problem' in read ? read : null
          const at = read && 'at' in read ? read.at : null
          const end = at && new Date(at.getTime() + minutes * 60_000)
          const twice = typed ? readTime({ ...row, turn: null }, zone, now) : null
          const turns = twice && 'twice' in twice ? twice.twice : undefined
          const error = problem?.problem ?? errors[`times.${index}`]
          return (
            <li key={index} className="rounded-md border border-slate-200 p-3">
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-sm font-medium text-slate-700">
                  Day
                  <TextInput
                    type="date"
                    id={`times.${index}.date`}
                    aria-describedby={`times.${index}.meaning`}
                    className="mt-1"
                    min={dayIn(zone, now)}
                    value={row.date}
                    onChange={(e) => set(index, { date: e.target.value, turn: null })}
                    required
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Time
                  <TextInput
                    type="time"
                    id={`times.${index}.time`}
                    aria-describedby={`times.${index}.meaning`}
                    className="mt-1"
                    value={row.time}
                    onChange={(e) => set(index, { time: e.target.value.slice(0, 5), turn: null })}
                    required
                  />
                </label>
                {turns ? (
                  <label className="text-sm font-medium text-slate-700">
                    Which one
                    <Select
                      id={`times.${index}.turn`}
                      className="mt-1"
                      value={row.turn ?? ''}
                      onChange={(e) =>
                        set(index, { turn: (e.target.value || null) as TypedTime['turn'] })
                      }
                    >
                      <option value="">Please choose</option>
                      <option value="first">The first, {turns[0]}</option>
                      <option value="second">The second, {turns[1]}</option>
                    </Select>
                  </label>
                ) : null}
                {times.length > 1 ? (
                  <Button
                    type="button"
                    variant="link"
                    className="py-2"
                    aria-label={`Remove time ${index + 1}`}
                    onClick={() => onChange({ times: times.filter((_, i) => i !== index) })}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
              <div id={`times.${index}.meaning`} aria-live="polite">
                {error ? (
                  <p className="mt-2 text-sm text-red-700">{error}</p>
                ) : at && end ? (
                  <p className="mt-2 text-xs text-slate-500">
                    {formatDay(at, zone)}, {formatSpan(at, end, zone)} {formatOffset(at, zone)}
                    {applicantZone && isTimeZone(applicantZone) && applicantZone !== zone
                      ? `. For the applicant: ${formatDay(at, applicantZone)}, ${formatSpan(at, end, applicantZone)}, ${formatZone(at, applicantZone)}`
                      : ''}
                  </p>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
      {errors.times ? <p className="text-sm text-red-700">{errors.times}</p> : null}
      {times.length < TALK_LIMITS.times ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => onChange({ times: [...times, nextTime(times)] })}
        >
          Add a time
        </Button>
      ) : null}
      <p className="text-xs text-slate-500">
        {applicantZone
          ? `The applicant works in ${formatTimeZone(applicantZone)}.`
          : 'The applicant has not said in which time zone they work. They see the times in their own.'}
      </p>
    </div>
  )
}

/** Whether every row means a moment, so that sending makes sense. */
export function timesAreClear({ zone, times }: TimesForm) {
  const now = new Date()
  return times.every((row) => isCalendarDate(row.date) && 'at' in readTime(row, zone, now))
}
