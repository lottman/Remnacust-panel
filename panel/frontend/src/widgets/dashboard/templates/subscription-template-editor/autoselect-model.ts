import {
    injectedPrefixesCollide,
    injectedTagMatches,
    RemnawaveInjectorSchema,
    type TPoolAddressFamily
} from '@remnawave/backend-contract'
import { applyEdits, modify } from 'jsonc-parser'

// The editor preserves arbitrary legacy Xray fields; known containers are checked in parseTemplate.
// oxlint-disable-next-line typescript/no-explicit-any
export type JsonObject = Record<string, any>
export type Pool = JsonObject & {
    addressFamily?: TPoolAddressFamily
    selector: JsonObject
    mode?: 'all' | 'random' | 'group'
    tagPrefix?: string
}
export type Change = {
    path: string
    kind: 'added' | 'changed' | 'removed'
    before?: unknown
    after?: unknown
}

// Keep every eligible member in the delivered profile. The running client chooses
// a destination for each new connection; generating a subscription never samples it.
export function connectionPool(pool: Pool): Pool {
    const selector = { ...pool.selector }
    if (pool.mode === 'group') {
        if (['uuids', 'tags'].includes(selector.type)) {
            selector.values = [...new Set(Object.values(selector.groups ?? {}).flat() as string[])]
            delete selector.groups
        }
        // Regex/recipient selectors still intersect these UUIDs after filtering.
        // Dropping the groups would widen the pool to unrelated hosts.
    }
    delete selector.expected
    return { ...pool, mode: 'all', selector }
}

export function selectOnConnection(text: string, index: number): string {
    const config = parseTemplate(text)
    const pool = poolsOf(config)[index]
    if (!pool) throw new Error('pool-missing')
    return editTemplate(text, ['remnawave', 'injectHosts', index], connectionPool(pool))
}

export function parseTemplate(text: string): JsonObject {
    const config = JSON.parse(text)
    if (!config || typeof config !== 'object' || Array.isArray(config))
        throw new Error('root-object')
    if (
        config.remnawave !== undefined &&
        (!config.remnawave ||
            typeof config.remnawave !== 'object' ||
            Array.isArray(config.remnawave))
    )
        throw new Error('injector-object')
    if (config.outbounds !== undefined && !Array.isArray(config.outbounds))
        throw new Error('outbounds-array')
    if (
        config.routing !== undefined &&
        (!config.routing || typeof config.routing !== 'object' || Array.isArray(config.routing))
    )
        throw new Error('routing-object')
    for (const key of ['rules', 'balancers'])
        if (config.routing?.[key] !== undefined && !Array.isArray(config.routing[key]))
            throw new Error('routing-array')
    const assignments = config.remnawave?.assignments
    if (assignments !== undefined && (!Array.isArray(assignments) || assignments.length > 1000))
        throw new Error('assignment-object')
    for (const assignment of [
        ...(assignments ?? []),
        ...(config.remnawave?.assignTo !== undefined ? [config.remnawave.assignTo] : [])
    ]) {
        if (
            !assignment ||
            typeof assignment !== 'object' ||
            Array.isArray(assignment) ||
            (assignment.balancerTag !== undefined && typeof assignment.balancerTag !== 'string') ||
            ['hosts', 'tags'].some(
                (key) =>
                    assignment[key] !== undefined &&
                    (!Array.isArray(assignment[key]) ||
                        assignment[key].some((item: unknown) => typeof item !== 'string'))
            )
        )
            throw new Error('assignment-object')
    }
    for (const pool of config.remnawave?.injectHosts ?? []) {
        if (
            !pool ||
            typeof pool !== 'object' ||
            !pool.selector ||
            typeof pool.selector !== 'object'
        )
            throw new Error('pool-object')
        if (
            pool.selector.values !== undefined &&
            (!Array.isArray(pool.selector.values) ||
                pool.selector.values.some((value: unknown) => typeof value !== 'string'))
        )
            throw new Error('pool-values')
        if (
            pool.selector.groups !== undefined &&
            (!pool.selector.groups ||
                typeof pool.selector.groups !== 'object' ||
                Object.values(pool.selector.groups).some(
                    (value) =>
                        !Array.isArray(value) || value.some((member) => typeof member !== 'string')
                ))
        )
            throw new Error('pool-groups')
    }
    for (const balance of config.routing?.balancers ?? []) {
        if (
            !balance ||
            typeof balance !== 'object' ||
            (balance.selector !== undefined &&
                (!Array.isArray(balance.selector) ||
                    balance.selector.some((value: unknown) => typeof value !== 'string')))
        )
            throw new Error('balancer-object')
        const settings = balance.strategy?.settings
        if (balance.strategy?.type === 'leastLoad' && settings !== undefined) {
            if (!settings || typeof settings !== 'object' || Array.isArray(settings))
                throw new Error('balancer-settings-object')
            if (
                ['expected', 'tolerance'].some(
                    (key) => settings[key] !== undefined && typeof settings[key] !== 'number'
                ) ||
                (settings.maxRTT !== undefined && typeof settings.maxRTT !== 'string') ||
                (settings.baselines !== undefined &&
                    (!Array.isArray(settings.baselines) ||
                        settings.baselines.some((value: unknown) => typeof value !== 'string')))
            )
                throw new Error('balancer-settings-fields')
        }
    }
    return config
}

