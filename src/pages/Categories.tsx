import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { CATEGORY_PALETTE, categoryColor } from '@/lib/categoryColor'
import { Plus } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardBody } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { Input } from '@/components/ui/Input'
import { PageHeader } from '@/components/ui/PageHeader'
import { DeleteButton } from '@/components/ui/DeleteButton'
import { useUndoableDelete } from '@/lib/useUndoableDelete'
import { ApiError } from '@/lib/api'
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
  type Category,
} from '@/lib/categories'
import { t } from '@/lib/i18n'

function chipStyle(color: string) {
  return { backgroundColor: color + '20', color }
}

/** Spoken names for `CATEGORY_PALETTE`, in the same order. */
const SWATCH_NAMES = [
  t('Red'),
  t('Orange'),
  t('Amber'),
  t('Yellow'),
  t('Lime'),
  t('Emerald'),
  t('Teal'),
  t('Cyan'),
  t('Blue'),
  t('Indigo'),
  t('Violet'),
  t('Fuchsia'),
  t('Pink'),
  t('Rose'),
  t('Brown'),
  t('Slate'),
]

/** A row of colour swatches; the picked one gets a ring. */
function ColorSwatches({
  value,
  onPick,
  disabled = false,
}: {
  value: string
  onPick: (color: string) => void
  disabled?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={t('Colour')}>
      {CATEGORY_PALETTE.map((color, i) => {
        const active = value.toLowerCase() === color
        return (
          <button
            key={color}
            type="button"
            aria-pressed={active}
            aria-label={SWATCH_NAMES[i]}
            title={SWATCH_NAMES[i]}
            disabled={disabled}
            onClick={() => onPick(color)}
            className={
              'size-7 rounded-full transition-transform hover:scale-110 disabled:opacity-50 ' +
              (active
                ? 'ring-2 ring-[var(--color-ink)] ring-offset-2 ring-offset-[var(--color-surface)]'
                : '')
            }
            style={{ backgroundColor: color }}
          />
        )
      })}
    </div>
  )
}

function NewCategoryForm({
  onSaved,
  onClose,
}: {
  onSaved: (c: Category) => void
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<'expense' | 'income'>('expense')
  const [color, setColor] = useState<string>(
    () => CATEGORY_PALETTE[Math.floor(Math.random() * CATEGORY_PALETTE.length)],
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!name.trim()) {
      setError(t('Enter a name.'))
      return
    }
    setError(null)
    setSaving(true)
    try {
      const created = await createCategory({ name: name.trim(), kind, color })
      onSaved(created)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Could not save. Try again.'))
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardBody>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <p className="text-sm font-semibold text-[var(--color-ink)]">{t('New category')}</p>
          {error && (
            <p role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-[var(--color-loss)]">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            {(['expense', 'income'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={
                  'flex-1 rounded-xl py-2 text-sm font-semibold capitalize transition-colors ' +
                  (kind === k
                    ? 'bg-brand-600 text-white'
                    : 'bg-[var(--color-canvas)] text-[var(--color-muted)]')
                }
              >
                {k}
              </button>
            ))}
          </div>
          <Input
            id="new-category-name"
            label={t('Name')}
            placeholder={t('e.g. Side Hustle')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-[var(--color-muted)]">{t('Colour')}</span>
            <ColorSwatches value={color} onPick={setColor} />
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" className="flex-1" disabled={saving}>
              {saving ? t('Saving…') : t('Add category')}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  )
}

function AddSubCategoryRow({
  parent,
  onSaved,
  onClose,
}: {
  parent: Category
  onSaved: (c: Category) => void
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!name.trim()) {
      setError(t('Enter a name.'))
      return
    }
    setSaving(true)
    setError(null)
    try {
      const created = await createCategory({
        name: name.trim(),
        kind: parent.kind,
        parentId: parent.id,
      })
      onSaved(created)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Could not save. Try again.'))
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2 pl-6">
      {error && <p className="text-xs text-[var(--color-loss)]">{error}</p>}
      <div className="flex gap-2">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('Sub-category name')}
          className="h-9 flex-1 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-sm text-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-brand-500"
        />
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? '…' : t('Save')}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          {t('Cancel')}
        </Button>
      </div>
    </form>
  )
}

/**
 * Inline rename for one category: Enter or blur saves, Esc cancels. Refs guard
 * against a second save while one is in flight and against the blur that can
 * fire as the input unmounts after Esc or a finished save.
 */
