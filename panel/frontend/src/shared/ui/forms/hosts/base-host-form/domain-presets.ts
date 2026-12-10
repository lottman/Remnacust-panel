import { translateUiText as uiText } from '@shared/i18n/interface-text'
import { normalizeDestinationRule } from '@shared/utils/destination-rule'

// Telegram's published DC networks: https://core.telegram.org/resources/cidr.txt
// ChatGPT: https://help.openai.com/en/articles/9247338
export const DOMAIN_PRESETS = [
    {
        id: 'telegram',
        label: 'Telegram',
        domains: [
            'telegram.org',
            't.me',
            'telegram.me',
            'telegra.ph',
            'telesco.pe',
            '91.108.56.0/22',
            '91.108.4.0/22',
            '91.108.8.0/22',
            '91.108.16.0/22',
            '91.108.12.0/22',
            '149.154.160.0/20',
            '91.105.192.0/23',
            '91.108.20.0/22',
            '185.76.151.0/24',
            '2001:b28:f23d::/48',
            '2001:b28:f23f::/48',
            '2001:67c:4e8::/48',
            '2001:b28:f23c::/48',
            '2a0a:f280::/32'
        ]
    },
    {
        id: 'chatgpt',
        label: 'ChatGPT / Codex',
        domains: [
            'chatgpt.com',
            'openai.com',
            'oaistatic.com',
            'oaiusercontent.com',
            'oaistatsig.com',
            'cdn.openaimerge.com',
            'ct.sendgrid.net',
            'intercom.io',
            'intercomcdn.com',
            'humb.apple.com',
            'register.appattest.apple.com',
            'js.stripe.com',
            'o207216.ingest.sentry.io',
            'o33249.ingest.sentry.io',
            'rum.browser-intake-datadoghq.com',
            'challenges.cloudflare.com',
            'cdn.workos.com',
            'forwarder.workos.com',
            'frontend-apps-multi-region.workos.com',
            'images.workoscdn.com',
            'setup.workos.com',
            'workos.imgix.net',
            'accounts.google.com',
            'accounts.gstatic.com',
            'www.gstatic.com',
            'appleid.apple.com',
            'appleid.cdn-apple.com',
            'login.microsoftonline.com',
            'login.live.com',
            'msauth.net',
            'msauthimages.net',
            'msftauth.net',
            'msftauthimages.net'
        ]
    },
    {
        id: 'youtube',
        label: 'YouTube',
        domains: [
            'youtube.com',
            'youtu.be',
            'ytimg.com',
            'googlevideo.com',
            'youtubei.googleapis.com',
            'youtube-nocookie.com',
            'ggpht.com'
        ]
    },
    {
        id: 'discord',
        label: 'Discord',
        domains: ['discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.media']
    },
    {
        id: 'whatsapp',
        label: 'WhatsApp',
        domains: ['whatsapp.com', 'whatsapp.net', 'wa.me']
    },
    {
        id: 'signal',
        label: 'Signal',
        domains: [
            'signal.org',
            'signal.art',
            'signal.group',
            'signal.link',
            'signal.me',
            'signal.tube'
        ]
    },
    {
        id: 'twitch',
        label: 'Twitch',
        domains: ['twitch.tv', 'twitchcdn.net', 'ttvnw.net', 'jtvnw.net']
    },
    {
        id: 'tiktok',
        label: 'TikTok',
        domains: ['tiktok.com', 'tiktokcdn.com', 'tiktokv.com']
    },
    {
        id: 'spotify',
        label: 'Spotify',
        domains: ['spotify.com', 'scdn.co', 'spotifycdn.com', 'spotifycdn.net']
    },
    {
        id: 'netflix',
        label: 'Netflix',
        domains: [
            'netflix.com',
            'netflix.net',
            'nflxvideo.net',
            'nflximg.net',
            'nflximg.com',
            'nflxext.com',
            'nflxso.net'
        ]
    },
    {
        id: 'gemini',
        label: 'Gemini',
        domains: [
            'gemini.google.com',
            'generativelanguage.googleapis.com',
            'accounts.google.com',
            'accounts.gstatic.com',
            'www.gstatic.com'
        ]
    },
    {
        id: 'claude',
        label: 'Claude',
        domains: ['claude.ai', 'claude.com', 'anthropic.com', 'claudeusercontent.com']
    },
    {
        id: 'google-workspace',
        label: 'Google Workspace',
        domains: [
            'gmail.com',
            'mail.google.com',
            'calendar.google.com',
            'docs.google.com',
            'drive.google.com',
            'sheets.google.com',
            'slides.google.com',
            'meet.google.com',
            'drive.googleapis.com',
            'meetings.googleapis.com',
            'accounts.google.com',
            'accounts.gstatic.com',
            'www.gstatic.com',
            'ssl.gstatic.com'
        ]
    },
    {
        id: 'icloud',
        label: 'iCloud',
        domains: [
            'icloud.com',
            'icloud-content.com',
            'apple-cloudkit.com',
            'appleid.apple.com',
            'account.apple.com'
        ]
    },
    {
        id: 'reddit',
        label: 'Reddit',
        domains: ['reddit.com', 'redd.it', 'redditmedia.com', 'redditstatic.com']
    }
] as const

export type PresetState = { manual: string[]; selected: string[] }
const key = (value: string) => {
    try {
        return normalizeDestinationRule(value)
    } catch {
        return value
    }
}
export function presetDomains(state: PresetState): string[] {
    return [
        ...new Set(
            [
                ...state.manual,
                ...DOMAIN_PRESETS.filter((p) => state.selected.includes(p.id)).flatMap((p) => [
                    ...p.domains
                ])
            ].map(key)
        )
    ]
}
export function inferPresetState(domains: string[]): PresetState {
    const entries = new Set(domains.map(key))
    const selected = DOMAIN_PRESETS.filter((p) => p.domains.every((d) => entries.has(d))).map(
        (p) => p.id
    )
    const owned = new Set(presetDomains({ manual: [], selected }))
    return { selected, manual: [...entries].filter((d) => !owned.has(d)) }
}
export function togglePreset(state: PresetState, id: string): PresetState {
    return {
        ...state,
        selected: state.selected.includes(id)
            ? state.selected.filter((item) => item !== id)
            : [...state.selected, id]
    }
}
export function editPresetDomains(state: PresetState, values: string[]): PresetState {
    const entries = new Set(values.map(key))
    const selected = state.selected.filter((id) =>
        DOMAIN_PRESETS.find((p) => p.id === id)!.domains.every((d) => entries.has(d))
    )
    const owned = new Set(presetDomains({ manual: [], selected }))
    const manual = new Set(state.manual.map(key))
    return {
        selected,
        manual: [...entries].filter((d) => manual.has(d) || !owned.has(d))
    }
}

export function validateHostDomainRules(values: {
    domainRules?: { domains?: string[]; mode?: string } | null
}) {
    if (values.domainRules?.mode === 'OFF') return {}
    try {
        values.domainRules?.domains?.forEach(normalizeDestinationRule)
        return {}
    } catch {
        return { domainRules: uiText('enter-valid-domain-ip-or-cidr-f42b6cd') }
    }
}
