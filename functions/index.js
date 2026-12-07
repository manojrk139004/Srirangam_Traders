import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { getMessaging } from 'firebase-admin/messaging'
import { onDocumentCreated } from 'firebase-functions/v2/firestore'

initializeApp()

const db = getFirestore()
const messaging = getMessaging()

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
])

/**
 * Looks up all Owner users (`users` where `role == 'owner'`) and sends a high-priority
 * FCM push notification to every registered device token in their `fcmTokens` subcollection.
 * Cleans up invalid/unregistered tokens automatically.
 */
async function sendOwnerPushNotification({ title, body, data }) {
  const ownersSnap = await db.collection('users').where('role', '==', 'owner').get()
  if (ownersSnap.empty) return

  const tokenEntries = []
  await Promise.all(
    ownersSnap.docs.map(async (ownerDoc) => {
      const tokensSnap = await ownerDoc.ref.collection('fcmTokens').get()
      tokensSnap.forEach((tokenDoc) => {
        const token = tokenDoc.get('token') || tokenDoc.id
        if (typeof token === 'string' && token.length > 0) {
          tokenEntries.push({ token, ref: tokenDoc.ref })
        }
      })
    })
  )

  if (tokenEntries.length === 0) return

  const tokens = tokenEntries.map((entry) => entry.token)
  const response = await messaging.sendEachForMulticast({
    tokens,
    notification: { title, body },
    data: {
      title,
      body,
      ...data,
    },
    android: {
      priority: 'high',
      notification: {
        channelId: 'owner_alerts',
        priority: 'max',
        sound: 'default',
      },
    },
    webpush: {
      headers: {
        Urgency: 'high',
      },
      notification: {
        title,
        body,
        requireInteraction: true,
      },
    },
  })

  const cleanupPromises = []
  response.responses.forEach((res, idx) => {
    if (!res.success && res.error && INVALID_TOKEN_CODES.has(res.error.code)) {
      cleanupPromises.push(tokenEntries[idx].ref.delete().catch(() => {}))
    }
  })

  if (cleanupPromises.length > 0) {
    await Promise.all(cleanupPromises)
  }
}

/**
 * Instant Owner push alert whenever a new bill is created in `bills/{billId}`.
 */
export const onBillCreatedNotifyOwner = onDocumentCreated('bills/{billId}', async (event) => {
  const snap = event.data
  if (!snap) return

  const data = snap.data() || {}
  const invoice = String(data.invoiceNo || data.invoice || data.billNo || event.params.billId)
  const totalBoxes = Number(data.totalBoxes ?? data.boxes ?? 0)
  const customerName = String(data.customerName || data.customer || 'Walk-in Customer')

  const title = 'Sri Rangam Traders — New Bill'
  const body = `🧾 New Bill #${invoice} — ${totalBoxes} Boxes (${customerName})`

  await sendOwnerPushNotification({
    title,
    body,
    data: {
      type: 'bill_created',
      billId: String(event.params.billId),
      tag: `bill-${event.params.billId}`,
      url: '/',
    },
  })
})

/**
 * Instant Owner push alert whenever a tile return is logged in `returns/{returnId}`.
 */
export const onReturnCreatedNotifyOwner = onDocumentCreated('returns/{returnId}', async (event) => {
  const snap = event.data
  if (!snap) return

  const data = snap.data() || {}
  const boxes = Number(data.boxes ?? data.returnedBoxes ?? data.quantity ?? 0)
  const tileName = String(data.tileName || data.tile || data.sizeLabel || 'Tile Stock')

  const title = 'Sri Rangam Traders — Return Logged'
  const body = `↩️ Return Logged — +${boxes} Boxes Added (${tileName})`

  await sendOwnerPushNotification({
    title,
    body,
    data: {
      type: 'return_created',
      returnId: String(event.params.returnId),
      tag: `return-${event.params.returnId}`,
      url: '/',
    },
  })
})

/**
 * Instant Owner push alert whenever a draft bill or approval request is created in `draftBills/{draftId}`.
 */
export const onDraftBillCreatedNotifyOwner = onDocumentCreated('draftBills/{draftId}', async (event) => {
  const snap = event.data
  if (!snap) return

  const data = snap.data() || {}
  const status = String(data.status || 'draft')
  const isApprovalNeeded = status === 'pending_approval' || Boolean(data.requiresOwnerApproval)
  const customerName = String(data.customerName || 'Walk-in Customer')
  const totalBoxes = Number(data.totalBoxes ?? 0)
  const createdBy = String(data.createdByName || 'Staff')

  const title = isApprovalNeeded
    ? 'Sri Rangam Traders — Approval Needed'
    : 'Sri Rangam Traders — New Bill Draft'
  const body = isApprovalNeeded
    ? `📝 Approval Needed (${createdBy}) — ${totalBoxes} Boxes (${customerName})`
    : `📝 New Bill Draft (${createdBy}) — ${totalBoxes} Boxes (${customerName})`

  await sendOwnerPushNotification({
    title,
    body,
    data: {
      type: isApprovalNeeded ? 'draft_approval_needed' : 'draft_created',
      draftId: String(event.params.draftId),
      tag: `draft-${event.params.draftId}`,
      url: '/',
    },
  })
})
