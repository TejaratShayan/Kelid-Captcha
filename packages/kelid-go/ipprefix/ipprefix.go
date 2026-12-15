// Package ipprefix derives the network prefix used for "same subnet" counters:
// /24 for IPv4 and /48 for IPv6 (IPv4-mapped IPv6 addresses count as IPv4).
// It is a port of packages/kelid/src/ip.ts; the output format
// (203.0.113.0/24, 2001:0db8:abcd::/48) is shared with the other Kelid
// servers so they can count against one store.
package ipprefix

import (
	"net/netip"
	"regexp"
	"strings"
)

var (
	mappedRe = regexp.MustCompile(`(?i)^::ffff:(\d+\.\d+\.\d+\.\d+)$`)
	zoneRe   = regexp.MustCompile(`^%[0-9a-zA-Z.:\-]+$`)
)

// Of returns the prefix of address. An address that cannot be parsed is
// returned as it is, so a hostile value can still be counted but never
// collides with a real prefix.
func Of(address string) string {
	ip := address
	if m := mappedRe.FindStringSubmatch(address); m != nil {
		ip = m[1]
	}
	if isIPv4(ip) {
		return strings.Join(strings.Split(ip, ".")[:3], ".") + ".0/24"
	}
	if isIPv6(ip) {
		return strings.Join(expand(ip)[:3], ":") + "::/48"
	}
	return ip
}

func isIPv4(s string) bool {
	a, err := netip.ParseAddr(s)
	return err == nil && a.Is4()
}

// isIPv6 accepts the forms Node's net.isIP accepts, including a zone id
// (fe80::1%eth0).
func isIPv6(s string) bool {
	if zone := strings.IndexByte(s, '%'); zone >= 0 {
		if !zoneRe.MatchString(s[zone:]) {
			return false
		}
		s = s[:zone]
	}
	a, err := netip.ParseAddr(s)
	return err == nil && strings.Contains(s, ":") && a.Zone() == ""
}

// expand returns the groups of a valid IPv6 text form, "::" filled with zero
// groups, each lower-cased and padded to four digits (an embedded IPv4 tail
// stays one part, as in the reference).
func expand(ip string) []string {
	head, tail, _ := strings.Cut(ip, "::")
	if i := strings.Index(tail, "::"); i >= 0 {
		tail = tail[:i]
	}
	var headParts, tailParts []string
	if head != "" {
		headParts = strings.Split(head, ":")
	}
	if tail != "" {
		tailParts = strings.Split(tail, ":")
	}
	fill := 0
	if strings.Contains(ip, "::") {
		fill = max(0, 8-len(headParts)-len(tailParts))
	}
	parts := make([]string, 0, 8)
	parts = append(parts, headParts...)
	for range fill {
		parts = append(parts, "0")
	}
	parts = append(parts, tailParts...)
	for i, p := range parts {
		p = strings.ToLower(p)
		if len(p) < 4 {
			p = strings.Repeat("0", 4-len(p)) + p
		}
		parts[i] = p
	}
	return parts
}
