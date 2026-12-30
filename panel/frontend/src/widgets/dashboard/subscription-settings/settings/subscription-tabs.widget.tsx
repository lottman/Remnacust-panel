import { px, Tabs } from '@mantine/core'
import { UpdateSubscriptionSettingsCommand } from '@remnawave/backend-contract'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PiInfo } from 'react-icons/pi'
import { TbListLetters, TbPrescription, TbWorld } from 'react-icons/tb'
import Masonry from 'react-layout-masonry'

import { useRemarksLeaveGuard } from '@shared/ui/forms/custom-remarks/remarks-leave-guard'

import { SubscriptionAdditionalOptionsWidget } from './cards/subscription-additional-options.widget'
import { SubscriptionHwidSettingsWidget } from './cards/subscription-hwid-settings.widget'
import { SubscriptionResponseHeadersCardWidget } from './cards/subscription-response-headers-card.widget'
import { SubscriptionUserRemarksCardWidget } from './cards/subscription-user-remarks-card.widget'
import { SubscriptionPagesWidget } from './subscription-pages.widget'

interface SubscriptionTabsProps {
    subscriptionSettings: UpdateSubscriptionSettingsCommand.Response['response']
}

const TABS = {
    general: 'general',
    pages: 'pages',
    remarks: 'remarks',
    additionalResponseHeaders: 'additionalResponseHeaders'
} as const

type TabKey = keyof typeof TABS

export const SubscriptionSettingsTabsWidget = ({ subscriptionSettings }: SubscriptionTabsProps) => {
    const { t } = useTranslation()
    const { guard, requestLeave } = useRemarksLeaveGuard()

    const [activeTab, setActiveTab] = useState<TabKey>(TABS.general)

    return (
        <Tabs
            defaultValue={TABS.general}
            keepMountedMode="display-none"
            onChange={(value) => {
                if (value) {
                    if (activeTab === TABS.remarks && value !== activeTab)
                        requestLeave(() => setActiveTab(value as TabKey))
                    else setActiveTab(value as TabKey)
                }
            }}
            value={activeTab}
        >
            <Tabs.List
                onFocus={(event) => {
                    const tab = event.target
                    const list = event.currentTarget
                    if (
                        tab.getAttribute('role') !== 'tab' ||
                        tab.closest('[role="tablist"]') !== list
                    )
                        return

                    const tabBounds = tab.getBoundingClientRect()
                    const left = list.getBoundingClientRect().left + list.clientLeft
                    const right = left + list.clientWidth
                    const delta =
                        tabBounds.left < left
                            ? tabBounds.left - left
                            : Math.max(0, tabBounds.right - right)

                    if (delta) list.scrollBy({ left: delta, behavior: 'instant' })
                }}
            >
                <Tabs.Tab leftSection={<PiInfo size={px('1.2rem')} />} value={TABS.general}>
                    {t('subscription-settings.widget.main-settings')}
                </Tabs.Tab>
                <Tabs.Tab leftSection={<TbWorld size={px('1.2rem')} />} value={TABS.pages}>
                    {t('subscription-pages.title')}
                </Tabs.Tab>
                <Tabs.Tab leftSection={<TbListLetters size={px('1.2rem')} />} value={TABS.remarks}>
                    {t('subscription-settings.widget.custom-remarks')}
                </Tabs.Tab>
                <Tabs.Tab
                    leftSection={<TbPrescription size={px('1.2rem')} />}
                    value={TABS.additionalResponseHeaders}
                >
                    {t('subscription-tabs.widget.additional-response-headers')}
                </Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel pt="xl" value={TABS.pages}>
                {activeTab === TABS.pages && <SubscriptionPagesWidget />}
            </Tabs.Panel>

            <Tabs.Panel pt="xl" value={TABS.general}>
                <Masonry columns={{ 300: 1, 1400: 2, 2000: 3, 3000: 4 }} gap={16}>
                    <SubscriptionAdditionalOptionsWidget
                        subscriptionSettings={subscriptionSettings}
                    />
                    <SubscriptionHwidSettingsWidget subscriptionSettings={subscriptionSettings} />
                </Masonry>
            </Tabs.Panel>

            <Tabs.Panel pt="xl" value={TABS.remarks}>
                <SubscriptionUserRemarksCardWidget
                    guard={guard}
                    subscriptionSettings={subscriptionSettings}
                />
            </Tabs.Panel>

            <Tabs.Panel pt="xl" value={TABS.additionalResponseHeaders}>
                <SubscriptionResponseHeadersCardWidget
                    subscriptionSettings={subscriptionSettings}
                />
            </Tabs.Panel>
        </Tabs>
    )
}