export function poolsOf(config: JsonObject): Pool[] {
    if (config.remnawave?.injectHosts === undefined) return []
    if (!Array.isArray(config.remnawave.injectHosts)) throw new Error('inject-array')
    return config.remnawave.injectHosts
}

export type AutoselectGroup = { pools: number[]; balancers: number[] }

export function autoselectGroups(config: JsonObject): AutoselectGroup[] {
    const pools = poolsOf(config)
    const balancers: JsonObject[] = config.routing?.balancers ?? []
    const remainingPools = new Set(pools.map((_, index) => index))
    const remainingBalancers = new Set(balancers.map((_, index) => index))
    const result: AutoselectGroup[] = []
    const linked = (poolIndex: number, balancerIndex: number) => {
        const prefix = pools[poolIndex].tagPrefix
        const balance = balancers[balancerIndex]
        const selectors: string[] = balance.selector ?? []
        return (
            !!prefix &&
            (selectors.some((selector) => prefix.startsWith(selector)) ||
                (!selectors.length && [prefix, `balance-${prefix}`].includes(balance.tag)))
        )
    }
    while (remainingPools.size || remainingBalancers.size) {
        const group: AutoselectGroup = { pools: [], balancers: [] }
        const first = remainingPools.values().next().value
        if (first !== undefined) {
            remainingPools.delete(first)
            group.pools.push(first)
        } else {
            const balance = remainingBalancers.values().next().value!
            remainingBalancers.delete(balance)
            group.balancers.push(balance)
        }
        let expanded = true
        while (expanded) {
            expanded = false
            for (const index of remainingBalancers)
                if (group.pools.some((pool) => linked(pool, index))) {
                    remainingBalancers.delete(index)
                    group.balancers.push(index)
                    expanded = true
                }
            for (const index of remainingPools)
                if (group.balancers.some((balance) => linked(index, balance))) {
                    remainingPools.delete(index)
                    group.pools.push(index)
                    expanded = true
                }
        }
        group.pools.sort((a, b) => a - b)
        group.balancers.sort((a, b) => a - b)
        result.push(group)
    }
    return result
}

export function removeAutoselectGroup(text: string, group: AutoselectGroup): string {
    let next = text
    for (const index of [...group.balancers].sort((a, b) => b - a))
        next = removeBalancer(next, index)
    for (const index of [...group.pools].sort((a, b) => b - a)) next = removePool(next, index)
    return next
}

export function editTemplate(text: string, path: (string | number)[], value: unknown): string {
    const config = parseTemplate(text)
    // jsonc-parser cannot delete a child of a missing container. Removing an
    // absent setting must preserve the original draft and its formatting.
    if (value === undefined) {
        let current: unknown = config
        for (const key of path) {
            if (!current || typeof current !== 'object' || !Object.hasOwn(current, key)) return text
            current = (current as JsonObject)[key]
        }
    }
    return applyEdits(
        text,
        modify(text, path, value, {
            formattingOptions: {
                insertSpaces: true,
                tabSize: 2,
                eol: text.includes('\r\n') ? '\r\n' : '\n'
            }
        })
    )
}

function append(text: string, path: string[], value: unknown): string {
    const root = parseTemplate(text)
    let current: unknown = root
    for (const key of path)
        current =
            current && typeof current === 'object'
                ? (current as Record<string, unknown>)[key]
                : undefined
    if (current !== undefined && !Array.isArray(current))
        throw new Error('array-required:' + path.join('.'))
    return editTemplate(text, current ? [...path, -1] : path, current ? value : [value])
}

