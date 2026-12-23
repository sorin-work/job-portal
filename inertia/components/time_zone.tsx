import { useMemo } from 'react'
import { formatTimeZone, timeZones } from '@domain/availability'
import { Field, Select } from '~/components/ui'

/** The zone of this device. */
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

/** The zone in which times are shown or typed, always with its name. */
export function ZoneField(props: {
  label: string
  value: string
  onChange: (zone: string) => void
  error?: string
}) {
  const { value, onChange } = props
  const zones = useMemo(
    // A browser can know a zone by its older name.
    () => [...new Set([...timeZones(), deviceZone(), value])].sort(),
    [value]
  )
  return (
    <Field label={props.label} name="zone" error={props.error}>
      <Select name="zone" value={value} onChange={(e) => onChange(e.target.value)}>
        {zones.map((zone) => (
          <option key={zone} value={zone}>
            {formatTimeZone(zone)}
          </option>
        ))}
      </Select>
    </Field>
  )
}
