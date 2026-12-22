/** What goes to the company with a yes besides name and email. */
export default function ShareChoices(props: {
  phone: string | null
  cvName: string | null
  value: { phone: boolean; cv: boolean }
  onChange: (value: { phone: boolean; cv: boolean }) => void
}) {
  const { value } = props
  return (
    <>
      {props.phone ? (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.phone}
            onChange={(e) => props.onChange({ ...value, phone: e.target.checked })}
          />
          Share my phone number too ({props.phone})
        </label>
      ) : null}
      {props.cvName ? (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.cv}
            onChange={(e) => props.onChange({ ...value, cv: e.target.checked })}
          />
          Share my CV too ({props.cvName})
        </label>
      ) : null}
    </>
  )
}
