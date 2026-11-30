import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Categories } from './Categories'
import * as api from '@/lib/categories'

vi.mock('@/lib/categories', () => ({
  listCategories: vi.fn(),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
}))

const food = {
  id: 'food',
  name: 'Food & Dining',
  kind: 'expense' as const,
  parentId: null,
  icon: 'UtensilsCrossed',
  color: '#f59e0b',
  isDefault: true,
}
const restaurants = {
  id: 'restaurants',
  name: 'Restaurants',
  kind: 'expense' as const,
  parentId: 'food',
  icon: null,
  color: null,
  isDefault: true,
}
const sideHustle = {
  id: 'side-hustle',
  name: 'Side Hustle',
  kind: 'income' as const,
  parentId: null,
  icon: null,
  color: null,
  isDefault: false,
}

describe('Categories page', () => {
  beforeEach(() => vi.clearAllMocks())

  it('groups defaults and custom categories, with nested sub-categories', async () => {
    vi.mocked(api.listCategories).mockResolvedValue([food, restaurants, sideHustle])
    render(<Categories />)

    expect(await screen.findByText('Food & Dining')).toBeInTheDocument()
    expect(screen.getByText('Restaurants')).toBeInTheDocument()
    expect(screen.getByText('Side Hustle')).toBeInTheDocument()
    // default category shows a lock badge, not an Edit link
    expect(screen.getAllByText('Default').length).toBeGreaterThan(0)
  })

  it('shows an empty state when there are no custom categories', async () => {
    vi.mocked(api.listCategories).mockResolvedValue([food, restaurants])
    render(<Categories />)
    expect(await screen.findByText(/no custom categories yet/i)).toBeInTheDocument()
  })

  it('creates a new top-level category', async () => {
    vi.mocked(api.listCategories).mockResolvedValue([])
    vi.mocked(api.createCategory).mockResolvedValue({
      id: 'new-1',
      name: 'Pets',
      kind: 'expense',
      parentId: null,
      icon: null,
      color: null,
      isDefault: false,
    })
    const user = userEvent.setup()
    render(<Categories />)
    await screen.findByText(/no custom categories yet/i)

    await user.click(screen.getByRole('button', { name: /^new$/i }))
    await user.type(screen.getByLabelText(/name/i), 'Pets')
    await user.click(screen.getByRole('button', { name: /add category/i }))

    await waitFor(() =>
      expect(api.createCategory).toHaveBeenCalledWith({ name: 'Pets', kind: 'expense', color: expect.stringMatching(/^#[0-9a-f]{6}$/) }),
    )
    expect(await screen.findByText('Pets')).toBeInTheDocument()
  })

  it('adds a sub-category under a default category', async () => {
    vi.mocked(api.listCategories).mockResolvedValue([food])
    vi.mocked(api.createCategory).mockResolvedValue({
      id: 'sushi',
      name: 'Sushi',
      kind: 'expense',
      parentId: 'food',
      icon: null,
      color: null,
      isDefault: false,
    })
    const user = userEvent.setup()
    render(<Categories />)

    await user.click(await screen.findByText(/add sub-category/i))
    await user.type(screen.getByPlaceholderText(/sub-category name/i), 'Sushi')
    await user.click(screen.getByRole('button', { name: /^save$/i }))

    await waitFor(() =>
      expect(api.createCategory).toHaveBeenCalledWith({
        name: 'Sushi',
        kind: 'expense',
        parentId: 'food',
      }),
    )
    expect(await screen.findByText('Sushi')).toBeInTheDocument()
  })

  it('deletes a custom sub-category in one tap', async () => {
    vi.mocked(api.listCategories).mockResolvedValue([sideHustle, { ...restaurants, id: 'freelance', name: 'Freelance', parentId: 'side-hustle', isDefault: false }])
    vi.mocked(api.deleteCategory).mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(<Categories />)

    await screen.findByText('Freelance')
    await user.click(screen.getByRole('button', { name: 'Delete Freelance' }))
    expect(screen.queryByText('Freelance')).not.toBeInTheDocument()
    expect(screen.getByText('Side Hustle')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /dismiss/i }))

    await waitFor(() => expect(api.deleteCategory).toHaveBeenCalledWith('freelance'))
  })

  it('renames a custom sub-category', async () => {
    const freelance = { ...restaurants, id: 'freelance', name: 'Freelance', parentId: 'side-hustle', isDefault: false }
    vi.mocked(api.listCategories).mockResolvedValue([sideHustle, freelance])
    vi.mocked(api.updateCategory).mockResolvedValue({ ...freelance, name: 'Consulting' })
    const user = userEvent.setup()
    render(<Categories />)

    await user.click(await screen.findByRole('button', { name: 'Rename Freelance' }))
    const input = screen.getByRole('textbox', { name: 'Rename Freelance' })
    await user.clear(input)
    await user.type(input, 'Consulting{Enter}')

    await waitFor(() =>
      expect(api.updateCategory).toHaveBeenCalledWith('freelance', { name: 'Consulting' }),
    )
    expect(await screen.findByText('Consulting')).toBeInTheDocument()
    expect(screen.queryByText('Freelance')).not.toBeInTheDocument()
  })

  it('cancels a sub-category rename with Escape without saving', async () => {
    const freelance = { ...restaurants, id: 'freelance', name: 'Freelance', parentId: 'side-hustle', isDefault: false }
    vi.mocked(api.listCategories).mockResolvedValue([sideHustle, freelance])
    const user = userEvent.setup()
    render(<Categories />)

    await user.click(await screen.findByRole('button', { name: 'Rename Freelance' }))
    const input = screen.getByRole('textbox', { name: 'Rename Freelance' })
    await user.clear(input)
    await user.type(input, 'Oops{Escape}')

    expect(screen.queryByRole('textbox', { name: 'Rename Freelance' })).not.toBeInTheDocument()
    expect(screen.getByText('Freelance')).toBeInTheDocument()
    await user.click(document.body)
    expect(api.updateCategory).not.toHaveBeenCalled()
  })

  it('keeps the input open and shows the error when a rename fails', async () => {
    const freelance = { ...restaurants, id: 'freelance', name: 'Freelance', parentId: 'side-hustle', isDefault: false }
    vi.mocked(api.listCategories).mockResolvedValue([sideHustle, freelance])
    vi.mocked(api.updateCategory).mockRejectedValue(new Error('boom'))
    const user = userEvent.setup()
    render(<Categories />)

    await user.click(await screen.findByRole('button', { name: 'Rename Freelance' }))
    const input = screen.getByRole('textbox', { name: 'Rename Freelance' })
    await user.clear(input)
    await user.type(input, 'Consulting{Enter}')

    expect(await screen.findByText(/could not rename/i)).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Rename Freelance' })).toHaveValue('Consulting')
    expect(api.updateCategory).toHaveBeenCalledTimes(1)
  })

  it('does not call the API when a rename is left unchanged', async () => {
    const freelance = { ...restaurants, id: 'freelance', name: 'Freelance', parentId: 'side-hustle', isDefault: false }
    vi.mocked(api.listCategories).mockResolvedValue([sideHustle, freelance])
    const user = userEvent.setup()
    render(<Categories />)

    await user.click(await screen.findByRole('button', { name: 'Rename Freelance' }))
    await user.type(screen.getByRole('textbox', { name: 'Rename Freelance' }), '  {Enter}')

    expect(screen.queryByRole('textbox', { name: 'Rename Freelance' })).not.toBeInTheDocument()
    expect(api.updateCategory).not.toHaveBeenCalled()
  })

  it('does not bring back a sub-category deleted while its rename was saving', async () => {
    const freelance = { ...restaurants, id: 'freelance', name: 'Freelance', parentId: 'side-hustle', isDefault: false }
    vi.mocked(api.listCategories).mockResolvedValue([sideHustle, freelance])
    let resolveUpdate: (c: typeof freelance) => void = () => {}
    vi.mocked(api.updateCategory).mockReturnValue(new Promise((r) => (resolveUpdate = r)))
    const user = userEvent.setup()
    render(<Categories />)

    await user.click(await screen.findByRole('button', { name: 'Rename Freelance' }))
    const input = screen.getByRole('textbox', { name: 'Rename Freelance' })
    await user.clear(input)
    await user.type(input, 'Consulting')
    // Clicking Delete blurs the input (starting the save) and hides the row.
    await user.click(screen.getByRole('button', { name: 'Delete Freelance' }))
    expect(api.updateCategory).toHaveBeenCalledTimes(1)

    resolveUpdate({ ...freelance, name: 'Consulting' })
    await waitFor(() => expect(screen.queryByText('Consulting')).not.toBeInTheDocument())
    expect(screen.queryByText('Freelance')).not.toBeInTheDocument()
  })

  it('deletes a custom top-level category via the API (not just local state)', async () => {
    vi.mocked(api.listCategories).mockResolvedValue([sideHustle])
    vi.mocked(api.deleteCategory).mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(<Categories />)

    await screen.findByText('Side Hustle')
    await user.click(screen.getByRole('button', { name: 'Delete Side Hustle' }))
    expect(screen.queryByText('Side Hustle')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /dismiss/i }))

    await waitFor(() => expect(api.deleteCategory).toHaveBeenCalledWith('side-hustle'))
  })

  it('restores a category and its sub-categories with Undo', async () => {
    vi.mocked(api.listCategories).mockResolvedValue([sideHustle, { ...restaurants, id: 'freelance', name: 'Freelance', parentId: 'side-hustle', isDefault: false }])
    const user = userEvent.setup()
    render(<Categories />)

    await screen.findByText('Freelance')
    await user.click(screen.getByRole('button', { name: 'Delete Side Hustle' }))
    expect(screen.getByRole('status')).toHaveTextContent(/and 1 sub-category/i)
    expect(screen.queryByText('Freelance')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /undo/i }))
    expect(screen.getByText('Side Hustle')).toBeInTheDocument()
    expect(screen.getByText('Freelance')).toBeInTheDocument()
    expect(api.deleteCategory).not.toHaveBeenCalled()
  })
})
