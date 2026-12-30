import type { XrayGeofileDelivery } from '../../geofiles/xray-geofile-delivery';
import type { DNSConfig, RoutingConfig } from 'xray-typed';

import type { TRemnawaveInjector } from '@libs/contracts/models';

import { ResolvedProxyConfig } from '@modules/subscription-template/resolve-proxy/interfaces';

export interface StreamSettings {
    network: string;
    security?: string;
    wsSettings?: unknown;
    tcpSettings?: unknown;
    rawSettings?: unknown;
    xhttpSettings?: unknown;
    xeraHttpSettings?: unknown;
    tlsSettings?: unknown;
    httpupgradeSettings?: unknown;
    realitySettings?: unknown;
    grpcSettings?: unknown;
    sockopt?: unknown;
    kcpSettings?: unknown;
    finalmask?: unknown;
    masqueSettings?: unknown;
}

export interface OutboundSettings {
    domainStrategy?: string;
    vnext?: Array<{
        address: string;
        port: number;
        users: Array<{
            id: string;
            security?: string;
            encryption?: string;
            flow?: string;
            alterId?: number;
            email?: string;
        }>;
    }>;
    servers?: Array<{
        address: string;
        port: number;
        password?: string;
        email?: string;
        method?: string;
        uot?: boolean;
        ivCheck?: boolean;
    }>;
}

export interface Outbound {
    tag: string;
    protocol: string;
    targetStrategy?: string;
    settings: OutboundSettings;
    streamSettings?: StreamSettings;
    mux?: unknown;
}

export interface XrayJsonConfig {
    remarks: string;
    dns?: DNSConfig;
    inbounds?: Array<{
        protocol?: string;
        sniffing?: {
            enabled?: boolean;
            routeOnly?: boolean;
            metadataOnly?: boolean;
            destOverride?: string[];
            domainsExcluded?: string[];
            ipsExcluded?: string[];
        };
    }>;
    routing?: Omit<RoutingConfig, 'domainStrategy'> & {
        domainStrategy?: RoutingConfig['domainStrategy'] | 'IPIfNonMatch' | 'IPOnDemand';
    };
    outbounds: Outbound[];
    meta?: {
        serverDescription?: string;
        alwaysAvailable?: boolean;
        isRemark?: boolean;
    };
    remnawave?: TRemnawaveInjector;
}

export interface IGenerateConfigParams {
    onProfileIndex?: (uuid: string, index: number) => void;
    onProfileReport?: (report: {
        renderedHostUuids: string[];
        invalidHostUuids: string[];
        emptyInjectPools?: ReadonlyMap<string, number>;
    }) => void;
    hosts: ResolvedProxyConfig[];
    autoselectCandidates?: () => Promise<ResolvedProxyConfig[]>;
    autoselectSelections?: Map<string, ResolvedProxyConfig[]>;
    bindAutoselect?: (ownerUuid: string, sourceUuids: string[]) => Promise<ResolvedProxyConfig[]>;
    isExtendedClient: boolean;
    overrideTemplateName?: string;
    ignoreHostXrayJsonTemplate?: boolean;
    subscriptionInactive?: boolean;
    geofileDelivery?: XrayGeofileDelivery;
    geofilesEnabled?: boolean;
    geofilesInlineRuleLimit?: number;
}