export function newPrefix(config: JsonObject): string {
    const used = new Set([
        ...poolsOf(config).map((pool) => pool.tagPrefix),
        ...(config.routing?.balancers ?? []).flatMap((balance: JsonObject) =>
            (balance.selector ?? []).filter(Boolean)
        ),
        ...(Array.isArray(config.outbounds)
            ? config.outbounds.map((item: JsonObject) => item.tag)
            : [])
    ])
    const families = ['auto', 'select', 'choice', 'route', 'pool']
    for (let index = 0; index < 1000; index++) {
        const prefix = index === 0 ? 'auto' : `${families[index % families.length]}-${index}`
        if (
            ![...used].some(
                (value) =>
                    typeof value === 'string' &&
                    (value.startsWith(prefix) || prefix.startsWith(value))
            )
        )
            return prefix
    }
    throw new Error('prefix-collision')
}

export function observerFor(text: string, prefixes: string[], strategy: string): string {
    const config = parseTemplate(text)
    if (
        !needsProbes(strategy) &&
        !(config.routing?.balancers ?? []).some(
            (balance: JsonObject) =>
                balance.strategy?.type === strategy &&
                needsBalancerProbes(balance) &&
                (balance.selector ?? []).some((selector: string) =>
                    prefixes.some(
                        (prefix) => prefix.startsWith(selector) || selector.startsWith(prefix)
                    )
                )
        )
    )
        return text
    const key =
        config.observatory !== undefined
            ? 'observatory'
            : config.burstObservatory !== undefined
              ? 'burstObservatory'
              : strategy === 'leastLoad'
                ? 'burstObservatory'
                : 'observatory'
    const existing = config[key]
    if (
        existing !== undefined &&
        (!existing || typeof existing !== 'object' || Array.isArray(existing))
    )
        throw new Error('observer-object')
    if (!existing)
        return editTemplate(
            text,
            [key],
            key === 'observatory'
                ? {
                      subjectSelector: prefixes,
                      probeUrl: 'https://www.gstatic.com/generate_204',
                      probeInterval: '30s',
                      enableConcurrency: true
                  }
                : {
                      subjectSelector: prefixes,
                      pingConfig: {
                          destination: 'https://www.gstatic.com/generate_204',
                          interval: '30s',
                          timeout: '5s',
                          sampling: 2,
                          httpMethod: 'HEAD'
                      }
                  }
        )
    if (existing.subjectSelector !== undefined && !Array.isArray(existing.subjectSelector))
        throw new Error('observer-selector')
    if (
        key === 'burstObservatory' &&
        existing.pingConfig !== undefined &&
        (!existing.pingConfig ||
            typeof existing.pingConfig !== 'object' ||
            Array.isArray(existing.pingConfig))
    )
        throw new Error('observer-object')
    let next = text
    const defaults =
        key === 'observatory'
            ? {
                  ...(existing.probeURL === undefined
                      ? { probeUrl: 'https://www.gstatic.com/generate_204' }
                      : {}),
                  probeInterval: '30s',
                  enableConcurrency: true
              }
            : {
                  pingConfig: {
                      destination: 'https://www.gstatic.com/generate_204',
                      interval: '30s',
                      timeout: '5s',
                      sampling: 2,
                      httpMethod: 'HEAD',
                      ...existing.pingConfig
                  }
              }
    for (const [field, value] of Object.entries(defaults))
        if (existing[field] === undefined || field === 'pingConfig')
            next = editTemplate(next, [key, field], value)
    const selected: string[] = existing.subjectSelector ?? []
    for (const prefix of prefixes)
        if (!selected.some((value) => prefix.startsWith(value)))
            next = append(next, [key, 'subjectSelector'], prefix)
    return next
}

export const needsProbes = (strategy: string) =>
    ['leastPing', 'leastLoad', 'priority', 'loadBalance'].includes(strategy)

export const needsBalancerProbes = (balance: JsonObject) =>
    balance.strategy?.settings?.remnacustLoadBalance === true ||
    needsProbes(balance.strategy?.type) ||
    (['random', 'roundRobin'].includes(balance.strategy?.type) &&
        typeof balance.fallbackTag === 'string' &&
        balance.fallbackTag.length > 0)

