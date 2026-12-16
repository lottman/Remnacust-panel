import type { ReactNode } from 'react'

import {
    GetNodeIntegrationsCommand,
    GetNodePluginsCommand,
    GetNodesCommand
} from '@remnawave/backend-contract'

export interface IProps {
    dependenciesError?: ReactNode
    isLoading: boolean
    onRefresh: () => Promise<void>
    nodes: GetNodesCommand.Response['response'] | undefined
    nodePlugins: GetNodePluginsCommand.Response['response'] | undefined
    nodeIntegrations: GetNodeIntegrationsCommand.Response['response'] | undefined
}
