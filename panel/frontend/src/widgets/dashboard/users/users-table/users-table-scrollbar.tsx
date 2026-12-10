import { RefObject, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import classes from './users-table-scrollbar.module.css'

export function UsersTableScrollbar({
    viewportRef
}: {
    viewportRef: RefObject<HTMLDivElement | null>
}) {
    const { t } = useTranslation()
    const trackRef = useRef<HTMLDivElement>(null)
    const spacerRef = useRef<HTMLDivElement>(null)
    const [hasOverflow, setHasOverflow] = useState(false)

    useEffect(() => {
        const viewport = viewportRef.current
        const track = trackRef.current
        const spacer = spacerRef.current
        if (!viewport || !track || !spacer) return

        const syncTrack = () => {
            if (track.clientWidth && track.scrollLeft !== viewport.scrollLeft) {
                track.scrollLeft = viewport.scrollLeft
            }
        }
        const syncTable = () => {
            if (track.clientWidth && viewport.scrollLeft !== track.scrollLeft) {
                viewport.scrollLeft = track.scrollLeft
            }
        }
        const measure = () => {
            const overflow = Math.max(0, viewport.scrollWidth - viewport.clientWidth)
            setHasOverflow(overflow > 0)
            spacer.style.width = `calc(100% + ${overflow}px)`
            syncTrack()
        }
        const observer = new ResizeObserver(measure)
        observer.observe(viewport)
        const table = viewport.querySelector('table')
        if (table) observer.observe(table)
        observer.observe(track)
        viewport.addEventListener('scroll', syncTrack, { passive: true })
        track.addEventListener('scroll', syncTable, { passive: true })
        measure()

        return () => {
            observer.disconnect()
            viewport.removeEventListener('scroll', syncTrack)
            track.removeEventListener('scroll', syncTable)
        }
    }, [viewportRef])

    return (
        <div
            aria-label={t('user-search.horizontal-scroll')}
            className={classes.track}
            hidden={!hasOverflow}
            ref={trackRef}
            role="region"
            tabIndex={0}
        >
            <div ref={spacerRef} />
        </div>
    )
}
