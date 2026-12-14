import http from '@/api/http'

export interface DiskUsageData {
    available: boolean
    used: number | null
    total: number | null
}

const getDiskUsage = async (uuid: string): Promise<DiskUsageData> => {
    const {
        data: { data },
    } = await http.get(`/api/client/servers/${uuid}/disk-usage`)

    return {
        available: Boolean(data.available),
        used: data.used ?? null,
        total: data.total ?? null,
    }
}

export default getDiskUsage
