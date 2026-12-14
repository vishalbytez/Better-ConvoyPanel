import http from '@/api/http'

import { Node, rawDataToNode } from '@/api/admin/nodes/getNodes'

const updateNodeDeploymentPause = async (
    nodeId: number,
    paused: boolean
): Promise<{ node: Node; released: number }> => {
    const { data } = await http.put(
        `/api/admin/nodes/${nodeId}/deployment-pause`,
        { paused }
    )

    return {
        node: rawDataToNode(data.data),
        released: data.meta?.released ?? 0,
    }
}

export default updateNodeDeploymentPause