function useInlineRename(category: Category, onChanged: (c: Category) => void) {
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(category.name)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const savingRef = useRef(false)
  const closedRef = useRef(true)

  function start() {
    closedRef.current = false
    setName(category.name)
    setError(null)
    setRenaming(true)
  }

  function cancel() {
    closedRef.current = true
    setRenaming(false)
    setName(category.name)
    setError(null)
  }

  async function commit() {
    if (savingRef.current || closedRef.current) return
    const next = name.trim()
    if (!next || next === category.name) {
      cancel()
      return
    }
    savingRef.current = true
    setSaving(true)
    setError(null)
    try {
      const updated = await updateCategory(category.id, { name: next })
      closedRef.current = true
      onChanged(updated)
      setRenaming(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Could not rename.'))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const inputProps = {
    autoFocus: true,
    value: name,
    disabled: saving,
    'aria-label': t('Rename {name}', { name: category.name }),
    onChange: (e: ChangeEvent<HTMLInputElement>) => setName(e.target.value),
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') commit()
      else if (e.key === 'Escape') cancel()
    },
    onBlur: commit,
  }

  return { renaming, error, start, inputProps }
}

function SubCategoryRow({
  sub,
  onChanged,
  onDelete,
}: {
  sub: Category
  onChanged: (c: Category) => void
  onDelete: (c: Category) => void
}) {
  const rename = useInlineRename(sub, onChanged)

  return (
    <div className="pl-6">
      <div className="flex min-h-9 items-center justify-between gap-2">
        {rename.renaming ? (
          <input
            {...rename.inputProps}
            className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-2 text-sm text-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-brand-500"
          />
        ) : (
          <span className="flex min-w-0 items-center gap-2 text-sm text-[var(--color-ink)]">
            <span className="text-[var(--color-muted)]">•</span>
            <span className="truncate">{sub.name}</span>
          </span>
        )}
        {!sub.isDefault && (
          <div className="flex shrink-0 items-center gap-1">
            {!rename.renaming && (
              <button
                type="button"
                onClick={rename.start}
                aria-label={t('Rename {name}', { name: sub.name })}
                className="h-9 rounded-xl px-2 text-xs font-medium text-brand-600 hover:bg-[var(--color-canvas)]"
              >
                {t('Rename')}
              </button>
            )}
            <DeleteButton
              label={t('Delete {name}', { name: sub.name })}
              onClick={() => onDelete(sub)}
              className="-mr-2"
            />
          </div>
        )}
      </div>
      {rename.error && <p className="text-xs text-[var(--color-loss)]">{rename.error}</p>}
    </div>
  )
}

function CategoryGroup({
  category,
  children,
  onChanged,
  onAdded,
  onDelete,
}: {
  category: Category
  children: Category[]
  onChanged: (c: Category) => void
  onAdded: (c: Category) => void
  onDelete: (c: Category) => void
}) {
  const rename = useInlineRename(category, onChanged)
  const [addingSub, setAddingSub] = useState(false)
  const [pickingColor, setPickingColor] = useState(false)
  const [savingColor, setSavingColor] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const color = categoryColor(category)

  async function handleColor(next: string) {
    if (next.toLowerCase() === category.color?.toLowerCase()) {
      setPickingColor(false)
      return
    }
    setSavingColor(true)
    setError(null)
    try {
      onChanged(await updateCategory(category.id, { color: next }))
      setPickingColor(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Could not save. Try again.'))
    } finally {
      setSavingColor(false)
    }
  }

  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {category.isDefault ? (
              <span
                className="flex size-8 shrink-0 items-center justify-center rounded-full"
                style={chipStyle(color)}
              >
                <Icon name={category.icon ?? 'Tag'} size={14} aria-hidden />
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setPickingColor((v) => !v)}
                aria-expanded={pickingColor}
                aria-label={t('Change colour of {name}', { name: category.name })}
                title={t('Change colour')}
                className="flex size-8 shrink-0 items-center justify-center rounded-full transition-transform hover:scale-110"
                style={chipStyle(color)}
              >
                <Icon name={category.icon ?? 'Tag'} size={14} aria-hidden />
              </button>
            )}
            {rename.renaming ? (
              <input
                {...rename.inputProps}
                className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-2 text-sm font-semibold text-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-brand-500"
              />
            ) : (
              <p className="truncate text-sm font-semibold text-[var(--color-ink)]">
                {category.name}
              </p>
            )}
          </div>
          {category.isDefault ? (
            <Badge tone="neutral">{t('Default')}</Badge>
          ) : (
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setPickingColor((v) => !v)}
                className="h-9 rounded-xl px-2 text-xs font-medium text-brand-600 hover:bg-[var(--color-canvas)]"
              >
                {t('Colour')}
              </button>
              {!rename.renaming && (
                <button
                  type="button"
                  onClick={rename.start}
                  className="h-9 rounded-xl px-2 text-xs font-medium text-brand-600 hover:bg-[var(--color-canvas)]"
                >
                  {t('Rename')}
                </button>
              )}
              <DeleteButton
                label={t('Delete {name}', { name: category.name })}
                onClick={() => onDelete(category)}
                className="-mr-2"
              />
            </div>
          )}
        </div>

        {pickingColor && (
          <ColorSwatches value={color} onPick={handleColor} disabled={savingColor} />
        )}

        {(rename.error ?? error) && (
          <p className="text-xs text-[var(--color-loss)]">{rename.error ?? error}</p>
        )}

        {children.length > 0 && (
          <div className="space-y-1.5 pl-1">
            {children.map((sub) => (
              <SubCategoryRow key={sub.id} sub={sub} onChanged={onChanged} onDelete={onDelete} />
            ))}
          </div>
        )}

        {addingSub ? (
          <AddSubCategoryRow
            parent={category}
            onSaved={(c) => {
              onAdded(c)
              setAddingSub(false)
            }}
            onClose={() => setAddingSub(false)}
          />
        ) : (
          <button
            type="button"
            onClick={() => setAddingSub(true)}
            className="pl-1 text-left text-xs font-semibold text-brand-600"
          >
            {t('+ Add sub-category')}
          </button>
        )}
      </CardBody>
    </Card>
  )
}

