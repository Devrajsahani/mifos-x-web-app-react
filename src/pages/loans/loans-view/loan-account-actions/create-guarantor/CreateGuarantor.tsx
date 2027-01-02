/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'

import { AppBreadCrumbs } from '@/components/custom/breadcrumbs/AppBreadCrumbs'
import { useAccountBreadcrumbs } from '@/components/custom/breadcrumbs/accountBreadcrumbs'
import AppSelect from '@/components/custom/select/AppSelect'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import fineract from '@/lib/axios'
import { datatableErrorMessage } from '@/lib/datatables-api'
import { inputToFineractDate } from '@/lib/date-utils'

/** Fineract guarantor types */
const EXISTING_CLIENT = 1
const EXTERNAL_PERSON = 3

const DETAIL_FIELDS = [
  { key: 'firstname', type: 'text' },
  { key: 'lastname', type: 'text' },
  { key: 'dob', type: 'date' },
  { key: 'addressLine1', type: 'text' },
  { key: 'addressLine2', type: 'text' },
  { key: 'city', type: 'text' },
  { key: 'zip', type: 'text' },
  { key: 'mobileNumber', type: 'tel' },
  { key: 'housePhoneNumber', type: 'tel' },
] as const

type Details = Record<(typeof DETAIL_FIELDS)[number]['key'], string>

const NO_DETAILS = Object.fromEntries(
  DETAIL_FIELDS.map(({ key }) => [key, ''])
) as Details

type Option = { id: number; name: string }
type Client = { id: number; displayName: string }

