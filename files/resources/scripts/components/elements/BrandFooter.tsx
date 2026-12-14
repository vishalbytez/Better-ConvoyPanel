import { getBranding } from '@/util/branding'

const BrandFooter = ({ className = '' }: { className?: string }) => {
    const brand = getBranding()

    return (
        <footer className={`w-full py-6 ${className}`}>
            <p className='text-xs text-accent-500 text-center'>
                &copy; 2020 - {new Date().getFullYear()}{' '}
                <a
                    className='hover:text-foreground'
                    href={brand.websiteUrl}
                    target='_blank'
                    rel='noreferrer'
                >
                    {brand.name}
                </a>
                <span className='mx-1.5'>·</span>
                Powered by{' '}
                <a
                    className='hover:text-foreground'
                    href='https://convoypanel.com'
                    target='_blank'
                    rel='noreferrer'
                >
                    Convoy
                </a>
            </p>
        </footer>
    )
}

export default BrandFooter