export function Categories() {
  const [items, setItems] = useState<Category[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [addingCategory, setAddingCategory] = useState(false)

  useEffect(() => {
    let active = true
    listCategories()
      .then((rows) => active && setItems(rows))
      .catch(
        (err) =>
          active &&
          setError(err instanceof ApiError ? err.message : t('Could not load categories.')),
      )
    return () => {
      active = false
    }
  }, [])

  const { defaults, custom, childrenOf } = useMemo(() => {
    const all = items ?? []
    const topLevel = all.filter((c) => !c.parentId)
    return {
      defaults: topLevel.filter((c) => c.isDefault),
      custom: topLevel.filter((c) => !c.isDefault),
      childrenOf: (id: string) => all.filter((c) => c.parentId === id),
    }
  }, [items])

  /**
   * Swap in an edited category. Only touches rows still in the list, so an edit
   * that finishes after the row was deleted doesn't bring it back.
   */
  function replace(updated: Category) {
    setItems((prev) => (prev ?? []).map((c) => (c.id === updated.id ? updated : c)))
  }

  function add(created: Category) {
    setItems((prev) => [...(prev ?? []), created])
  }

  const undoable = useUndoableDelete()

  /** Deleting a category takes its sub-categories with it. */
  function handleDelete(category: Category) {
    const all = items ?? []
    const order = new Map(all.map((c, i) => [c.id, i]))
    const removed = all.filter((c) => c.id === category.id || c.parentId === category.id)
    const subs = removed.length - 1
    undoable.remove({
      message:
        subs === 0
          ? t('Deleted “{name}”', { name: category.name })
          : subs === 1
            ? t('Deleted “{name}” and 1 sub-category', { name: category.name })
            : t('Deleted “{name}” and {n} sub-categories', { name: category.name, n: subs }),
      hide: () =>
        setItems((prev) =>
          (prev ?? []).filter((c) => c.id !== category.id && c.parentId !== category.id),
        ),
      restore: () =>
        setItems((prev) => {
          const list = prev ?? []
          const missing = removed.filter((r) => !list.some((c) => c.id === r.id))
          return [...list, ...missing].sort(
            (a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity),
          )
        }),
      commit: () => deleteCategory(category.id),
    })
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Categories')}
        subtitle={t('Defaults are built-in · add your own')}
        action={
          <Button size="sm" onClick={() => setAddingCategory((v) => !v)}>
            <Plus size={16} aria-hidden />
            {t('New')}
          </Button>
        }
      />

      {undoable.toast}
      {addingCategory && (
        <NewCategoryForm
          onSaved={(c) => {
            add(c)
            setAddingCategory(false)
          }}
          onClose={() => setAddingCategory(false)}
        />
      )}

      {error && (
        <Card>
          <CardBody>
            <p role="alert" className="text-sm text-[var(--color-loss)]">
              {error}
            </p>
          </CardBody>
        </Card>
      )}

      {!error && items === null && (
        <Card>
          <CardBody>
            <p className="text-sm text-[var(--color-muted)]">{t('Loading…')}</p>
          </CardBody>
        </Card>
      )}

      {items !== null && (
        <>
          {defaults.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">
                {t('Defaults')}
              </p>
              <div className="space-y-3">
                {defaults.map((cat) => (
                  <CategoryGroup
                    key={cat.id}
                    category={cat}
                    children={childrenOf(cat.id)}
                    onChanged={replace}
                    onAdded={add}
                    onDelete={handleDelete}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">
              {t('Your categories')}
            </p>
            {custom.length === 0 ? (
              <Card>
                <CardBody>
                  <p className="text-sm text-[var(--color-muted)]">
                    {t('No custom categories yet.')}
                  </p>
                </CardBody>
              </Card>
            ) : (
              <div className="space-y-3">
                {custom.map((cat) => (
                  <CategoryGroup
                    key={cat.id}
                    category={cat}
                    children={childrenOf(cat.id)}
                    onChanged={replace}
                    onAdded={add}
                    onDelete={handleDelete}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
