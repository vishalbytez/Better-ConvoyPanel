import { getBranding } from '@/util/branding'
import { ComponentProps } from 'react'

const Logo = ({ className = 'w-6 h-6', ...props }: ComponentProps<'img'>) => {
    return (
        <img
            src={getBranding().logoUrl}
            alt={getBranding().name}
            className={`object-contain rounded ${className}`}
            {...props}
        />
    )
}

export default Logo
