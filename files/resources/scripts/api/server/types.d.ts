export type EloquentStatus =
    | 'installing'
    | 'deployment_pending'
    | 'install_failed'
    | 'suspended'
    | 'restoring_backup'
    | 'restoring_snapshot'
    | 'deleting'
    | 'deletion_failed'
    | null