export function setBalancerStrategy(text: string, index: number, strategy: string): string {
    const before = parseTemplate(text)
    const oldSelectors: string[] = before.routing.balancers[index].selector ?? []
    const distribute = strategy === 'loadBalance'
    if (distribute) strategy = 'roundRobin'
    let next = editTemplate(text, ['routing', 'balancers', index, 'strategy', 'type'], strategy)
    const previous = before.routing.balancers[index].strategy
    if (
        previous?.settings !== undefined &&
        (strategy !== 'leastLoad' || previous.type !== strategy)
    )
        next = editTemplate(
            next,
            ['routing', 'balancers', index, 'strategy', 'settings'],
            strategy === 'roundRobin' && previous.settings?.remnacustOrder !== undefined
                ? { remnacustOrder: previous.settings.remnacustOrder }
                : undefined
        )
    if (
        (strategy === 'priority' || distribute) &&
        oldSelectors.includes(before.routing.balancers[index].fallbackTag)
    )
        next = editTemplate(next, ['routing', 'balancers', index, 'fallbackTag'], undefined)
    if (distribute) {
        next = editTemplate(
            next,
            ['routing', 'balancers', index, 'strategy', 'settings', 'remnacustLoadBalance'],
            true
        )
    }
    if (distribute || strategy === 'priority') {
        for (const [poolIndex, pool] of poolsOf(before).entries())
            if (
                !pool.useHostRemarkAsTag &&
                !pool.useHostTagAsTag &&
                oldSelectors.some((prefix) => (pool.tagPrefix ?? 'proxy').startsWith(prefix))
            )
                next = editTemplate(
                    next,
                    ['remnawave', 'injectHosts', poolIndex],
                    connectionPool(pool)
                )
    }
    const after = parseTemplate(next)
    if (needsBalancerProbes(after.routing.balancers[index]))
        return observerFor(next, oldSelectors, strategy)
    const required: string[] = (after.routing.balancers ?? [])
        .filter(needsBalancerProbes)
        .flatMap((balance: JsonObject) => balance.selector ?? [])
    for (const key of ['observatory', 'burstObservatory']) {
        const selected = after[key]?.subjectSelector
        if (!Array.isArray(selected)) continue
        // Remove only selectors belonging to this balancer, preserving other probes and settings.
        const retained = selected.filter(
            (prefix: string) =>
                !oldSelectors.includes(prefix) || required.some((value) => value.startsWith(prefix))
        )
        if (retained.length !== selected.length)
            next = editTemplate(
                next,
                retained.length ? [key, 'subjectSelector'] : [key],
                retained.length ? retained : undefined
            )
    }
    return next
}

export function removeUnusedProbes(text: string): string {
    const config = parseTemplate(text)
    if ((config.routing?.balancers ?? []).some(needsBalancerProbes)) return text
    return editTemplate(
        editTemplate(text, ['observatory'], undefined),
        ['burstObservatory'],
        undefined
    )
}

export function addBalancer(text: string, prefix: string, strategy = 'leastPing'): string {
    const config = parseTemplate(text)
    if (
        config.routing !== undefined &&
        (!config.routing || typeof config.routing !== 'object' || Array.isArray(config.routing))
    )
        throw new Error('routing-object')
    const existing = config.routing?.balancers ?? []
    if (!Array.isArray(existing)) throw new Error('balancers-array')
    if (
        existing.some((balance: JsonObject) =>
            (balance.selector ?? []).some((selector: string) => prefix.startsWith(selector))
        )
    )
        return text
    const incomplete = existing.findIndex(
        (balance: JsonObject) =>
            !balance.selector?.length && [prefix, `balance-${prefix}`].includes(balance.tag)
    )
    if (incomplete >= 0)
        return observerFor(
            editTemplate(text, ['routing', 'balancers', incomplete, 'selector'], [prefix]),
            [prefix],
            existing[incomplete].strategy?.type ?? 'random'
        )
    let tag = 'balance-' + prefix
    for (let index = 2; existing.some((item: JsonObject) => item.tag === tag); index++)
        tag = `balance-${prefix}-${index}`
    let next = append(text, ['routing', 'balancers'], {
        tag,
        selector: [prefix],
        ...(strategy === 'priority' ? {} : { fallbackTag: prefix }),
        strategy: { type: strategy }
    })
    const rules = config.routing?.rules ?? []
    if (!Array.isArray(rules)) throw new Error('rules-array')
    // Preserve explicit routing restrictions. Insert before a broad existing catch-all,
    // leaving that rule as a fallback rather than deleting or replacing it.
    const matchKeys = [
        'domain',
        'ip',
        'port',
        'sourcePort',
        'source',
        'user',
        'inboundTag',
        'protocol',
        'attrs'
    ]
    const catchAll = rules.findIndex(
        (rule: JsonObject) =>
            !matchKeys.some((key) => rule[key] !== undefined) &&
            (!rule.network || ['tcp,udp', 'udp,tcp'].includes(rule.network))
    )
    const rule = { type: 'field', network: 'tcp,udp', balancerTag: tag }
    next =
        rules.length === 0
            ? append(next, ['routing', 'rules'], rule)
            : applyEdits(
                  next,
                  modify(next, ['routing', 'rules', catchAll < 0 ? rules.length : catchAll], rule, {
                      isArrayInsertion: true,
                      formattingOptions: { insertSpaces: true, tabSize: 2 }
                  })
              )
    return observerFor(next, [prefix], strategy)
}

