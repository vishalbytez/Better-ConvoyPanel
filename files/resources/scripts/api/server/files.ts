import http from '@/api/http'

export interface ServerOsInfo {
    guest_agent_running: boolean
    platform: 'linux' | 'windows'
    os_id: string
    name: string
    version: string
    machine: string
    serial_available: boolean
    serial_active: boolean
    has_desktop: boolean
    default_display: 'novnc' | 'xtermjs'
    default_path: string
    error: string | null
}

export interface FileEntry {
    name: string
    path: string
    is_dir: boolean
    is_symlink: boolean
    symlink_target: string | null
    size: number
    modified: string | null
    permissions: string
}

export interface DirectoryListing {
    platform: 'linux' | 'windows'
    path: string
    parent: string | null
    entries: FileEntry[]
}

export interface FileReadResult {
    path: string
    name: string
    platform: 'linux' | 'windows'
    size: number
    is_binary: boolean
    too_large: boolean
    is_chunked?: boolean
    chunk_offset?: number
    chunk_length?: number
    has_more?: boolean
    content: string | null
}

export const getServerOsInfo = async (uuid: string): Promise<ServerOsInfo> => {
    const { data } = await http.get(`/api/client/servers/${uuid}/os-info`)
    return data.data
}

export const listFiles = async (
    uuid: string,
    path?: string
): Promise<DirectoryListing> => {
    const { data } = await http.get(`/api/client/servers/${uuid}/files/list`, {
        params: path !== undefined ? { path } : {},
    })
    return data.data
}

export const readFileContent = async (
    uuid: string,
    path: string,
    offset?: number,
    length?: number
): Promise<FileReadResult> => {
    const { data } = await http.get(`/api/client/servers/${uuid}/files/read`, {
        params: {
            path,
            ...(offset !== undefined ? { offset } : {}),
            ...(length !== undefined ? { length } : {}),
        },
    })
    return data.data
}

export const writeFileContent = async (
    uuid: string,
    path: string,
    content: string
): Promise<void> => {
    await http.post(`/api/client/servers/${uuid}/files/write`, {
        path,
        content,
    })
}

export const createFileOrDir = async (
    uuid: string,
    path: string,
    type: 'file' | 'directory'
): Promise<{ path: string }> => {
    const { data } = await http.post(`/api/client/servers/${uuid}/files/create`, {
        path,
        type,
    })
    return data.data
}

export const renameFileOrDir = async (
    uuid: string,
    from: string,
    to: string
): Promise<{ from: string; to: string }> => {
    const { data } = await http.post(`/api/client/servers/${uuid}/files/rename`, {
        from,
        to,
    })
    return data.data
}

export const deleteFiles = async (
    uuid: string,
    paths: string[]
): Promise<void> => {
    await http.post(`/api/client/servers/${uuid}/files/delete`, { paths })
}

export const uploadFile = async (
    uuid: string,
    directory: string,
    file: File
): Promise<{ path: string; name: string }> => {
    const form = new FormData()
    form.append('directory', directory)
    form.append('file', file)
    const { data } = await http.post(
        `/api/client/servers/${uuid}/files/upload`,
        form,
        {
            headers: { 'Content-Type': 'multipart/form-data' },
        }
    )
    return data.data
}

export const getDownloadUrl = (uuid: string, path: string): string =>
    `/api/client/servers/${uuid}/files/download?path=${encodeURIComponent(path)}`


export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024 * 1024 // 10 GB
const UPLOAD_CHUNK_SIZE = 2 * 1024 * 1024 // 2 MB chunks (works reliably behind Cloudflare 100 MB cap)

export const uploadFileChunked = async (
    uuid: string,
    directory: string,
    file: File,
    onProgress?: (loaded: number, total: number) => void,
    signal?: AbortSignal
): Promise<{ path: string; name: string }> => {
    if (file.size > MAX_UPLOAD_BYTES) {
        throw new Error('File exceeds the 10 GB upload limit.')
    }

    const initRes = await http.post(`/api/client/servers/${uuid}/files/upload/init`, {
        directory,
        filename: file.name,
        total_size: file.size,
    })
    const { tmp_path, target_path } = initRes.data.data as {
        tmp_path: string
        target_path: string
    }

    try {
        let offset = 0
        while (offset < file.size) {
            if (signal?.aborted) {
                throw new Error('Upload cancelled')
            }
            const end = Math.min(offset + UPLOAD_CHUNK_SIZE, file.size)
            const slice = file.slice(offset, end)
            const form = new FormData()
            form.append('tmp_path', tmp_path)
            form.append('chunk', slice, file.name)
            await http.post(`/api/client/servers/${uuid}/files/upload/chunk`, form, {
                headers: { 'Content-Type': 'multipart/form-data' },
                signal,
            })
            offset = end
            onProgress?.(offset, file.size)
        }

        await http.post(`/api/client/servers/${uuid}/files/upload/complete`, {
            tmp_path,
            target_path,
        })
        onProgress?.(file.size, file.size)
        return { path: target_path, name: file.name }
    } catch (err) {
        try {
            await http.post(`/api/client/servers/${uuid}/files/upload/abort`, { tmp_path })
        } catch {}
        throw err
    }
}
