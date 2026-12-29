import { useEffect, useState } from 'react'
import { apiRequest } from '../api/client.js'

export function usePublicTransparency() {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState({ status: 'loading', data: null, error: '' })

  useEffect(() => {
    let active = true
    setResult({ status: 'loading', data: null, error: '' })
    apiRequest('/api/public/transparency', { authenticated: false })
      .then((response) => {
        const data = response?.data
        if (
          !data ||
          typeof data !== 'object' ||
          !data.totalGrievances ||
          !data.verifiedClosureRate ||
          !data.disputeRate ||
          !data.averageHoursToFirstResolutionAttempt ||
          !Array.isArray(data.lifecycleCounts) ||
          !Array.isArray(data.departments) ||
          !Array.isArray(data.monthly)
) {
  throw new Error('The transparency response was invalid.')
}
        if (active) setResult({ status: 'ready', data, error: '' })
      })
      .catch((error) => {
        if (active) setResult({ status: 'error', data: null, error: error?.message || 'Transparency data could not be loaded.' })
      })
    return () => { active = false }
  }, [revision])

  return { ...result, retry: () => setRevision((value) => value + 1) }
}
