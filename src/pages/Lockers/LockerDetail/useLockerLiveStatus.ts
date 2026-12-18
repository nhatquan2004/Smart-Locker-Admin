import { useEffect, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { TLockerStation } from '../../../types/lockerStation.type'
import { subscribeLockerHardware } from '../../../service/socket.service'
import type { THardwareStatusEvent } from '../../../service/socket.service'
import { applyHardwareStatus } from '../../../utils/lockerHardwareStatus'

// Thời gian chờ tủ xác nhận sau khi server đã gửi lệnh, và thời gian giữ thông báo sau khi có kết quả
const UNLOCK_CONFIRM_TIMEOUT_MS = 8000
const UNLOCK_RESULT_VISIBLE_MS = 6000

export type TUnlockPhase = 'waiting' | 'confirmed' | 'timeout'

export type TUnlockState = {
  boxNumber: number
  code: string
  reason: string
  phase: TUnlockPhase
}

// Chuyển lệnh mở khóa sang đã xác nhận khi đúng ngăn đó báo đã mở chốt hoặc cửa đã mở, các sự kiện khác giữ nguyên trạng thái
function confirmUnlock(state: TUnlockState, event: THardwareStatusEvent): TUnlockState {
  const isConfirmEvent = event.event === 'DOOR_UNLOCKED' || event.event === 'DOOR_OPENED'
  if (!isConfirmEvent || event.boxNumber !== state.boxNumber || state.phase === 'confirmed') return state
  return { ...state, phase: 'confirmed' }
}

// Nhận trạng thái cảm biến của trạm theo thời gian thực qua socket để cập nhật lưới ngăn, đồng thời theo dõi lệnh mở khóa đang chờ tủ xác nhận
export function useLockerLiveStatus(
  lockerCode: string | undefined,
  setStation: Dispatch<SetStateAction<TLockerStation | null>>,
) {
  const [unlockState, setUnlockState] = useState<TUnlockState | null>(null)

  useEffect(() => {
    if (!lockerCode) return
    return subscribeLockerHardware(lockerCode, (event) => {
      setStation((prev) => (prev ? applyHardwareStatus(prev, event) : prev))
      setUnlockState((prev) => (prev ? confirmUnlock(prev, event) : prev))
    })
  }, [lockerCode, setStation])

  // Hết thời gian chờ thì báo chưa có xác nhận, các kết quả còn lại tự ẩn sau một lúc
  useEffect(() => {
    if (!unlockState) return
    const isWaiting = unlockState.phase === 'waiting'
    const timer = window.setTimeout(
      () => setUnlockState((prev) => (isWaiting && prev ? { ...prev, phase: 'timeout' } : null)),
      isWaiting ? UNLOCK_CONFIRM_TIMEOUT_MS : UNLOCK_RESULT_VISIBLE_MS,
    )
    return () => window.clearTimeout(timer)
  }, [unlockState])

  return { unlockState, setUnlockState }
}
