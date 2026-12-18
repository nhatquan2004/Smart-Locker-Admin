import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { getLockerStationById, setBoxStatus, unlockBox } from '../../../service/lockerStation.service'
import type { TCompartment, TLockerStation } from '../../../types/lockerStation.type'
import { AppButton } from '../../../components/common'
import { useTranslation } from '../../../context/LanguageContext'
import type { TranslationKey } from '../../../i18n/translations'
import { useToast } from '../../../context/ToastContext'
import { useAuthStore } from '../../../store/useAuthStore'
import { AlertTriangle, CheckCircle2, Lock, Wrench, X } from 'lucide-react'
import { useLockerLiveStatus } from './useLockerLiveStatus'
import type { TUnlockPhase } from './useLockerLiveStatus'

// Server yêu cầu lý do từ 5 đến 200 ký tự khi mở khóa hoặc đổi trạng thái ngăn
const REASON_MIN = 5
const REASON_MAX = 200

const sizeKeys: Record<string, TranslationKey> = {
  small: 'ld.size.small',
  medium: 'ld.size.medium',
  large: 'ld.size.large',
}

// Nội dung và màu thông báo theo từng giai đoạn của lệnh mở khóa từ xa
const unlockBanner: Record<TUnlockPhase, { textKey: TranslationKey; className: string }> = {
  waiting: {
    textKey: 'ld.unlockWaiting',
    className: 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800 text-sky-800 dark:text-sky-300',
  },
  confirmed: {
    textKey: 'ld.unlockConfirmed',
    className: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300',
  },
  timeout: {
    textKey: 'ld.unlockNoConfirm',
    className: 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300',
  },
}

