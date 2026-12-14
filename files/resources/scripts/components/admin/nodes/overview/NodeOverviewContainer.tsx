import { PencilSquareIcon } from '@heroicons/react/20/solid'
import { Link } from 'react-router-dom'

import useNodeSWR from '@/api/admin/nodes/useNodeSWR'

import NodeContentBlock from '@/components/admin/nodes/NodeContentBlock'
import NodeDetailsBlock from '@/components/admin/nodes/overview/NodeDetailsBlock'

const NodeOverviewContainer = () => {
    const { data: node } = useNodeSWR()

    return (
        <NodeContentBlock title='Overview'>
            <div className='flex justify-end mb-4'>
                <Link
                    to={`/admin/nodes/${node.id}/settings/general`}
                    className='inline-flex items-center gap-2 px-3 py-1.5 rounded border border-accent-200 bg-background text-sm font-medium text-foreground hover:bg-accent-100 transition-colors'
                >
                    <PencilSquareIcon className='w-4 h-4' />
                    Edit Node
                </Link>
            </div>
            <div className='grid grid-cols-10 gap-6'>
                <NodeDetailsBlock />
            </div>
        </NodeContentBlock>
    )
}

export default NodeOverviewContainer
