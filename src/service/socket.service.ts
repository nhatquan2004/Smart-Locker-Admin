import { io, Socket } from 'socket.io-client'
import { getStoredTokens } from './api.client'

const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000'

export type TNewPendingResidentEvent = {
  type: 'NEW_PENDING_RESIDENT'
  title: string
  message: string
  resident: {
    id: string
    name: string
    phone: string
    email?: string
    apartment?: string
    buildingId: string
    createdAt: string
  }
  timestamp: string
}

export type TResidentApprovalResultEvent = {
  type: 'RESIDENT_APPROVAL_RESULT'
  residentId: string
  status: 'ACTIVE' | 'REJECTED'
  apartment?: string
  reason?: string
  timestamp: string
}

export type TPackageNewEvent = {
  type: 'PACKAGE_NEW'
  title: string
  message: string
  package: {
    id: string
    trackingNumber: string
    boxNumber: number
    lockerName: string
    lockerCode: string
    carrierName: string
    droppedOffAt: string
  }
  timestamp: string
}

export type TActivityLogNewEvent = {
  id: string
  buildingId?: string
  category: string
  status: string
  createdAt: string
  timestamp: number
}

// Sự kiện cảm biến phần cứng: bản tin cấp ngăn có boxNumber > 0 kèm cửa và hàng, bản tin nhịp tim cấp trạm có boxNumber = 0 kèm danh sách ngăn
export type THardwareStatusEvent = {
  lockerCode: string
  boxNumber: number
  event: string
  doorStatus?: 'OPEN' | 'CLOSED'
  hasItem?: boolean
  boxes?: { boxNumber: number; doorStatus: 'OPEN' | 'CLOSED'; hasItem: boolean }[]
  timestamp: number
}

let socket: Socket | null = null

/**
 * Khởi tạo hoặc lấy kết nối socket hiện có đến namespace /notifications
 */
export function getNotificationSocket(): Socket {
  if (!socket) {
    socket = io(`${BASE_URL}/notifications`, {
      // Start with polling so the browser can send the ngrok bypass header.
      transports: ['polling', 'websocket'],
      extraHeaders: { 'ngrok-skip-browser-warning': 'true' },
      withCredentials: false,
      // Gửi access token mới nhất mỗi lần bắt tay (đọc từ localStorage vì api.client cập nhật token tại đó khi refresh)
      auth: (cb) => {
        const { accessToken } = getStoredTokens()
        cb(accessToken ? { token: accessToken } : {})
      },
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
    })

    socket.on('connect', () => {
      console.log('⚡ [Socket] Đã kết nối tới WebSocket Notifications Gateway:', socket?.id)
    })

    socket.on('disconnect', (reason) => {
      console.log('⚡ [Socket] Mất kết nối Socket:', reason)
    })

    socket.on('connect_error', (error) => {
      console.warn('⚡ [Socket] Lỗi kết nối Socket:', error.message)
    })
  }

  return socket
}

/**
 * Yêu cầu tham gia phòng thông báo của một Tòa Nhà
 */
export function joinBuildingRoom(buildingId: string) {
  const s = getNotificationSocket()
  if (s.connected) {
    s.emit('join_building', { buildingId })
  } else {
    s.once('connect', () => {
      s.emit('join_building', { buildingId })
    })
  }
}

/**
 * Rời khỏi phòng thông báo của Tòa Nhà
 */
export function leaveBuildingRoom(buildingId: string) {
  if (socket && socket.connected) {
    socket.emit('leave_building', { buildingId })
  }
}

// Vào phòng nhật ký thao tác (server tự chọn phòng theo token) và tự vào lại mỗi lần socket kết nối lại; trả về hàm rời phòng
export function subscribeActivityLogRoom(): () => void {
  const s = getNotificationSocket()
  const join = () => s.emit('join_activity_logs')

  if (s.connected) join()
  s.on('connect', join)

  return () => {
    s.off('connect', join)
    if (s.connected) s.emit('leave_activity_logs')
  }
}

// Vào phòng của một trạm tủ để nhận trạng thái cảm biến theo thời gian thực, tự vào lại mỗi lần socket kết nối lại; trả về hàm rời phòng
export function subscribeLockerHardware(
  lockerCode: string,
  onStatus: (event: THardwareStatusEvent) => void,
): () => void {
  const s = getNotificationSocket()
  const join = () => s.emit('join_locker', { lockerCode })
  const handle = (event: THardwareStatusEvent) => {
    if (event.lockerCode?.toUpperCase() === lockerCode.toUpperCase()) onStatus(event)
  }

  if (s.connected) join()
  s.on('connect', join)
  s.on('HARDWARE_STATUS', handle)

  return () => {
    s.off('connect', join)
    s.off('HARDWARE_STATUS', handle)
    if (s.connected) s.emit('leave_locker', { lockerCode })
  }
}

/**
 * Đóng kết nối socket hoàn toàn (khi logout)
 */
export function disconnectSocket() {
  if (socket) {
    socket.disconnect()
    socket = null
  }
}
