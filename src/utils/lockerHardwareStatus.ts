import type { TLockerStation } from '../types/lockerStation.type'
import type { THardwareStatusEvent } from '../service/socket.service'
import { toHardwareState } from '../service/lockerStation.service'
import { formatRelativeTime } from '../i18n/format'

// Áp một sự kiện cảm biến lên trạm tủ: cập nhật cửa và hàng của ngăn, đồng bộ trạng thái online/offline và thời điểm tín hiệu gần nhất
export function applyHardwareStatus(station: TLockerStation, event: THardwareStatusEvent): TLockerStation {
  const signalAt = new Date(event.timestamp).toISOString()
  const signal = formatRelativeTime(signalAt)

  // Bản tin cấp ngăn cập nhật một ngăn, bản tin nhịp tim cấp trạm cập nhật mọi ngăn có trong danh sách
  const updates = new Map<number, { doorStatus: 'OPEN' | 'CLOSED'; hasItem: boolean }>()
  if (event.boxNumber > 0 && event.doorStatus) {
    updates.set(event.boxNumber, { doorStatus: event.doorStatus, hasItem: event.hasItem === true })
  }
  event.boxes?.forEach((box) => updates.set(box.boxNumber, box))

  const compartments = station.compartments.map((comp) => {
    const update = comp.boxNumber !== undefined ? updates.get(comp.boxNumber) : undefined
    return update ? { ...comp, hardwareState: toHardwareState(update.doorStatus, update.hasItem, signal) } : comp
  })

  // Trạm đang bảo trì giữ nguyên trạng thái, giống cách server không ghi đè khi nhận tín hiệu
  const status =
    station.status === 'warning' ? station.status : event.event === 'OFFLINE' ? 'offline' : 'online'

  return {
    ...station,
    status,
    compartments,
    lastHeartbeat: event.event === 'OFFLINE' ? station.lastHeartbeat : signal,
    lastHeartbeatAt: event.event === 'OFFLINE' ? station.lastHeartbeatAt : signalAt,
  }
}
