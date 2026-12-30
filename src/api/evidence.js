
import { apiRequest } from './client.js'

export async function uploadEvidenceDirect({
  preparePath,
  finalizePath,
  file,
  association = {},
}) {
  const metadata = {
    originalFilename: file.name,
    mediaType: file.type,
    sizeBytes: file.size,
  }

  // 1. Ask our backend for an authorized upload URL.
  const preparedResponse = await apiRequest(preparePath, {
    method: 'POST',
    body: {
      file: metadata,
      ...association,
    },
  })

  const upload = preparedResponse?.data?.item

  if (
    !upload?.signedUrl ||
    !upload?.storageKey ||
    !upload?.uploadTicket
  ) {
    throw new Error('The server returned an incomplete upload authorization.')
  }

  // 2. Upload directly to private Supabase storage.
  const storageResponse = await fetch(upload.signedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': metadata.mediaType,
    },
    body: file,
  })

  if (!storageResponse.ok) {
    throw new Error(
      `Evidence storage upload failed (${storageResponse.status}). Please retry.`
    )
  }

  // 3. Ask our backend to verify and register the uploaded file.
  const finalizedResponse = await apiRequest(finalizePath, {
    method: 'POST',
    body: {
      file: metadata,
      storageKey: upload.storageKey,
      uploadTicket: upload.uploadTicket,
      ...association,
    },
  })

  const item = finalizedResponse?.data?.item

  if (!item?.id) {
    throw new Error('The server did not confirm the evidence upload.')
  }

  return item
}
