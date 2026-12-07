import { isIP } from 'node:net';

/**
 * Network prefix of an address for "same subnet" counters: /24 for IPv4 and /48 for IPv6
 * (IPv4-mapped IPv6 addresses are treated as IPv4). Returns the address itself when it cannot be
 * parsed, so a hostile value can still be counted but never collides with a real prefix.
 */
export function ipPrefix(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  const ip = mapped?.[1] ?? address;
  const version = isIP(ip);
  if (version === 4) return `${ip.split('.').slice(0, 3).join('.')}.0/24`;
  if (version === 6) return `${expandIPv6(ip).slice(0, 3).join(':')}::/48`;
  return ip;
}

function expandIPv6(ip: string): string[] {
  const [head = '', tail = ''] = ip.split('::');
  const headParts = head === '' ? [] : head.split(':');
  const tailParts = tail === '' ? [] : tail.split(':');
  const fill = ip.includes('::')
    ? Array<string>(8 - headParts.length - tailParts.length).fill('0')
    : [];
  return [...headParts, ...fill, ...tailParts].map((part) => part.toLowerCase().padStart(4, '0'));
}
