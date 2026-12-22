import { BlockList, isIP } from 'node:net'

/**
 * Which addresses are on the public internet. For requests to a place that a
 * stranger named: everything else could be this machine, its network, or the
 * metadata service of a cloud that hands out passwords.
 */

/** https://www.iana.org/assignments/iana-ipv4-special-registry */
const SPECIAL_V4: Array<[address: string, prefix: number]> = [
  ['0.0.0.0', 8], // this host
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier networks; metadata at Alibaba
  ['127.0.0.0', 8], // loopback
  ['168.63.129.16', 32], // looks public, is the host agent at Azure
  ['169.254.0.0', 16], // link-local; metadata at most clouds
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // protocol assignments; metadata at Oracle
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relays
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarks
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, broadcast
]

/**
 * https://www.iana.org/assignments/iana-ipv6-special-registry, only the part
 * inside 2000::/3, because nothing outside of that is let through.
 */
const SPECIAL_V6: Array<[address: string, prefix: number]> = [
  ['2001::', 23], // protocol assignments; Teredo carries an IPv4 address
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4 carries an IPv4 address
  ['3fff::', 20], // documentation
]

const special = new BlockList()
for (const [address, prefix] of SPECIAL_V4) special.addSubnet(address, prefix, 'ipv4')
for (const [address, prefix] of SPECIAL_V6) special.addSubnet(address, prefix, 'ipv6')

const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')

/**
 * False for anything that is not plainly a public address. For IPv6 that
 * leaves only global unicast. So `::1`, `fc00::/7`, `fe80::/10` and every form
 * that wraps an IPv4 address (`::ffff:10.0.0.1`, `64:ff9b::a00:1`) are out,
 * the harmless ones among them too.
 */
export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !special.check(address, 'ipv4')
    case 6:
      // "fe80::1%eth0": a zone only makes sense on this network.
      if (address.includes('%')) return false
      return globalV6.check(address, 'ipv6') && !special.check(address, 'ipv6')
    default:
      return false
  }
}

/** The host of an address without the brackets of IPv6 and a final dot. */
export function bareHost(url: URL) {
  return url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
}

/**
 * Why an address typed by a stranger cannot be used, or null. This is for a
 * quick answer in a form. It does not know where a name leads, so it does not
 * replace the check in app/services/safe_fetch.ts.
 */
export function publicUrlProblem(value: string): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return 'Enter a full address, such as https://api.openai.com/v1'
  }
  if (url.protocol !== 'https:') return 'The address must start with https://'
  if (url.username || url.password) {
    return 'Leave the user name and password out of the address'
  }
  const host = bareHost(url)
  const named = isIP(host) === 0
  const local =
    !host.includes('.') || /\.(localhost|local|internal|intranet|lan|home\.arpa)$/i.test(host)
  return (named ? local : !isPublicAddress(host))
    ? 'The address has to lead to a server on the public internet'
    : null
}
