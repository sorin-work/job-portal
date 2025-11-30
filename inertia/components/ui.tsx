import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react'

export function cx(...names: Array<string | false | null | undefined>) {
  return names.filter(Boolean).join(' ')
}

export function Field(props: {
  label: string
  name: string
  error?: string
  hint?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={props.name} className="block text-sm font-medium text-slate-700">
        {props.label}
      </label>
      {props.children}
      {props.hint && !props.error ? <p className="text-xs text-slate-500">{props.hint}</p> : null}
      {props.error ? (
        <p id={`${props.name}-error`} className="text-sm text-red-700">
          {props.error}
        </p>
      ) : null}
    </div>
  )
}

const inputClass =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600 disabled:bg-slate-100'

export function TextInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input id={props.name} {...props} className={cx(inputClass, className)} />
}

export function TextArea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea id={props.name} {...props} className={cx(inputClass, className)} />
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select id={props.name} {...props} className={cx(inputClass, className)} />
}

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'link'
}) {
  const styles = {
    primary: 'bg-brand-600 text-white hover:bg-brand-700',
    secondary: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50',
    danger: 'bg-red-700 text-white hover:bg-red-800',
    link: 'text-brand-700 underline-offset-2 hover:underline px-0 py-0',
  }
  return (
    <button
      type="submit"
      {...props}
      className={cx(
        'inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium disabled:opacity-60',
        styles[variant],
        className
      )}
    />
  )
}

export function Alert(props: { kind: 'success' | 'error' | 'info'; children: ReactNode }) {
  const styles = {
    success: 'border-green-200 bg-green-50 text-green-900',
    error: 'border-red-200 bg-red-50 text-red-900',
    info: 'border-brand-100 bg-brand-50 text-brand-800',
  }
  return (
    <div
      role={props.kind === 'error' ? 'alert' : 'status'}
      className={cx('rounded-md border px-4 py-3 text-sm', styles[props.kind])}
    >
      {props.children}
    </div>
  )
}

export function Card(props: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cx('rounded-lg border border-slate-200 bg-white p-6 shadow-sm', props.className)}
    >
      {props.children}
    </div>
  )
}
