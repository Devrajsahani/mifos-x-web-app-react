/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import i18next from 'i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import loans from '@/locales/en-US/loans.json'

const { getMock, postMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
}))

vi.mock('@/lib/axios', () => ({ default: { get: getMock, post: postMock } }))

vi.mock('@/components/custom/select/AppSelect', () => ({
  default: ({
    selectLabel,
    selectValue,
    selectOnChange,
    selectOptions,
  }: {
    selectLabel: string
    selectValue: string
    selectOnChange: (val: string) => void
    selectOptions: { id: number | string; name: string }[]
  }) => (
    <select
      aria-label={selectLabel}
      value={selectValue}
      onChange={e => selectOnChange(e.target.value)}
    >
      <option value="">Select</option>
      {selectOptions.map(opt => (
        <option key={opt.id} value={String(opt.id)}>
          {opt.name}
        </option>
      ))}
    </select>
  ),
}))

import CreateGuarantor from '../CreateGuarantor'

const respond = (url: string) => {
  if (url === 'v1/loans/42/guarantors/template') {
    return Promise.resolve({
      data: { allowedClientRelationshipTypes: [{ id: 7, name: 'Spouse' }] },
    })
  }
  if (url === 'v1/loans/42/guarantors/accounts/template') {
    return Promise.resolve({
      data: {
        accountLinkingOptions: [
          { id: 9, productName: 'Savings', accountNo: '000009' },
        ],
      },
    })
  }
  if (url === 'v1/clients') {
    return Promise.resolve({
      data: { pageItems: [{ id: 5, displayName: 'Asha Rao' }] },
    })
  }
  return Promise.reject(new Error(`unexpected ${url}`))
}

const renderPage = async () => {
  render(
    <MemoryRouter
      initialEntries={[
        '/previous',
        '/clients/1/loans-accounts/42/actions/CreateGuarantor',
      ]}
      initialIndex={1}
    >
      <Routes>
        <Route path="/previous" element={<p>Previous page</p>} />
        <Route
          path="/clients/:clientId/loans-accounts/:loanId/actions/CreateGuarantor"
          element={<CreateGuarantor />}
        />
      </Routes>
    </MemoryRouter>
  )
  await screen.findByRole('option', { name: 'Spouse' })
}

const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

const submitButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: /submit/i })

const pickClient = async () => {
  type(/^name/i, 'Ash')
  fireEvent.click(await screen.findByRole('button', { name: 'Asha Rao' }))
}

const fillExternal = () => {
  fireEvent.click(screen.getByRole('checkbox'))
  type(/first name/i, 'Ravi')
  type(/last name/i, 'Kumar')
}

describe('CreateGuarantor', () => {
  beforeEach(() => {
    i18next.addResourceBundle('en-US', 'loans', loans)
    getMock.mockReset().mockImplementation(respond)
    postMock.mockReset().mockResolvedValue({ data: {} })
  })

  afterEach(cleanup)

  it('saves an existing client as guarantor and goes back', async () => {
    await renderPage()
    await pickClient()
    fireEvent.change(screen.getByLabelText(/relationship/i), {
      target: { value: '7' },
    })
    fireEvent.click(submitButton())

    await screen.findByText('Previous page')
    expect(postMock).toHaveBeenCalledWith('v1/loans/42/guarantors', {
      guarantorTypeId: 1,
      entityId: 5,
      clientRelationshipTypeId: 7,
      locale: 'en',
    })
  })

  it('does not accept a typed name that was not picked', async () => {
    await renderPage()
    type(/^name/i, 'Ash')

    expect(submitButton().disabled).toBe(true)
  })

  it('drops the picked client when the name is edited', async () => {
    await renderPage()
    await pickClient()
    type(/^name/i, 'Ash Someone')

    expect(submitButton().disabled).toBe(true)
  })

  it('needs an amount once a savings account is linked', async () => {
    await renderPage()
    await pickClient()
    fireEvent.change(await screen.findByLabelText(/account/i), {
      target: { value: '9' },
    })
    expect(submitButton().disabled).toBe(true)

    type(/amount/i, '100.5')
    fireEvent.click(submitButton())

    await screen.findByText('Previous page')
    expect(postMock).toHaveBeenCalledWith('v1/loans/42/guarantors', {
      guarantorTypeId: 1,
      entityId: 5,
      savingsId: 9,
      amount: 100.5,
      locale: 'en',
    })
  })

  it('saves an external guarantor without the empty fields', async () => {
    await renderPage()
    fillExternal()
    type(/date of birth/i, '1990-03-05')
    type(/city/i, 'Bhilai')
    fireEvent.click(submitButton())

    await screen.findByText('Previous page')
    expect(postMock).toHaveBeenCalledWith('v1/loans/42/guarantors', {
      guarantorTypeId: 3,
      firstname: 'Ravi',
      lastname: 'Kumar',
      city: 'Bhilai',
      dob: '05 March 1990',
      dateFormat: 'dd MMMM yyyy',
      locale: 'en',
    })
  })

  it('sends only one request on a double click', async () => {
    postMock.mockReturnValue(new Promise(() => {}))
    await renderPage()
    fillExternal()
    fireEvent.click(submitButton())
    fireEvent.click(submitButton())

    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('shows why Fineract refused and lets the user try again', async () => {
    postMock.mockRejectedValue({
      response: {
        data: { errors: [{ defaultUserMessage: 'Already a guarantor.' }] },
      },
    })
    await renderPage()
    fillExternal()
    fireEvent.click(submitButton())

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Already a guarantor.'
    )
    await waitFor(() => expect(submitButton().disabled).toBe(false))
    expect(screen.queryByText('Previous page')).toBeNull()
  })

  it('blocks submit when the form options cannot be loaded', async () => {
    getMock.mockRejectedValue(new Error('down'))
    render(
      <MemoryRouter
        initialEntries={[
          '/clients/1/loans-accounts/42/actions/CreateGuarantor',
        ]}
      >
        <Routes>
          <Route
            path="/clients/:clientId/loans-accounts/:loanId/actions/CreateGuarantor"
            element={<CreateGuarantor />}
          />
        </Routes>
      </MemoryRouter>
    )
    await screen.findByRole('alert')
    fillExternal()

    expect(submitButton().disabled).toBe(true)
  })
})
