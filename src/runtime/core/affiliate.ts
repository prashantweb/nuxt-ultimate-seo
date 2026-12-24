/** Hosts that affiliate networks use for tracked links. */
const HOSTS = ['amzn.to', 'awin1.com', 'shareasale.com', 'linksynergy.com', 'prf.hn', 'anrdoezrs.net', 'dpbolvw.net', 'jdoqocy.com', 'kqzyfj.com', 'tkqlhce.com', 'skimresources.com', 'redirectingat.com', 'shopstyle.it', 'rstyle.me', 'liketk.it', 'pntra.com', 'pntrs.com', 'pntrac.com', 'pxf.io', 'sjv.io', 'evyy.net', '7eer.net', 'avantlink.com', 'viglink.com', 'howl.me', 'shop-links.co', 'hop.clickbank.net', 'tradedoubler.com', 'webgains.com', 'partnerize.com', 'admitad.com', 'cuelinks.com', 'clnk.in', 'earnkaro.com', 'fkrt.it', 'fkrt.cc']

/**
 * True for links that pay a commission: a known network, a shop link with a
 * partner tag, or one of `own`, a host (`partner.example`) or path (`/go/`).
 */
export function isAffiliateLink(address: string, own: string[] = []): boolean {
  if (!URL.canParse(address))
    return own.some(o => o.startsWith('/') && address.startsWith(o.replace(/\*+$/, '')))
  const url = new URL(address)
  const host = url.hostname.replace(/^www\./, '')
  const matches = (name: string) => host === name || host.endsWith(`.${name}`)
  if (HOSTS.some(matches) || own.some(o => !o.startsWith('/') && matches(o.replace(/^www\./, ''))))
    return true
  if (/(?:^|\.)amazon\.(?:com|ca|com\.mx|com\.br|co\.uk|de|fr|it|es|nl|se|pl|com\.be|com\.tr|ae|sa|eg|in|co\.jp|sg|com\.au|ie|co\.za|cn)$/.test(host))
    return url.searchParams.has('tag')
  if (/(?:^|\.)ebay\.(?:com|co\.uk|de|fr|it|es|ca|com\.au|ie|nl|at|ch|pl|com\.be|com\.sg|com\.hk|com\.my|ph)$/.test(host))
    return url.searchParams.has('campid')
  return /(?:^|\.)flipkart\.com$/.test(host) && url.searchParams.has('affid')
}

/** Words that tell readers a link earns money. */
export const DISCLOSURE = /\baffiliate|\bcommission|\bsponsored\b|paid (?:partnership|promotion|link)|\bwe (?:may |might |can )?(?:earn|receive|get paid)|qualifying purchases|\badvertis/i
