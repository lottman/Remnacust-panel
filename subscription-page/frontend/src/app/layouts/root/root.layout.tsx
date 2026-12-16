import {
    APP_CONFIG_ROUTE_LEADING_PATH,
    SubscriptionPageRawConfigSchema
} from '@remnawave/subscription-page-types'
import { GetSubscriptionInfoByShortUuidCommand } from '@remnawave/backend-contract'
import { Outlet } from 'react-router'
import { useEffect, useState } from 'react'
import consola from 'consola/browser'
import { ofetch } from 'ofetch'

import {
    useSubscriptionInfoStoreActions,
    useSubscriptionInfoStoreInfo
} from '@entities/subscription-info-store'
import { useAppConfigStoreActions, useIsConfigLoaded } from '@entities/app-config-store'
import { LoadingScreen } from '@shared/ui'
import { decodePanelData } from '@shared/utils/decode-panel-data'
import { ErrorPageComponent } from '@pages/errors/5xx-error'

import classes from './root.module.css'

export function RootLayout() {
    const subscriptionActions = useSubscriptionInfoStoreActions()
    const configActions = useAppConfigStoreActions()

    const { subscription } = useSubscriptionInfoStoreInfo()
    const isConfigLoaded = useIsConfigLoaded()
    const [failed, setFailed] = useState(false)
    const [initialSubscription] = useState(() => {
        const payload = document.getElementById('sbpg')?.dataset.panel
        if (!payload) return null
        try {
            const data = decodePanelData(payload) as GetSubscriptionInfoByShortUuidCommand.Response
            const response = data?.response
            return response && typeof response === 'object' && !Array.isArray(response)
                ? response
                : null
        } catch {
            return null
        }
    })

    useEffect(() => {
        document.getElementById('sbpg')?.remove()
        if (!initialSubscription) return

        subscriptionActions.setSubscriptionInfo({ subscription: initialSubscription })
        const controller = new AbortController()

        const fetchConfig = async () => {
            try {
                const tempConfig = await ofetch<unknown>(
                    `${APP_CONFIG_ROUTE_LEADING_PATH}?v=${Date.now()}`,
                    {
                        signal: controller.signal,
                        timeout: 10000,
                        retry: 0,
                        parseResponse: (response) => JSON.parse(response)
                    }
                )

                if (controller.signal.aborted) return
                const parsedConfig =
                    await SubscriptionPageRawConfigSchema.safeParseAsync(tempConfig)

                if (controller.signal.aborted) return
                if (!parsedConfig.success) {
                    consola.error('Failed to parse app config')
                    setFailed(true)
                    return
                }

                configActions.setConfig(parsedConfig.data)
            } catch {
                if (controller.signal.aborted) return
                consola.error('Failed to fetch app config')
                setFailed(true)
            }
        }

        fetchConfig()
        return () => controller.abort()
    }, [configActions, initialSubscription, subscriptionActions])

    if (!initialSubscription || failed) return <ErrorPageComponent />
    if (!isConfigLoaded || !subscription) {
        return (
            <div className={classes.root}>
                <div className="animated-background"></div>
                <div className={classes.content}>
                    <main className={classes.main}>
                        <LoadingScreen height="100vh" />
                    </main>
                </div>
            </div>
        )
    }

    return (
        <div className={classes.root}>
            <div className="animated-background"></div>
            <div className={classes.content}>
                <main className={classes.main}>
                    <Outlet />
                </main>
            </div>
        </div>
    )
}
