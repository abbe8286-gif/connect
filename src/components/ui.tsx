import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { Link } from 'react-router'
import { cn } from '../lib/cn'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

const buttonStyles: Record<ButtonVariant, string> = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 active:bg-brand-900 disabled:bg-brand-700/50',
  secondary: 'border border-stone-200 bg-white text-stone-800 hover:bg-stone-100 active:bg-stone-200',
  ghost: 'text-stone-700 hover:bg-stone-100 active:bg-stone-200',
  danger: 'bg-danger text-white hover:bg-danger/90 active:bg-danger/80 disabled:bg-danger/50',
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: 'sm' | 'md' }) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 font-medium transition-colors disabled:cursor-not-allowed',
        size === 'sm' ? 'h-9 rounded-lg px-3 text-sm md:h-8 md:px-2.5' : 'h-11 rounded-xl px-4 text-[15px] md:h-10 md:text-sm',
        buttonStyles[variant],
        className,
      )}
      {...props}
    />
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn('min-w-0 rounded-2xl border border-stone-200 bg-white p-4', className)}>{children}</section>
}

export function CardTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-base font-semibold leading-tight tracking-tight">{children}</h2>
      {aside}
    </div>
  )
}

export interface BackLink {
  to: string
  label: string
}

export function PageHeader({
  title,
  description,
  eyebrow,
  back,
  actions,
}: {
  title: string
  description?: string
  eyebrow?: string
  back?: BackLink
  actions?: ReactNode
}) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3 md:mb-5">
      <div className="min-w-0">
        {back ? (
          <Link to={back.to} className="-ml-1 inline-flex min-h-11 items-center pr-2 text-sm font-medium text-stone-500 hover:text-stone-800">
            <ChevronLeft className="h-4 w-4" aria-hidden />
            {back.label}
          </Link>
        ) : (
          eyebrow && <p className="mb-0.5 text-xs font-medium text-stone-500">{eyebrow}</p>
        )}
        <h1 className="break-words text-[27px] font-semibold leading-tight tracking-[-0.04em] md:text-[32px]">{title}</h1>
        {description && <p className="mt-1 text-sm text-stone-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

const controlStyles =
  'w-full rounded-xl border border-stone-200 bg-white px-3 text-base text-stone-900 placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20 disabled:bg-stone-100 md:rounded-lg md:text-sm'

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string
  hint?: string
  error?: string | null
  children: (id: string) => ReactNode
  className?: string
}) {
  const id = useId()
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <label htmlFor={id} className="text-sm font-medium text-stone-700">
        {label}
      </label>
      {children(id)}
      {error ? <p className="text-xs text-danger">{error}</p> : hint && <p className="text-xs text-stone-500">{hint}</p>}
    </div>
  )
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(controlStyles, 'h-11 md:h-10', className)} {...props} />
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(controlStyles, 'h-11 pr-8 md:h-10', className)} {...props} />
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(controlStyles, 'min-h-20 py-2', className)} {...props} />
}

export function Badge({ color, children }: { color?: string; children: ReactNode }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-stone-200 bg-white px-2 py-0.5 text-xs font-medium text-stone-700">
      {color && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />}
      <span className="truncate">{children}</span>
    </span>
  )
}

/** Photo when one is available, otherwise initials in a neutral tile; photos are never required. */
export function Avatar({ name, src, size = 'md' }: { name: string; src?: string | null; size?: 'md' | 'lg' | 'xl' }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('')
  const sizeClass = size === 'xl' ? 'h-24 w-24 text-3xl' : size === 'lg' ? 'h-16 w-16 text-2xl' : 'h-10 w-10 text-base'
  if (src && src !== failedSrc) {
    return (
      <img
        src={src}
        alt=""
        aria-hidden
        decoding="async"
        onError={() => setFailedSrc(src)}
        className={cn('shrink-0 rounded-full bg-brand-100 object-cover', sizeClass)}
      />
    )
  }
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-800', sizeClass)}
    >
      {initials || '?'}
    </span>
  )
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-stone-300 bg-white px-4 py-10 text-center">
      <p className="font-medium text-stone-700">{title}</p>
      {children && <div className="mt-2 text-sm text-stone-500">{children}</div>}
    </div>
  )
}

export function ErrorMessage({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {message}
    </p>
  )
}

