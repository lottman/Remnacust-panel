import { COUNTRY_FLAG_CODES } from './country-flag-codes'

const searchLanguages =
    'af agq ak am ar ars as asa ast az bas be bem bez bg bgc bho blo bm bn bo br brx bs ca ccp ce ceb cgg chr ckb cs csw cv cy da dav de dje doi dsb dua dyo dz ebu ee el en eo es et eu ewo fa ff fi fil fo fr fur fy ga gaa gd gl gsw gu guz gv ha haw he hi hr hsb hu hy ia id ie ig ii is it ja jgo jmc jv ka kab kam kde kea kgp khq ki kk kkj kl kln km kn ko kok ks ksb ksf ksh ku kw kxv ky lag lb lg lij lkt lmo ln lo lrc lt lu luo luy lv mai mas mer mfe mg mgh mgo mi mk ml mn mni mr ms mt mua my mzn naq nb nd nds ne nl nmg nn nnh no nqo nso nus nyn oc om or os pa pcm pl prg ps pt qu raj rm rn ro rof ru rw rwk sa sah saq sat sbp sc sd se seh ses sg shi si sk sl smn sn so sq sr st su sv sw syr szl ta te teo tg th ti tk tn to tok tr tt twq tzm ug uk ur uz vai vec vi vmw vun wae wo xh xnr xog yav yi yo yrl yue za zgh zh zu az-Cyrl bs-Cyrl ff-Adlm pa-Arab sr-Latn uz-Cyrl zh-Hant'.split(
        ' '
    )
const aliases: Record<string, string> = {
    US: 'USA США America United States of America',
    GB: 'UK GBR Britain Great Britain Англия Британия',
    RU: 'RUS РФ Российская Федерация Russian Federation',
    AE: 'UAE ОАЭ',
    DE: 'DEU ФРГ',
    KR: 'South Korea Южная Корея',
    CN: 'PRC КНР',
    NL: 'Holland Голландия'
}

export function normalizeCountrySearch(value: string): string {
    return value
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .replace(/[يى]/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/[\u200c-\u200f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim()
}

let index: Map<string, string> | undefined

export function countrySearchIndex(specialName: (language: string) => string): Map<string, string> {
    if (!index) {
        const locales = Intl.DisplayNames.supportedLocalesOf(searchLanguages)
        const names = locales.map((locale) => new Intl.DisplayNames(locale, { type: 'region' }))
        index = new Map(
            COUNTRY_FLAG_CODES.map((code) => {
                const flag = String.fromCodePoint(
                    ...[...code].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65)
                )
                const values = new Set([
                    code.toLowerCase(),
                    flag,
                    normalizeCountrySearch(aliases[code] ?? '')
                ])
                for (const language of names) {
                    const name = language.of(code)
                    if (name && name !== code) values.add(normalizeCountrySearch(name))
                }
                return [code, [...values].join('\n')]
            })
        )
    }
    const result = new Map(index)
    result.set(
        'CQ',
        [
            index.get('CQ'),
            ...['en', 'ru', 'fa', 'zh'].map(specialName).map(normalizeCountrySearch)
        ].join('\n')
    )
    return result
}