export function addPool(text: string, hostUuids: readonly string[] = []): string {
    const prefix = newPrefix(parseTemplate(text))
    return addBalancer(
        append(text, ['remnawave', 'injectHosts'], {
            selector: { type: 'uuids', values: [...hostUuids] },
            mode: 'all',
            selectFrom: 'ALL',
            tagPrefix: prefix
        }),
        prefix
    )
}

export function updatePool(
    text: string,
    index: number,
    path: (string | number)[],
    value: unknown
): string {
    return editTemplate(text, ['remnawave', 'injectHosts', index, ...path], value)
}

function outboundReferences(config: JsonObject, excludedPool?: number) {
    const pools = poolsOf(config).filter((_, index) => index !== excludedPool)
    const prefixes = new Set<string>(
        pools
            .filter((pool) => !pool.useHostRemarkAsTag && !pool.useHostTagAsTag)
            .map((pool) => pool.tagPrefix)
            .filter((tag): tag is string => typeof tag === 'string')
    )
    const tags = new Set(
        (config.outbounds ?? [])
            .map((outbound: JsonObject | null) => outbound?.tag)
            .filter((tag: unknown): tag is string => typeof tag === 'string')
    )
    const injector = config.remnawave
    if (
        !injector ||
        (!injector.injectHosts && !injector.addVirtualHostAsOutbound) ||
        injector.addVirtualHostAsOutbound
    )
        tags.add('proxy')
    return {
        dynamic: pools.some((pool) => pool.useHostRemarkAsTag || pool.useHostTagAsTag),
        has: (tag: string) => {
            const split = tag.lastIndexOf('-')
            return (
                tags.has(tag) ||
                prefixes.has(tag) ||
                (split > 0 &&
                    prefixes.has(tag.slice(0, split)) &&
                    injectedTagMatches(tag.slice(0, split), tag))
            )
        }
    }
}

export function renamePoolPrefix(text: string, index: number, prefix: string): string {
    const config = parseTemplate(text)
    const pool = poolsOf(config)[index]
    const previous = pool.tagPrefix
    let next = updatePool(text, index, ['tagPrefix'], prefix)
    if (!previous || previous === prefix || pool.useHostRemarkAsTag || pool.useHostTagAsTag)
        return next
    const other = outboundReferences(config, index)
    const renameReference = (tag: unknown, path: string) => {
        if (typeof tag !== 'string' || !injectedTagMatches(previous, tag) || other.has(tag))
            return tag
        const renamed = prefix + tag.slice(previous.length)
        if (!prefix || other.dynamic || other.has(renamed)) throw new Error(path)
        return renamed
    }
    let changed = false
    const rules = (config.routing?.rules ?? []).map((rule: JsonObject, ruleIndex: number) => {
        const renamed = renameReference(rule?.outboundTag, `routing.rules.${ruleIndex}.outboundTag`)
        if (renamed === rule?.outboundTag) return rule
        changed = true
        return { ...rule, outboundTag: renamed }
    })
    if (changed) next = editTemplate(next, ['routing', 'rules'], rules)
    for (const [balanceIndex, balance] of (config.routing?.balancers ?? []).entries()) {
        for (const [selectorIndex, selector] of (balance.selector ?? []).entries())
            if (selector === previous)
                next = editTemplate(
                    next,
                    ['routing', 'balancers', balanceIndex, 'selector', selectorIndex],
                    prefix
                )
        const fallback = renameReference(
            balance.fallbackTag,
            `routing.balancers.${balanceIndex}.fallbackTag`
        )
        if (fallback !== balance.fallbackTag)
            next = editTemplate(
                next,
                ['routing', 'balancers', balanceIndex, 'fallbackTag'],
                fallback
            )
    }
    for (const observer of ['observatory', 'burstObservatory'])
        for (const [selectorIndex, selector] of (config[observer]?.subjectSelector ?? []).entries())
            if (selector === previous)
                next = editTemplate(next, [observer, 'subjectSelector', selectorIndex], prefix)
    return remapGeofileTargets(next, previous, prefix)
}

