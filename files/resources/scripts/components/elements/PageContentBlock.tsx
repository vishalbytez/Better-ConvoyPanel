import BrandFooter from '@/components/elements/BrandFooter'
import { ReactNode, useEffect, useRef } from 'react'
import { CSSTransition } from 'react-transition-group'

import ContentContainer from '@/components/elements/ContentContainer'
import FlashMessageRender from '@/components/elements/FlashMessageRenderer'

export interface PageContentBlockProps {
    title?: string
    className?: string
    showFlashKey?: string
    children?: ReactNode
}

const PageContentBlock = ({
    title,
    showFlashKey,
    className,
    children,
}: PageContentBlockProps) => {
    const ref = useRef(null)

    useEffect(() => {
        if (title) {
            document.title = title
        }
    }, [title])

    return (
        <CSSTransition nodeRef={ref} timeout={150} classNames='fade' appear in>
            <div ref={ref} className='flex-1 flex flex-col w-full'>
                <ContentContainer
                    className={`${className ?? ''} w-full flex-1`}
                    padding
                >
                    {showFlashKey && (
                        <FlashMessageRender
                            byKey={showFlashKey}
                            className='mb-4'
                        />
                    )}
                    {children}
                </ContentContainer>
                <BrandFooter className='mt-auto' />
            </div>
        </CSSTransition>
    )
}

export default PageContentBlock
