import useNotify from '@/util/useNotify'
import usePagination from '@/util/usePagination'
import { CheckIcon } from '@heroicons/react/20/solid'
import { useDebouncedValue } from '@mantine/hooks'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { User } from '@/api/admin/users/getUsers'
import { impersonateUser } from '@/api/admin/users/impersonateUser'
import useUsersSWR from '@/api/admin/users/useUsersSWR'

import Menu from '@/components/elements/Menu'
import PageContentBlock from '@/components/elements/PageContentBlock'
import Pagination from '@/components/elements/Pagination'
import Spinner from '@/components/elements/Spinner'
import Table, {
    Actions,
    ColumnArray,
    RowActionsProps,
} from '@/components/elements/displays/Table'

import SearchBar from '@/components/admin/SearchBar'
import CreateUserModal from '@/components/admin/users/CreateUserModal'

const columns: ColumnArray<User> = [
    {
        accessor: 'name',
        header: 'Name',
        cell: ({ value, row }) => (
            <Link
                to={`/admin/users/${row.id}/settings`}
                className='link text-foreground'
            >
                {value}
            </Link>
        ),
    },
    {
        accessor: 'email',
        header: 'Email',
    },
    {
        accessor: 'rootAdmin',
        header: 'Administrator',
        align: 'center',
        cell: ({ value }) => (
            <div className='grid place-items-center'>
                {value ? (
                    <CheckIcon
                        title='hidden'
                        className='h-5 w-5 text-foreground'
                    />
                ) : null}
            </div>
        ),
    },
    {
        accessor: 'serversCount',
        header: 'Servers',
        align: 'center',
        cell: ({ value, row }) => (
            <Link
                to={`/admin/users/${row.id}/servers`}
                className='link text-foreground'
            >
                {value}
            </Link>
        ),
    },
]

const UsersContainer = () => {
    const [open, setOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [debouncedQuery] = useDebouncedValue(query, 200)
    const [page, setPage] = usePagination()
    const { data } = useUsersSWR({ page, query: debouncedQuery })
    const navigate = useNavigate()
    const notify = useNotify()

    const rowActions = ({ row: user }: RowActionsProps<User>) => (
        <Actions>
            <Menu.Item
                onClick={() => navigate(`/admin/users/${user.id}/settings`)}
            >
                Manage User
            </Menu.Item>
            <Menu.Item
                onClick={() => navigate(`/admin/users/${user.id}/servers`)}
            >
                View Servers
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item
                onClick={() =>
                    impersonateUser(user.id).catch(() =>
                        notify({
                            message: 'Failed to impersonate user.',
                            color: 'red',
                        })
                    )
                }
            >
                View as User (Impersonate)
            </Menu.Item>
        </Actions>
    )

    return (
        <div className='min-h-screen'>
            <CreateUserModal open={open} onClose={() => setOpen(false)} />
            <PageContentBlock title='Users' showFlashKey='admin:users'>
                <SearchBar
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    buttonText='New User'
                    onClick={() => setOpen(true)}
                />
                {!data ? (
                    <Spinner />
                ) : (
                    <Pagination data={data} onPageSelect={setPage}>
                        {({ items }) => (
                            <Table
                                columns={columns}
                                data={items}
                                rowActions={rowActions}
                            />
                        )}
                    </Pagination>
                )}
            </PageContentBlock>
        </div>
    )
}

export default UsersContainer