function remapGeofileTargets(text: string, old: string, name: string): string {
    let next = text
    for (const [i, ref] of (parseTemplate(text).remnacust?.geofiles ?? []).entries())
        if (ref?.target === old)
            next = editTemplate(next, ['remnacust', 'geofiles', i, 'target'], name)
    return next
}

export function renameBalancer(text: string, index: number, name: string): string {
    const config = parseTemplate(text)
    const old = config.routing.balancers[index].tag
    let next = editTemplate(text, ['routing', 'balancers', index, 'tag'], name)
    for (const [ruleIndex, rule] of (config.routing.rules ?? []).entries())
        if (rule.balancerTag === old)
            next = editTemplate(next, ['routing', 'rules', ruleIndex, 'balancerTag'], name)
    for (const [assignmentIndex, assignment] of (config.remnawave?.assignments ?? []).entries())
        if (assignment.balancerTag === old)
            next = editTemplate(
                next,
                ['remnawave', 'assignments', assignmentIndex, 'balancerTag'],
                name
            )
    if (config.remnawave?.assignTo?.balancerTag === old)
        next = editTemplate(next, ['remnawave', 'assignTo', 'balancerTag'], name)
    return remapGeofileTargets(next, old, name)
}

export function removeBalancer(text: string, index: number): string {
    const config = parseTemplate(text)
    const tag = config.routing.balancers[index].tag
    let next = editTemplate(text, ['routing', 'balancers', index], undefined)
    for (let rule = (config.routing?.rules?.length ?? 0) - 1; rule >= 0; rule--)
        if (config.routing.rules[rule].balancerTag === tag)
            next = editTemplate(next, ['routing', 'rules', rule], undefined)
    if (config.remnawave?.assignments)
        next = editTemplate(
            next,
            ['remnawave', 'assignments'],
            config.remnawave.assignments.filter(
                (assignment: JsonObject) => assignment.balancerTag !== tag
            )
        )
    if (config.remnawave?.assignTo?.balancerTag === tag)
        next = editTemplate(next, ['remnawave', 'assignTo'], undefined)
    return remapGeofileTargets(next, tag, '')
}

export function removePool(text: string, index: number): string {
    const config = parseTemplate(text)
    const prefix = poolsOf(config)[index].tagPrefix
    let next = editTemplate(text, ['remnawave', 'injectHosts', index], undefined)
    if (!prefix) return next
    const remaining = parseTemplate(next)
    const pool = poolsOf(config)[index]
    const fixedNames = !pool.useHostRemarkAsTag && !pool.useHostTagAsTag
    const targets = outboundReferences(remaining)
    if (fixedNames) {
        for (const [ruleIndex, rule] of (config.routing?.rules ?? []).entries()) {
            const tag = rule?.outboundTag
            if (typeof tag === 'string' && injectedTagMatches(prefix, tag) && !targets.has(tag))
                throw new Error(`routing.rules.${ruleIndex}.outboundTag`)
        }
    }
    const available: string[] = [
        ...poolsOf(remaining)
            .map((pool) => pool.tagPrefix)
            .filter(Boolean),
        ...(remaining.outbounds ?? []).map((outbound: JsonObject) => outbound.tag).filter(Boolean)
    ]
    // A pool and its generated balancer are one reversible draft operation.
    // Shared selectors retain their other pools and manually authored outbounds.
    for (let i = (config.routing?.balancers?.length ?? 0) - 1; i >= 0; i--) {
        const balance = config.routing.balancers[i]
        const selected: string[] = balance.selector ?? []
        const retained = selected.filter(
            (selector) =>
                !prefix.startsWith(selector) || available.some((tag) => tag.startsWith(selector))
        )
        if (retained.length !== selected.length && !retained.length) {
            next = removeBalancer(next, i)
            continue
        }
        const fallback = balance.fallbackTag
        if (
            fixedNames &&
            typeof fallback === 'string' &&
            injectedTagMatches(prefix, fallback) &&
            !targets.has(fallback)
        ) {
            const replacement =
                fallback === prefix &&
                available.find(
                    (tag) =>
                        targets.has(tag) && retained.some((selector) => tag.startsWith(selector))
                )
            if (!replacement) throw new Error(`routing.balancers.${i}.fallbackTag`)
            next = editTemplate(next, ['routing', 'balancers', i, 'fallbackTag'], replacement)
        }
        if (retained.length !== selected.length)
            next = editTemplate(next, ['routing', 'balancers', i, 'selector'], retained)
    }
    for (const observer of ['observatory', 'burstObservatory']) {
        const selected = parseTemplate(next)[observer]?.subjectSelector
        if (!Array.isArray(selected)) continue
        const retained = selected.filter(
            (selector: string) =>
                !prefix.startsWith(selector) || available.some((tag) => tag.startsWith(selector))
        )
        if (retained.length !== selected.length)
            next = editTemplate(
                next,
                retained.length ? [observer, 'subjectSelector'] : [observer],
                retained.length ? retained : undefined
            )
    }
    if (!poolsOf(parseTemplate(next)).length)
        next = editTemplate(next, ['remnawave', 'injectHosts'], undefined)
    const after = parseTemplate(next)
    if (after.remnawave && Object.keys(after.remnawave).length === 0)
        next = editTemplate(next, ['remnawave'], undefined)
    for (const key of ['balancers', 'rules'])
        if (parseTemplate(next).routing?.[key]?.length === 0)
            next = editTemplate(next, ['routing', key], undefined)
    const routing = parseTemplate(next).routing
    if (routing && Object.keys(routing).length === 0)
        next = editTemplate(next, ['routing'], undefined)
    return next
}