const CreateGuarantor = () => {
  const { loanId } = useParams()
  const navigate = useNavigate()
  const { t } = useTranslation('loans')
  const { t: tc } = useTranslation('common')
  const breadcrumbs = useAccountBreadcrumbs({
    actionLabel: t('guarantor.title'),
  })

  const [relationTypes, setRelationTypes] = useState<Option[]>([])
  const [templateLoaded, setTemplateLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [existingClient, setExistingClient] = useState(true)
  const [relationshipId, setRelationshipId] = useState('')
  const [search, setSearch] = useState('')
  const [matches, setMatches] = useState<Client[]>([])
  const [client, setClient] = useState<Client | null>(null)
  const [accounts, setAccounts] = useState<Option[]>([])
  const [savingsId, setSavingsId] = useState('')
  const [amount, setAmount] = useState('')
  const [details, setDetails] = useState<Details>(NO_DETAILS)

  // accounts of a client picked earlier must not replace the current ones
  const accountsRequest = useRef(0)

  useEffect(() => {
    let active = true
    fineract
      .get(`v1/loans/${loanId}/guarantors/template`)
      .then(res => {
        if (!active) return
        setRelationTypes(res.data.allowedClientRelationshipTypes ?? [])
        setTemplateLoaded(true)
      })
      .catch(err => {
        if (!active) return
        setError(datatableErrorMessage(err) ?? t('guarantor.loadFailed'))
      })
    return () => {
      active = false
    }
  }, [loanId, t])

  useEffect(() => {
    if (client || search.trim().length < 2) {
      setMatches([])
      return
    }
    let active = true
    const timer = setTimeout(async () => {
      try {
        const res = await fineract.get('v1/clients', {
          params: {
            displayName: search.trim(),
            orphansOnly: true,
            sortOrder: 'ASC',
            orderBy: 'displayName',
          },
        })
        if (active) setMatches(res.data.pageItems ?? [])
      } catch (err) {
        console.error('client search failed', err)
        if (active) setMatches([])
      }
    }, 300)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [search, client])

  const clearClient = () => {
    accountsRequest.current += 1
    setClient(null)
    setAccounts([])
    setSavingsId('')
    setAmount('')
  }

  const pickClient = async (picked: Client) => {
    clearClient()
    setClient(picked)
    setSearch(picked.displayName)
    const request = accountsRequest.current
    try {
      const res = await fineract.get(
        `v1/loans/${loanId}/guarantors/accounts/template`,
        { params: { clientId: picked.id } }
      )
      if (request !== accountsRequest.current) return
      setAccounts(
        (res.data.accountLinkingOptions ?? []).map(
          (a: { id: number; productName: string; accountNo: string }) => ({
            id: a.id,
            name: `${a.productName} - ${a.accountNo}`,
          })
        )
      )
    } catch (err) {
      console.error('guarantor accounts failed', err)
    }
  }

  const canSubmit =
    templateLoaded &&
    (existingClient
      ? client !== null && (!savingsId || Number(amount) > 0)
      : details.firstname.trim() !== '' && details.lastname.trim() !== '')

  const buildPayload = () => {
    const payload: Record<string, string | number> = {
      guarantorTypeId: existingClient ? EXISTING_CLIENT : EXTERNAL_PERSON,
      // Fineract reads the numbers and dates with the locale
      locale: 'en',
    }
    if (relationshipId) {
      payload.clientRelationshipTypeId = Number(relationshipId)
    }
    if (existingClient) {
      payload.entityId = client!.id
      if (savingsId) {
        payload.savingsId = Number(savingsId)
        payload.amount = Number(amount)
      }
      return payload
    }
    DETAIL_FIELDS.forEach(({ key }) => {
      const value = details[key].trim()
      if (value) payload[key] = value
    })
    if (details.dob) {
      payload.dob = inputToFineractDate(details.dob)!
      payload.dateFormat = 'dd MMMM yyyy'
    }
    return payload
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await fineract.post(`v1/loans/${loanId}/guarantors`, buildPayload())
      navigate(-1)
    } catch (err) {
      console.error('create guarantor failed', err)
      setError(datatableErrorMessage(err) ?? t('guarantor.saveFailed'))
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen px-6 py-10 bg-gray-50 dark:bg-zinc-900">
      <AppBreadCrumbs items={breadcrumbs} />

      <div className="bg-white dark:bg-zinc-800 shadow-md rounded-lg p-8 max-w-3xl mx-auto">
        <h2 className="text-2xl font-semibold mb-6">{t('guarantor.title')}</h2>

        {error && (
          <div
            role="alert"
            className="mb-6 rounded-md bg-red-50 border border-red-200 px-4 py-2 text-sm text-red-600"
          >
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-6">
          <div className="flex items-center gap-3">
            <Label htmlFor="existingClient" className="text-base">
              {t('guarantor.existingClient')}
            </Label>
            <Checkbox
              id="existingClient"
              checked={existingClient}
              onCheckedChange={v => {
                setExistingClient(Boolean(v))
                setSearch('')
                clearClient()
              }}
            />
          </div>

          <AppSelect
            selectLabel={t('guarantor.relationship')}
            selectPlaceholder={t('guarantor.selectRelationship')}
            selectValue={relationshipId}
            selectOnChange={setRelationshipId}
            selectOptions={relationTypes}
            selectClassname="w-full space-y-2"
          />

          {existingClient ? (
            <>
              <div className="w-full space-y-2">
                <Label htmlFor="name">{t('guarantor.name')} *</Label>
                <Input
                  id="name"
                  value={search}
                  autoComplete="off"
                  placeholder={t('guarantor.searchClient')}
                  onChange={e => {
                    setSearch(e.target.value)
                    clearClient()
                  }}
                />
                {matches.length > 0 && (
                  <ul className="border rounded-md max-h-48 overflow-auto">
                    {matches.map(match => (
                      <li key={match.id}>
                        <button
                          type="button"
                          className="w-full px-3 py-2 text-left hover:bg-muted"
                          onClick={() => pickClient(match)}
                        >
                          {match.displayName}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {accounts.length > 0 && (
                <>
                  <AppSelect
                    selectLabel={t('guarantor.account')}
                    selectPlaceholder={t('guarantor.selectAccount')}
                    selectValue={savingsId}
                    selectOnChange={setSavingsId}
                    selectOptions={accounts}
                    selectClassname="w-full space-y-2"
                  />
                  {savingsId && (
                    <div className="w-full space-y-2">
                      <Label htmlFor="amount">{t('guarantor.amount')} *</Label>
                      <Input
                        id="amount"
                        type="number"
                        min="0"
                        step="any"
                        value={amount}
                        onChange={e => setAmount(e.target.value)}
                      />
                    </div>
                  )}
                </>
              )}
            </>
          ) : (
            DETAIL_FIELDS.map(({ key, type }) => (
              <div key={key} className="w-full space-y-2">
                <Label htmlFor={key}>
                  {t(`guarantor.${key}`)}
                  {(key === 'firstname' || key === 'lastname') && ' *'}
                </Label>
                <Input
                  id={key}
                  type={type}
                  value={details[key]}
                  onChange={e =>
                    setDetails(prev => ({ ...prev, [key]: e.target.value }))
                  }
                />
              </div>
            ))
          )}

          <div className="flex gap-4 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate(-1)}
            >
              {tc('actions.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={!canSubmit || submitting}
              className="bg-[#1074b9] hover:bg-[#1074c9] text-white"
            >
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {tc('actions.submit')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default CreateGuarantor