export function LockerDetailPage() {
  const navigate = useNavigate()
  const { lockerId } = useParams()
  const { t } = useTranslation()
  const toast = useToast()
  // Super Admin không xem được người nhận hàng trong ngăn tủ
  const isSuperAdmin = useAuthStore((state) => state.user?.role === 'super_admin')

  const [station, setStation] = useState<TLockerStation | null>(null)
  // Lưu id ngăn đang chọn để dữ liệu cảm biến cập nhật theo thời gian thực luôn hiển thị đúng ở khung chi tiết
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selectedCompartment: TCompartment | null =
    station?.compartments.find((c) => c.id === selectedId) ?? null
  const [isUnlocking, setIsUnlocking] = useState(false)
  const { unlockState, setUnlockState } = useLockerLiveStatus(station?.code, setStation)

  // Confirmation Modal State for Remote Unlock
  const [showUnlockModal, setShowUnlockModal] = useState(false)
  const [unlockReason, setUnlockReason] = useState('')

  // Maintenance Modal State
  const [showMaintenanceModal, setShowMaintenanceModal] = useState(false)
  const [maintenanceReason, setMaintenanceReason] = useState('')

  // Restore Confirmation Modal State
  const [showRestoreModal, setShowRestoreModal] = useState(false)
  const [restoreTargetComp, setRestoreTargetComp] = useState<{ id: string; code: string } | null>(null)
  const [restoreReason, setRestoreReason] = useState('')
  const [isChangingStatus, setIsChangingStatus] = useState(false)

  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    getLockerStationById(lockerId ?? '')
      .then((res) => {
        if (res) {
          setStation(res)
          if (res.compartments.length > 0) {
            setSelectedId(res.compartments[0].id)
          }
        } else {
          setNotFound(true)
        }
      })
      .catch(() => setNotFound(true))
  }, [lockerId])

  // Tải lại trạm sau khi đổi trạng thái ngăn, giữ nguyên ngăn đang chọn
  async function reloadStation(boxNumber?: number) {
    const fresh = await getLockerStationById(lockerId ?? '')
    if (!fresh) return
    setStation(fresh)
    const target = fresh.compartments.find((c) => c.boxNumber === boxNumber) ?? fresh.compartments[0]
    setSelectedId(target?.id ?? null)
  }

  function handleOpenUnlockModal() {
    setUnlockReason('')
    setShowUnlockModal(true)
  }

  async function handleConfirmRemoteUnlock() {
    if (!station || !selectedCompartment?.boxNumber || unlockReason.trim().length < REASON_MIN) return
    const { boxNumber, code: compCode } = selectedCompartment
    const reason = unlockReason.trim()

    setIsUnlocking(true)
    setShowUnlockModal(false)
    // Đặt trạng thái chờ trước khi gọi API vì tủ có thể xác nhận nhanh hơn cả phản hồi HTTP
    setUnlockState({ boxNumber, code: compCode, reason, phase: 'waiting' })

    try {
      await unlockBox(station.code, boxNumber, reason)
    } catch (err) {
      // Trạm ngoại tuyến, vừa mở gần đây hoặc không gửi được lệnh: hiển thị đúng lý do từ server
      setUnlockState(null)
      toast.error(t('ld.unlockFailed', { message: err instanceof Error ? err.message : '' }))
    } finally {
      setIsUnlocking(false)
    }
  }

  // Báo kết quả bằng toast khi tủ xác nhận mở khóa hoặc hết thời gian chờ mà chưa có xác nhận
  useEffect(() => {
    if (unlockState?.phase === 'confirmed') {
      toast.success(t('ld.unlockedToast', { code: unlockState.code, reason: unlockState.reason }))
    } else if (unlockState?.phase === 'timeout') {
      toast.warning(t('ld.unlockNoConfirm', { code: unlockState.code }))
    }
    // Chỉ chạy khi giai đoạn đổi, tránh lặp toast mỗi lần giao diện render lại
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlockState?.phase])

  function handleOpenMaintenanceModal() {
    setMaintenanceReason('')
    setShowMaintenanceModal(true)
  }

  async function handleConfirmMaintenance() {
    if (!station || !selectedCompartment?.boxNumber || maintenanceReason.trim().length < REASON_MIN) return
    const { boxNumber, code: compCode } = selectedCompartment

    setIsChangingStatus(true)
    try {
      await setBoxStatus(station.code, boxNumber, 'MAINTENANCE', maintenanceReason.trim())
      setShowMaintenanceModal(false)
      await reloadStation(boxNumber)
      toast.success(t('ld.maintToast', { code: compCode }))
    } catch (err) {
      toast.error(t('ld.statusFailed', { message: err instanceof Error ? err.message : '' }))
    } finally {
      setIsChangingStatus(false)
    }
  }

  function handleRestoreCompartment(compId: string, compCode: string) {
    // Mở modal xác nhận thay vì window.confirm() — nhất quán với Bảo trì Modal
    setRestoreTargetComp({ id: compId, code: compCode })
    setRestoreReason(t('ld.restoreDefaultReason'))
    setShowRestoreModal(true)
  }

  async function handleConfirmRestore() {
    if (!restoreTargetComp || !station || restoreReason.trim().length < REASON_MIN) return
    const comp = station.compartments.find((c) => c.id === restoreTargetComp.id)
    if (!comp?.boxNumber) return

    setIsChangingStatus(true)
    try {
      await setBoxStatus(station.code, comp.boxNumber, 'AVAILABLE', restoreReason.trim())
      setShowRestoreModal(false)
      setRestoreTargetComp(null)
      await reloadStation(comp.boxNumber)
      toast.success(t('ld.restoreToast', { code: comp.code }))
    } catch (err) {
      toast.error(t('ld.statusFailed', { message: err instanceof Error ? err.message : '' }))
    } finally {
      setIsChangingStatus(false)
    }
  }

  if (!station) {
    return (
      <div className="p-8 text-center text-slate-500">
        <p>{notFound ? t('ld.notFound', { code: lockerId ?? '' }) : t('common.loading')}</p>
        {notFound && (
          <button
            type="button"
            onClick={() => navigate('/lockers')}
            className="mt-3 text-[12px] font-bold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
          >
            ← {t('common.back')}
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6 max-w-[1250px] relative">

      {/* Hero */}
      <section data-reveal className="relative overflow-hidden rounded-2xl glass-card hero-gradient p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 shadow-xs border border-slate-200 dark:border-slate-800">
        <div className="relative z-10 flex-1 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/lockers')}
            className="inline-flex items-center gap-1.5 text-[12px] font-bold text-sky-600 dark:text-sky-400 hover:underline mb-3 transition-colors cursor-pointer"
          >
            ← {t('common.back')}
          </button>

          <div className="flex items-center gap-3 mb-1">
            <span className="text-[10px] font-mono text-sky-800 dark:text-sky-300 font-bold bg-sky-100 dark:bg-sky-950/60 px-2 py-0.5 rounded border border-sky-200 dark:border-sky-800">
              {station.code}
            </span>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase font-bold">{station.orgName}</span>
          </div>
          <h1 className="text-[22px] font-bold text-slate-900 dark:text-white leading-tight truncate">{station.name}</h1>
          <p className="mt-1 text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed max-w-lg">📍 {station.location}</p>
        </div>

        <div className="relative z-10 flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => navigate(`/lockers/${station.id}/hardware`)}
            className="btn-sec-custom h-10 px-4 rounded-xl text-[13px] font-bold border transition-all cursor-pointer shadow-2xs active:scale-95 flex items-center gap-1.5"
          >
            🔧 {t('lockers.hardwareSensors')}
          </button>
        </div>
      </section>

      {/* Main Layout: Physical Locker Rack (Left) & Inspector Drawer (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

        {/* Left Col: Interactive Physical Cabinet Rack Simulation (7 cols) */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <div className="setting-card-custom p-6 rounded-2xl shadow-xs flex flex-col gap-5 border">
            <div className="flex flex-col items-start gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <span className="text-[10px] font-mono font-bold text-sky-600 dark:text-sky-400 uppercase bg-sky-50 dark:bg-sky-950/60 px-2.5 py-0.5 rounded-full border border-sky-200 dark:border-sky-800">
                  {t('ld.rackView')}
                </span>
                <h2 className="setting-title-custom text-[16px] font-bold mt-1.5">{t('lockers.title')}</h2>
              </div>

              {/* Status Legend */}
              <div className="grid w-full grid-cols-3 gap-2 text-[11.5px] font-semibold text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" />
                  <span>{t('ld.legendAvailable')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-sky-500" />
                  <span>{t('ld.legendOccupied')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
                  <span>{t('ld.legendMaintenance')}</span>
                </span>
              </div>
            </div>

            {/* Cabinet Physical Frame Box */}
            <div className="p-5 rounded-2xl bg-slate-900 dark:bg-slate-950 border-4 border-slate-800 shadow-inner flex flex-col gap-4">
              <div className="flex items-center justify-between text-white text-[11px] font-mono px-2">
                <span className="font-bold tracking-wider text-slate-300">{t('ld.masterPanel')}</span>
                <span className={`font-bold ${station.status === 'online' ? 'text-emerald-400' : station.status === 'offline' ? 'text-red-400' : 'text-amber-400'}`}>
                  {t(station.status === 'online' ? 'lk.statusOnline' : station.status === 'offline' ? 'lk.statusOffline' : 'lk.statusWarning')} · {station.lastHeartbeat}
                </span>
              </div>

              {/* Locker Doors Rack Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {station.compartments.map((comp) => {
                  const isSelected = selectedCompartment?.id === comp.id
                  const isAvailable = comp.status === 'available'
                  const isOccupied = comp.status === 'occupied'

                  return (
                    <button
                      key={comp.id}
                      type="button"
                      onClick={() => setSelectedId(comp.id)}
                      className={[
                        "flex flex-col items-center justify-between p-4 rounded-xl border-2 transition-all cursor-pointer relative overflow-hidden select-none",
                        comp.size === 'large' ? "min-h-[140px]" : comp.size === 'medium' ? "min-h-[110px]" : "min-h-[90px]",
                        isSelected ? "ring-4 ring-sky-400 scale-[1.02]" : "",
                        isAvailable
                          ? "bg-emerald-950/70 border-emerald-500/60 text-emerald-100 hover:bg-emerald-900/80"
                          : isOccupied
                            ? "bg-sky-950/70 border-sky-500/60 text-sky-100 hover:bg-sky-900/80"
                            : "bg-red-950/70 border-red-500/60 text-red-100 hover:bg-red-900/80",
                      ].join(" ")}
                    >
                      {/* Door Code Header */}
                      <div className="flex items-center justify-between w-full text-[11px] font-mono font-bold">
                        <span>{comp.code}</span>
                        <span className="uppercase text-[9px] opacity-80 px-1.5 py-0.5 rounded bg-black/40">{comp.size}</span>
                      </div>

                      {/* Status LED Dot */}
                      <div className="my-2 flex flex-col items-center gap-1">
                        <span className={`w-3 h-3 rounded-full ${isAvailable ? 'bg-emerald-400 shadow-md shadow-emerald-400/50 animate-pulse' :
                            isOccupied ? 'bg-sky-400 shadow-md shadow-sky-400/50' : 'bg-red-500 animate-ping'
                          }`} />
                        <span className="text-[11px] font-bold">
                          {isAvailable ? 'VACANT' : isOccupied ? 'OCCUPIED' : 'FAULT'}
                        </span>
                      </div>

                      {/* Lock status indicator at bottom */}
                      <div className="text-[9px] font-mono text-slate-300">
                        {comp.hardwareState.doorSwitch === 'DOOR_CLOSED' ? '🔒 ' + t('ld.doorClosed') : '🔓 ' + t('ld.doorOpen')}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Right Col: Selected Compartment Inspector & Remote Controls (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {selectedCompartment ? (
            <div className="setting-card-custom p-6 rounded-2xl shadow-xs flex flex-col gap-5 border sticky top-6">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <span className="text-[10px] font-mono font-bold text-sky-600 dark:text-sky-400 uppercase bg-sky-50 dark:bg-sky-950/60 px-2.5 py-0.5 rounded-full border border-sky-200 dark:border-sky-800">
                    {t('ld.inspector')}
                  </span>
                  <h3 className="setting-title-custom text-[18px] font-bold mt-1.5">{t('common.details')} {selectedCompartment.code}</h3>
                </div>
                <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800 capitalize">
                  {t('ld.sizeLabel', { size: t(sizeKeys[selectedCompartment.size] ?? 'ld.size.small') })}
                </span>
              </div>

              {unlockState && (
                <div className={`p-3 rounded-xl border text-[12px] font-bold leading-relaxed animate-fade-in ${unlockBanner[unlockState.phase].className}`}>
                  {t(unlockBanner[unlockState.phase].textKey, { code: unlockState.code })}
                </div>
              )}

              {/* Parcel / Shipment Info if Occupied */}
              {selectedCompartment.currentShipment && isSuperAdmin ? (
                <div className="p-4 rounded-xl setting-input-custom text-center text-[12px] font-bold">
                  <span>{t('lockers.statusOccupied')}</span>
                </div>
              ) : selectedCompartment.currentShipment ? (
                <div className="p-4 rounded-xl bg-sky-50/70 dark:bg-sky-950/40 border border-sky-200/80 dark:border-sky-800/80 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono font-bold text-sky-700 dark:text-sky-300">{t('shipments.title')}</span>
                    <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">{selectedCompartment.currentShipment.storedAt}</span>
                  </div>
                  <p className="text-[15px] font-bold text-slate-900 dark:text-white">{selectedCompartment.currentShipment.recipientName}</p>
                  <p className="text-[12px] font-mono text-slate-700 dark:text-slate-300 font-semibold">{t('ld.phone', { phone: selectedCompartment.currentShipment.recipientPhone })}</p>
                  <div className="pt-2 border-t border-sky-200/60 dark:border-sky-800/60 flex items-center justify-between text-[12px]">
                    <span className="setting-desc-custom">{t('ld.trackingCode')}</span>
                    <span className="font-mono font-bold text-sky-800 dark:text-sky-300">{selectedCompartment.currentShipment.shipmentCode}</span>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl setting-input-custom text-center text-[12px] font-bold">
                  <span>{t('lockers.statusAvailable')}</span>
                </div>
              )}

              {/* Hardware Sensors Status */}
              <div className="flex flex-col gap-2">
                <h4 className="text-[12px] font-mono font-bold setting-desc-custom uppercase">{t('lockers.hardwareSensors')}</h4>
                <div className="grid grid-cols-2 gap-2 text-[12px]">
                  <div className="p-2.5 rounded-xl setting-input-custom flex flex-col gap-1">
                    <span className="text-[10px] opacity-70 font-mono">{t('lockers.doorStatus')}</span>
                    <span className={`font-bold font-mono ${selectedCompartment.hardwareState.doorSwitch === 'DOOR_OPEN' ? 'text-amber-500' : 'setting-title-custom'}`}>
                      {selectedCompartment.hardwareState.doorSwitch}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl setting-input-custom flex flex-col gap-1">
                    <span className="text-[10px] opacity-70 font-mono">{t('lockers.irSensor')}</span>
                    <span className="font-bold font-mono setting-title-custom">
                      {selectedCompartment.hardwareState.irObjectSensor}
                    </span>
                  </div>
                </div>
              </div>

              {/* Actions Section */}
              <div className="pt-2 flex flex-col gap-2">
                {selectedCompartment.status === 'maintenance' || selectedCompartment.status === 'fault' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleRestoreCompartment(selectedCompartment.id, selectedCompartment.code)}
                      className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[13px] transition-all cursor-pointer shadow-md shadow-emerald-600/20 flex items-center justify-center gap-1.5 active:scale-95"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{t('ld.restoreBtn', { code: selectedCompartment.code })}</span>
                    </button>
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11.5px] font-medium text-center">
                      {t('ld.maintenanceNotice')}
                    </div>
                  </>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <AppButton
                      className="h-11 text-[12.5px]"
                      disabled={isUnlocking || station.status === 'offline'}
                      onClick={handleOpenUnlockModal}
                    >
                      {isUnlocking ? t('common.saving') : `🔓 ${t('lockers.unlockLocker')}`}
                    </AppButton>
                    <button
                      type="button"
                      onClick={handleOpenMaintenanceModal}
                      disabled={selectedCompartment.status === 'occupied'}
                      className="h-11 px-3 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-600 hover:text-white transition-all text-[12.5px] font-bold cursor-pointer shadow-2xs flex items-center justify-center gap-1.5 active:scale-95"
                    >
                      <Wrench className="w-4 h-4" />
                      <span>{t('ld.setMaintenance')}</span>
                    </button>
                  </div>
                )}
                {station.status === 'offline' && (
                  <p className="text-[11.5px] text-amber-700 dark:text-amber-300 text-center">{t('ld.offlineNoUnlock')}</p>
                )}
                {selectedCompartment.status === 'occupied' && (
                  <p className="text-[11.5px] text-slate-500 dark:text-slate-400 text-center">{t('ld.occupiedNoMaint')}</p>
                )}
              </div>
            </div>
          ) : (
            <div className="p-6 rounded-2xl setting-card-custom text-center setting-desc-custom text-[13px]">
              {t('lockers.desc')}
            </div>
          )}
        </div>

      </div>

      {/* Confirmation Modal for Remote Unlock */}
      {showUnlockModal && selectedCompartment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden flex flex-col p-6 gap-4">
            
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/80 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-[16px] font-bold text-slate-900 dark:text-white leading-snug">
                    {t('ld.unlockTitle')}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    {t('ld.compartmentLabel')} <strong className="text-sky-600 dark:text-sky-400 font-bold">{selectedCompartment.code}</strong> ({station.name})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowUnlockModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body / Notice */}
            <div className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 text-[12px] text-amber-800 dark:text-amber-300 leading-relaxed">
              ⚠️ <strong>{t('ld.warningLabel')}</strong> {t('ld.unlockWarning')}
            </div>

            {/* Required Reason Textarea */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span>{t('ld.unlockReason')} <span className="text-red-500">*</span></span>
                <span className="text-[11px] text-slate-400 font-normal">{t('ld.required')}</span>
              </label>
              <textarea
                required
                rows={3}
                value={unlockReason}
                maxLength={REASON_MAX}
                onChange={(e) => setUnlockReason(e.target.value)}
                placeholder={t('ld.unlockReasonPlaceholder')}
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-sky-500 transition-colors"
              />
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowUnlockModal(false)}
                className="h-10 px-4 rounded-xl text-[12.5px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>

              <button
                type="button"
                disabled={unlockReason.trim().length < REASON_MIN || isUnlocking}
                onClick={handleConfirmRemoteUnlock}
                className={`h-10 px-4 rounded-xl text-[12.5px] font-bold transition-all flex items-center gap-1.5 shadow-sm ${
                  unlockReason.trim().length < REASON_MIN || isUnlocking
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 border border-slate-300 dark:border-slate-700 cursor-not-allowed opacity-75'
                    : 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer active:scale-95'
                }`}
              >
                <Lock className="w-4 h-4" />
                <span>{isUnlocking ? t('ld.opening') : t('ld.confirmUnlock')}</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Confirmation Modal for Maintenance */}
      {showMaintenanceModal && selectedCompartment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden flex flex-col p-6 gap-4">
            
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/80 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                  <Wrench className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-[16px] font-bold text-slate-900 dark:text-white leading-snug">
                    {t('ld.maintTitle')}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    {t('ld.compartmentLabel')} <strong className="text-sky-600 dark:text-sky-400 font-bold">{selectedCompartment.code}</strong> ({station.name})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMaintenanceModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body / Notice */}
            <div className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 text-[12px] text-amber-800 dark:text-amber-300 leading-relaxed">
              ⚠️ <strong>{t('ld.warningLabel')}</strong> {t('ld.maintWarn1')} <strong>{t('ld.maintWarnBold')}</strong> {t('ld.maintWarn2')}
            </div>

            {/* Required Reason Textarea */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span>{t('ld.maintReason')} <span className="text-red-500">*</span></span>
                <span className="text-[11px] text-slate-400 font-normal">{t('ld.required')}</span>
              </label>
              <textarea
                required
                rows={3}
                value={maintenanceReason}
                maxLength={REASON_MAX}
                onChange={(e) => setMaintenanceReason(e.target.value)}
                placeholder={t('ld.maintReasonPlaceholder')}
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-sky-500 transition-colors"
              />
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowMaintenanceModal(false)}
                className="h-10 px-4 rounded-xl text-[12.5px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>

              <button
                type="button"
                disabled={maintenanceReason.trim().length < REASON_MIN || isChangingStatus}
                onClick={handleConfirmMaintenance}
                className={`h-10 px-4 rounded-xl text-[12.5px] font-bold transition-all flex items-center gap-1.5 shadow-sm ${
                  maintenanceReason.trim().length < REASON_MIN || isChangingStatus
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 border border-slate-300 dark:border-slate-700 cursor-not-allowed opacity-75'
                    : 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer active:scale-95'
                }`}
              >
                <Wrench className="w-4 h-4" />
                <span>{t('ld.confirmMaint')}</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Confirmation Modal for Restore Compartment */}
      {showRestoreModal && restoreTargetComp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden flex flex-col p-6 gap-4">

            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/80 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-[16px] font-bold text-slate-900 dark:text-white leading-snug">
                    {t('ld.restoreTitle')}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    {t('ld.compartmentLabel')} <strong className="text-sky-600 dark:text-sky-400 font-bold">{restoreTargetComp.code}</strong> ({station.name})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setShowRestoreModal(false); setRestoreTargetComp(null) }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Confirmation Message */}
            <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 text-[12.5px] text-emerald-800 dark:text-emerald-300 leading-relaxed">
              ✅ {t('ld.restoreQ1')} <strong>{restoreTargetComp.code}</strong> {t('ld.restoreQ2')} <strong>{t('ld.restoreQ3')}</strong>{t('ld.restoreQ4')}
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] font-semibold text-slate-700 dark:text-slate-300">
                {t('ld.restoreReason')} <span className="text-red-500">*</span>
              </label>
              <textarea
                rows={2}
                value={restoreReason}
                maxLength={REASON_MAX}
                onChange={(e) => setRestoreReason(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 transition-colors"
              />
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => { setShowRestoreModal(false); setRestoreTargetComp(null) }}
                className="h-10 px-4 rounded-xl text-[12.5px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={restoreReason.trim().length < REASON_MIN || isChangingStatus}
                className="h-10 px-4 rounded-xl text-[12.5px] font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white cursor-pointer active:scale-95 transition-all shadow-md shadow-emerald-600/20 flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{t('ld.confirmRestore')}</span>
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  )
}
