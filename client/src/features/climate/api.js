import { api, apiEnvelope } from '../../services/apiClient.js'

const query = params => '?' + new URLSearchParams(Object.entries(params)
  .filter(([, value]) => value !== undefined && value !== null && value !== '')
  .map(([key, value]) => [key, String(value)])).toString()

export const climateApi = {
  policy: options => api('/climate/policy', options),
  forecast: (params, options) => api('/climate/forecast' + query(params), options),
  compatibility: (body, options) => api('/climate/compatibility', { ...options, method: 'POST', body }),
  recommend: (body, options) => api('/climate/recommend', { ...options, method: 'POST', body }),
  capsule: (body, options) => api('/climate/capsule', { ...options, method: 'POST', body }),
  listPlans: (params = {}, options) => apiEnvelope('/climate/plans' + query(params), options),
  getPlan: (id, options) => api('/climate/plans/' + encodeURIComponent(id), options),
  createPlan: (body, options) => api('/climate/plans', { ...options, method: 'POST', body }),
  updatePlan: (id, body, options) => api('/climate/plans/' + encodeURIComponent(id), { ...options, method: 'PATCH', body }),
  deletePlan: (id, options) => api('/climate/plans/' + encodeURIComponent(id), { ...options, method: 'DELETE' }),
  revisions: (id, options) => apiEnvelope('/climate/plans/' + encodeURIComponent(id) + '/revisions', options),
  restore: (id, body, options) => api('/climate/plans/' + encodeURIComponent(id) + '/restore', { ...options, method: 'POST', body }),
  // Shared platform reads (Berra). They return 503 FEATURE_UNAVAILABLE until the platform is merged.
  fabricDesigns: options => apiEnvelope('/designs?kind=fabric&limit=50', options),
  looks: options => apiEnvelope('/looks?limit=50', options),
  // Looks carry no version, so re-read the look right before patching to avoid overwriting a newer change.
  async addProductToLook(lookId, productId, options) {
    const look = await api('/looks/' + encodeURIComponent(lookId), options)
    if (look.productRefs.includes(productId)) return look
    return api('/looks/' + encodeURIComponent(lookId), { ...options, method: 'PATCH', body: { productRefs: [...look.productRefs, productId] } })
  },
}

export function isPending(error) {
  return error?.status === 503 && error?.code === 'FEATURE_UNAVAILABLE'
}