/** Pill-style single choice, e.g. Current / Archived. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly { value: T; label: ReactNode }[]
  onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="no-scrollbar flex max-w-full gap-1 overflow-x-auto">
      {options.map((option) => (
        <button
          key={option.value}
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'min-h-9 shrink-0 rounded-full px-3 text-sm font-medium transition-colors',
            value === option.value ? 'bg-brand-100 text-brand-800' : 'text-stone-600 hover:bg-stone-100',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function ProgressBar({ value, max, tone = 'brand', label }: { value: number; max: number; tone?: 'brand' | 'light' | 'danger'; label: string }) {
  const ratio = max > 0 ? Math.min(Math.max(value / max, 0), 1) : value > 0 ? 1 : 0
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      className={cn('h-2 overflow-hidden rounded-full', tone === 'light' ? 'bg-white/20' : 'bg-stone-100')}
    >
      <div
        className={cn('h-full rounded-full', tone === 'light' ? 'bg-brand-100' : tone === 'danger' ? 'bg-danger' : 'bg-brand-600')}
        style={{ width: `${ratio * 100}%` }}
      />
    </div>
  )
}

/** Tappable row with optional icon tile, subtitle and trailing content; used for menus and lists. */
export function ListRow({
  to,
  onClick,
  icon,
  title,
  subtitle,
  trailing,
}: {
  to?: string
  onClick?: () => void
  icon?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  trailing?: ReactNode
}) {
  const body = (
    <>
      {icon && <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-800">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block font-medium wrap-anywhere text-stone-900">{title}</span>
        {subtitle && <span className="block text-xs wrap-anywhere text-stone-500">{subtitle}</span>}
      </span>
      {trailing}
      <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" aria-hidden />
    </>
  )
  const className = 'flex min-h-14 w-full items-center gap-3 rounded-2xl border border-stone-200 bg-white px-3 py-2.5 text-left text-sm hover:bg-stone-50 active:bg-stone-100'
  return to ? (
    <Link to={to} className={className}>
      {body}
    </Link>
  ) : (
    <button onClick={onClick} className={className}>
      {body}
    </button>
  )
}

const ModalContext = createContext<{ requestClose: () => void } | null>(null)

/** Close a sheet from inside it, with the same unsaved-changes check as the X button. */
export function useModalClose(): (() => void) | null {
  return useContext(ModalContext)?.requestClose ?? null
}

/**
 * Centered dialog on larger screens; a bottom sheet on phones with a sticky action bar.
 * Dismissing (X, Escape, backdrop) after editing a field asks before discarding.
 */
export function Modal({
  title,
  open,
  onClose,
  children,
  confirmDiscard = true,
  drawer = false,
}: {
  title: string
  open: boolean
  onClose: () => void
  children: ReactNode
  /** Off for sheets whose changes apply immediately (filters), so there is nothing to discard. */
  confirmDiscard?: boolean
  /** Show a side panel at larger sizes while keeping the mobile bottom sheet. */
  drawer?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const dirty = useRef(false)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      dirty.current = false
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
  }, [open])

  // Keep the sheet above the on-screen keyboard where the browser reports it (visualViewport).
  useEffect(() => {
    const viewport = window.visualViewport
    const dialog = ref.current
    if (!open || !viewport || !dialog) return
    const update = () => {
      const covered = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      dialog.style.setProperty('--keyboard', `${covered}px`)
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [open])

  const requestClose = useCallback(() => {
    if (confirmDiscard && dirty.current && !window.confirm('Discard your changes?')) return
    onClose()
  }, [onClose, confirmDiscard])

  return (
    // Backdrop click is a mouse shortcut; Escape (native to <dialog>) and the Close button cover keyboard users.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        requestClose()
      }}
      onClose={() => open && onClose()}
      onClick={(event) => event.target === ref.current && requestClose()}
      onInput={() => {
        dirty.current = true
      }}
      onChange={() => {
        dirty.current = true
      }}
      className={cn(
        'm-auto w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-2xl bg-white p-0 shadow-xl',
        'max-md:mb-[var(--keyboard,0px)] max-md:mt-auto max-md:w-full max-md:max-w-none max-md:rounded-b-none max-md:rounded-t-3xl',
        drawer && 'md:mr-0 md:h-dvh md:max-h-dvh md:w-md md:rounded-none',
      )}
    >
      {open && (
        <ModalContext.Provider value={{ requestClose }}>
          <div className={cn('flex max-h-[min(90vh,calc(100dvh-var(--keyboard,0px)-1rem))] flex-col', drawer && 'md:h-full md:max-h-full')}>
            <div className="relative flex shrink-0 items-center justify-between gap-2 px-5 pb-2 pt-3 md:pt-5">
              <span aria-hidden className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-stone-300 md:hidden" />
              <h2 className="mt-2 text-lg font-semibold md:mt-0">{title}</h2>
              <Button variant="ghost" size="sm" onClick={requestClose} aria-label="Close" className="h-10 w-10 px-0 md:h-8 md:w-8">
                <X className="h-5 w-5 md:h-4 md:w-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
          </div>
        </ModalContext.Provider>
      )}
    </dialog>
  )
}

export function StatCard({
  label,
  value,
  detail,
  tone,
}: {
  label: string
  value: ReactNode
  detail?: ReactNode
  tone?: 'warning'
}) {
  return (
    <Card className={cn('flex h-full flex-col gap-1', tone === 'warning' && 'border-amber-300 bg-amber-50')}>
      <p className="text-xs font-medium text-stone-500 md:uppercase md:tracking-wide">{label}</p>
      <p className="break-words text-[22px] font-semibold leading-tight tabular-nums md:text-2xl">{value}</p>
      {detail && <p className="text-xs text-stone-500">{detail}</p>}
    </Card>
  )
}

/** Form buttons; sticky at the bottom of a sheet so Save stays reachable on long forms. */
export function FormActions({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-5 mt-2 flex flex-wrap justify-end gap-2 border-t border-stone-100 bg-white px-5 pt-3 max-md:[&>button]:flex-1">
      {children}
    </div>
  )
}
