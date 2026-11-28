"""Packet-local transport facts, after the existing selected-peer parser.

No payload decryption. Payload means bytes after transport headers, not a user
action or application content. Unsupported/fragmented/truncated inputs return
None. Ethernet, bounded VLANs and IPv6 extension handling mirror the collector.
"""
import struct


def facts(frame):
    try:
        ether = struct.unpack_from('!H', frame, 12)[0]
        offset = 14
        for _ in range(2):
            if ether not in (0x8100, 0x88a8):
                break
            ether = struct.unpack_from('!H', frame, offset + 2)[0]
            offset += 4
        if ether == 0x0800:
            size = struct.unpack_from('!H', frame, offset + 2)[0]
            ihl = (frame[offset] & 15) * 4
            if ihl < 20 or struct.unpack_from('!H', frame, offset + 6)[0] & 0x3fff:
                return None
            proto, start, end = frame[offset + 9], offset + ihl, offset + size
        elif ether == 0x86dd:
            end = offset + 40 + struct.unpack_from('!H', frame, offset + 4)[0]
            proto, start = frame[offset + 6], offset + 40
            for _ in range(8):
                if proto == 44:
                    return None
                if proto not in (0, 43, 51, 60):
                    break
                following = frame[start]
                length = (frame[start + 1] + (2 if proto == 51 else 1)) * (4 if proto == 51 else 8)
                start += length
                proto = following
        else:
            return None
        if end > len(frame) or start > end:
            return None
        if proto == 6:
            header = (frame[start + 12] >> 4) * 4
            if header < 20 or start + header > end:
                return None
            flags = frame[start + 13]
            return dict(payload=end-start-header, tcp_seq=struct.unpack_from('!I', frame, start+4)[0],
                        syn=bool(flags & 2), ack=bool(flags & 16), fin=bool(flags & 1), rst=bool(flags & 4))
        if proto == 17:
            length = struct.unpack_from('!H', frame, start + 4)[0]
            if length < 8 or start + length > end:
                return None
            return dict(payload=length-8)
    except (IndexError, struct.error):
        pass
    return None
