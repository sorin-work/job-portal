import { Select } from '~/components/ui'
import { ROLE_LABELS, ROLE_TEXT, TEAM_ROLES, type TeamRole } from '@domain/team_rights'

/** The choice of a role with what it means below. */
export function RoleSelect(props: {
  name: string
  value: TeamRole
  onChange: (role: TeamRole) => void
}) {
  return (
    <>
      <Select
        name={props.name}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value as TeamRole)}
      >
        {TEAM_ROLES.map((role) => (
          <option key={role} value={role}>
            {ROLE_LABELS[role]}
          </option>
        ))}
      </Select>
      <p className="text-xs text-slate-500">{ROLE_TEXT[props.value]}</p>
    </>
  )
}
