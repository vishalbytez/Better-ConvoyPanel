import http from '@/api/http'

export type TaskAction = 'backup' | 'restart' | 'start' | 'shutdown' | 'stop'

export interface BackupOptions {
    mode?: 'snapshot' | 'suspend' | 'kill'
    compression?: 'none' | 'lzo' | 'gzip' | 'zstd'
    keep_last?: number | null
    delete_after_days?: number | null
}

export interface ScheduleCron {
    minute: string
    hour: string
    day_of_month: string
    month: string
    day_of_week: string
}

export interface ScheduleTask {
    id: number
    sequence_id: number
    action: TaskAction
    action_label: string
    time_offset: number
    continue_on_failure: boolean
    options: BackupOptions | null
}

export interface Schedule {
    id: number
    name: string
    cron: ScheduleCron
    timezone: string
    is_active: boolean
    is_processing: boolean
    only_when_online: boolean
    next_run_at: string | null
    last_run_at: string | null
    last_status: 'success' | 'failed' | 'skipped' | null
    last_message: string | null
    tasks: ScheduleTask[]
}

export interface ScheduleList {
    data: Schedule[]
    meta: { actions: Record<TaskAction, string>; max: number; max_tasks: number; backup_limit: number | null }
}

export interface SchedulePayload extends ScheduleCron {
    name: string
    timezone: string
    is_active: boolean
    only_when_online: boolean
}

export interface TaskPayload {
    action: TaskAction
    time_offset: number
    continue_on_failure: boolean
    options?: BackupOptions
}

const base = (uuid: string) => `/api/client/servers/${uuid}/schedules`

export const getSchedules = async (uuid: string): Promise<ScheduleList> => (await http.get(base(uuid))).data

export const createSchedule = async (uuid: string, payload: SchedulePayload) =>
    (await http.post(base(uuid), payload)).data.data as Schedule

export const updateSchedule = async (uuid: string, id: number, payload: SchedulePayload) =>
    (await http.put(`${base(uuid)}/${id}`, payload)).data.data as Schedule

export const deleteSchedule = (uuid: string, id: number) => http.delete(`${base(uuid)}/${id}`)

export const runSchedule = (uuid: string, id: number) => http.post(`${base(uuid)}/${id}/run`)

export const createTask = async (uuid: string, scheduleId: number, payload: TaskPayload) =>
    (await http.post(`${base(uuid)}/${scheduleId}/tasks`, payload)).data.data as ScheduleTask

export const updateTask = async (uuid: string, scheduleId: number, taskId: number, payload: TaskPayload) =>
    (await http.put(`${base(uuid)}/${scheduleId}/tasks/${taskId}`, payload)).data.data as ScheduleTask

export const deleteTask = (uuid: string, scheduleId: number, taskId: number) =>
    http.delete(`${base(uuid)}/${scheduleId}/tasks/${taskId}`)

export const scheduleToPayload = (s: Schedule): SchedulePayload => ({
    name: s.name,
    ...s.cron,
    timezone: s.timezone,
    is_active: s.is_active,
    only_when_online: s.only_when_online,
})