export function validationPath(config: JsonObject): string | null {
    if (config.remnawave !== undefined) {
        const result = RemnawaveInjectorSchema.safeParse(config.remnawave)
        if (!result.success) return ['remnawave', ...result.error.issues[0].path].join('.')
    }
    for (const [index, pool] of poolsOf(config).entries()) {
        if (!pool.tagPrefix && !pool.useHostRemarkAsTag && !pool.useHostTagAsTag)
            return `remnawave.injectHosts.${index}.tagPrefix`
    }
    const staticTags = (config.outbounds ?? [])
        .map((outbound: JsonObject) => outbound.tag)
        .filter(Boolean)
    for (const [index, pool] of poolsOf(config).entries()) {
        const prefix = pool.useHostRemarkAsTag || pool.useHostTagAsTag ? undefined : pool.tagPrefix
        if (
            prefix &&
            (staticTags.some(
                (tag: unknown) => typeof tag === 'string' && injectedTagMatches(prefix, tag)
            ) ||
                poolsOf(config).some(
                    (other, otherIndex) =>
                        index !== otherIndex &&
                        !other.useHostRemarkAsTag &&
                        !other.useHostTagAsTag &&
                        other.tagPrefix &&
                        injectedPrefixesCollide(prefix, other.tagPrefix)
                ))
        )
            return `remnawave.injectHosts.${index}.tagPrefix`
    }
    const assignedBalancers = new Set<string>()
    for (const [index, assignment] of (config.remnawave?.assignments ?? []).entries()) {
        if (
            assignedBalancers.has(assignment.balancerTag) ||
            !config.routing?.balancers?.some(
                (item: JsonObject) => item.tag === assignment.balancerTag
            )
        )
            return `remnawave.assignments.${index}.balancerTag`
        assignedBalancers.add(assignment.balancerTag)
    }
    for (const [index, pool] of poolsOf(config).entries()) {
        if (['tagRegex', 'remarkRegex'].includes(pool.selector.type)) {
            try {
                new RegExp(pool.selector.pattern)
            } catch {
                return `remnawave.injectHosts.${index}.selector.pattern`
            }
        }
    }
    const outbounds = outboundReferences(config)
    const balanceTags = new Set<string>()
    for (const [index, balancer] of (config.routing?.balancers ?? []).entries()) {
        if (balanceTags.has(balancer.tag)) return `routing.balancers.${index}.tag`
        balanceTags.add(balancer.tag)
        if (!balancer.tag || !Array.isArray(balancer.selector) || !balancer.selector.length)
            return `routing.balancers.${index}`
        const distribute = balancer.strategy?.settings?.remnacustLoadBalance
        if (
            distribute !== undefined &&
            (typeof distribute !== 'boolean' ||
                (distribute && balancer.strategy.type !== 'roundRobin'))
        )
            return `routing.balancers.${index}.strategy.settings.remnacustLoadBalance`
        if (distribute && config.routing.script) return 'routing.script'
        if (balancer.strategy?.type === 'priority') {
            if (config.routing.script) return 'routing.script'
            if (balancer.selector.some((value: unknown) => typeof value !== 'string' || !value))
                return `routing.balancers.${index}.selector`
        }
        if (balancer.strategy?.type === 'leastLoad' && balancer.strategy.settings !== undefined) {
            const settings = balancer.strategy.settings
            const path = `routing.balancers.${index}.strategy.settings`
            if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return path
            if (
                settings.expected !== undefined &&
                (!Number.isInteger(settings.expected) ||
                    settings.expected < 0 ||
                    settings.expected > 2147483647)
            )
                return `${path}.expected`
            if (
                settings.tolerance !== undefined &&
                (typeof settings.tolerance !== 'number' || !Number.isFinite(settings.tolerance))
            )
                return `${path}.tolerance`
            const duration = (value: unknown) =>
                typeof value === 'string' &&
                /^(?:0|(?:(?:\d+(?:\.\d*)?|\.\d+)(?:ns|us|µs|μs|ms|s|m|h))+)$/.test(value)
            if (settings.maxRTT !== undefined && !duration(settings.maxRTT)) return `${path}.maxRTT`
            if (
                settings.baselines !== undefined &&
                (!Array.isArray(settings.baselines) || !settings.baselines.every(duration))
            )
                return `${path}.baselines`
        }
    }
    for (const [index, balancer] of (config.routing?.balancers ?? []).entries()) {
        if (balancer.fallbackTag === undefined) continue
        const tag = balancer.fallbackTag
        const optionalEmpty = tag === '' && balancer.strategy?.type !== 'priority'
        if (
            typeof tag !== 'string' ||
            (!optionalEmpty && (!tag || (!outbounds.dynamic && !outbounds.has(tag))))
        )
            return `routing.balancers.${index}.fallbackTag`
    }
    for (const [index, rule] of (config.routing?.rules ?? []).entries()) {
        if (!rule || typeof rule !== 'object' || Array.isArray(rule)) continue
        if (rule.outboundTag !== undefined) {
            const tag = rule.outboundTag
            if (
                typeof tag !== 'string' ||
                !tag ||
                (!outbounds.dynamic &&
                    !outbounds.has(tag) &&
                    !/^host:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(
                        tag
                    ))
            )
                return `routing.rules.${index}.outboundTag`
        }
        if (rule.balancerTag !== undefined && !balanceTags.has(rule.balancerTag))
            return `routing.rules.${index}.balancerTag`
    }
    return null
}

