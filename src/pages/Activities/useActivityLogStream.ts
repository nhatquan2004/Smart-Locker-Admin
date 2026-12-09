import { useEffect, useRef, useState } from 'react'
import { getNotificationSocket, subscribeActivityLogRoom } from '../../service/socket.service'

// Thời gian gom các nhật ký đến dồn dập thành một lần tải lại
const RELOAD_DEBOUNCE_MS = 1000

// Nghe tín hiệu nhật ký thao tác mới qua socket và gọi onNewLog (đã gom nhóm); trả về trạng thái đang nhận trực tiếp
export function useActivityLogStream(onNewLog: () => void): boolean {
  const [isLive, setIsLive] = useState(false)
  const onNewLogRef = useRef(onNewLog)

  // Luôn giữ callback mới nhất để không phải đăng ký lại socket mỗi lần trang render
  useEffect(() => {
    onNewLogRef.current = onNewLog
  }, [onNewLog])

  useEffect(() => {
    const socket = getNotificationSocket()
    const unsubscribe = subscribeActivityLogRoom()
    let timer: number | undefined

    const handleJoined = () => setIsLive(true)
    const handleOffline = () => setIsLive(false)
    const handleDenied = (payload?: { room?: string }) => {
      if (payload?.room === 'activity_logs') setIsLive(false)
    }
    const handleNewLog = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => onNewLogRef.current(), RELOAD_DEBOUNCE_MS)
    }

    socket.on('joined_activity_logs', handleJoined)
    socket.on('disconnect', handleOffline)
    socket.on('join_denied', handleDenied)
    socket.on('ACTIVITY_LOG_NEW', handleNewLog)

    return () => {
      window.clearTimeout(timer)
      socket.off('joined_activity_logs', handleJoined)
      socket.off('disconnect', handleOffline)
      socket.off('join_denied', handleDenied)
      socket.off('ACTIVITY_LOG_NEW', handleNewLog)
      unsubscribe()
    }
  }, [])

  return isLive
}