export function templateChanges(before: JsonObject, after: JsonObject): Change[] {
    const result: Change[] = []
    const walk = (left: unknown, right: unknown, path: string) => {
        if (JSON.stringify(left) === JSON.stringify(right)) return
        if (left === undefined || right === undefined) {
            result.push({
                path,
                kind: left === undefined ? 'added' : 'removed',
                before: left,
                after: right
            })
            return
        }
        if (Array.isArray(left) && Array.isArray(right) && left.length !== right.length) {
            // Recognize pure insertion/deletion before comparing indices: a moved
            // catch-all rule must not be reported as deleted when it is preserved.
            const shorter = left.length < right.length ? left : right
            const longer = left.length < right.length ? right : left
            const serialized = shorter.map((item) => JSON.stringify(item))
            const unmatched: number[] = []
            let cursor = 0
            longer.forEach((item, index) => {
                if (cursor < serialized.length && JSON.stringify(item) === serialized[cursor])
                    cursor++
                else unmatched.push(index)
            })
            if (cursor === shorter.length) {
                for (const index of unmatched)
                    result.push({
                        path: `${path}.${index}`,
                        kind: left.length < right.length ? 'added' : 'removed',
                        ...(left.length < right.length
                            ? { after: longer[index] }
                            : { before: longer[index] })
                    })
                return
            }
        }
        if (
            left &&
            right &&
            typeof left === 'object' &&
            typeof right === 'object' &&
            Array.isArray(left) === Array.isArray(right)
        ) {
            const keys = new Set([...Object.keys(left), ...Object.keys(right)])
            for (const key of keys)
                walk(
                    (left as Record<string, unknown>)[key],
                    (right as Record<string, unknown>)[key],
                    path ? `${path}.${key}` : key
                )
        } else result.push({ path, kind: 'changed', before: left, after: right })
    }
    walk(before, after, '')
    return result
}
