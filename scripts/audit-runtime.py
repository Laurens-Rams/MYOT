"""Offline load test of the installed decoder/readers. Never opens a capture device.

Generates synthetic UDP traffic in memory and sends it through the real TShark
pipe, metadata parser, recognition bins and optional evidence readers. This is a
throughput/cleanup check, not a recognition-accuracy or physical-network test.
"""
import argparse
import json
import platform
from pathlib import Path
import struct
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'app'), str(ROOT / 'lab')]
from airfield.wifi_support.capture_profile import make_profile
from wifi.mvp.stream import PhoneStream


def usage():
    try:
        import resource
        own = resource.getrusage(resource.RUSAGE_SELF)
        child = resource.getrusage(resource.RUSAGE_CHILDREN)
        scale = 1024 ** 2 if sys.platform == 'darwin' else 1024
        return dict(cpu_s=own.ru_utime + own.ru_stime + child.ru_utime + child.ru_stime,
                    python_peak_mib=own.ru_maxrss / scale,
                    child_peak_mib=child.ru_maxrss / scale)
    except ImportError:
        return dict(cpu_s=time.process_time(), python_peak_mib=None, child_peak_mib=None)


def frames():
    own, phone = bytes.fromhex('021122334455'), bytes.fromhex('02aabbccddee')
    result = []
    for size in (96, 256, 1200, 1420):
        for up in (True, False):
            payload = bytes(size)
            udp = struct.pack('!HHHH', 42000 if up else 443, 443 if up else 42000,
                              8 + len(payload), 0) + payload
            ips = bytes([192, 168, 50, 20, 1, 1, 1, 1])
            if not up:
                ips = ips[4:] + ips[:4]
            header = struct.pack('!BBHHHBBH', 0x45, 0, 20 + len(udp), 1, 0, 64, 17, 0) + ips
            result.append((own + phone if up else phone + own) + b'\x08\x00' + header + udp)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rate', type=int, default=1000)
    parser.add_argument('--seconds', type=float, default=30)
    parser.add_argument('--consumer-delay-ms', type=float, default=10)
    args = parser.parse_args()
    if not 1 <= args.rate <= 100000 or not 1 <= args.seconds <= 600 or not 1 <= args.consumer_delay_ms <= 5000:
        parser.error('Use 1–100000 packets/s, 1–600 seconds and 1–5000 ms service interval.')
    before = usage()
    stream = PhoneStream('synthetic-audit', 'synthetic-phone', '02:11:22:33:44:55',
                         '02:aa:bb:cc:dd:ee', make_profile(['192.168.50.0/24'], ['192.168.50.1']))
    data = frames()
    sent = emitted = gaps = 0
    latencies, work = [], []
    started = time.monotonic()
    next_service = started
    try:
        while time.monotonic() - started < args.seconds and not stream.source.error:
            now = time.monotonic()
            due = min(int((now - started) * args.rate) + 1, int(args.seconds * args.rate))
            for _ in range(min(4096, due - sent)):
                frame = data[sent % len(data)]
                stream.source.offer(time.time(), frame, len(frame))
                sent += 1
            if now >= next_service:
                tick = time.perf_counter()
                rows = stream.advance(available=True)
                work.append(1000 * (time.perf_counter() - tick))
                emitted += len(rows)
                gaps += sum(row['state'] == 'unavailable' for row in rows)
                latencies.append(stream.source.latest_delay_ms)
                next_service = now + args.consumer_delay_ms / 1000
            time.sleep(.002)
        deadline = time.monotonic() + 2
        while not stream.source.error and time.monotonic() < deadline:
            stream.advance(available=True)
            if stream.source.decoded == sent and stream.source.output.empty():
                break
            time.sleep(.01)
        status = stream.source.snapshot()
        error = stream.source.error
        protocol_available = stream.protocol.snapshot(stream.elapsed()).get('usable')
    finally:
        closing = time.monotonic()
        stream.close()
        close_ms = (time.monotonic() - closing) * 1000
    after = usage()
    elapsed = time.monotonic() - started
    def percentile(values, proportion):
        return round(sorted(values)[min(len(values)-1, int(len(values) * proportion))], 3) if values else None
    result = dict(platform=platform.platform(), machine=platform.machine(), python=platform.python_version(),
                  requested_rate=args.rate, duration_s=args.seconds, service_interval_ms=args.consumer_delay_ms,
                  elapsed_s=round(elapsed, 3), offered=sent, decoded=status['decoded_packets'],
                  error=error, bins=emitted, unavailable_bins=gaps, optional_protocol_usable=protocol_available,
                  decode_delay_p95_ms=percentile(latencies, .95), advance_p95_ms=percentile(work, .95),
                  advance_max_ms=percentile(work, 1), close_ms=round(close_ms, 2),
                  child_exited=stream.source.proc.poll() is not None,
                  cpu_percent_one_core=round(100 * (after['cpu_s'] - before['cpu_s']) / elapsed, 1),
                  python_peak_mib=after['python_peak_mib'], decoder_peak_mib=after['child_peak_mib'],
                  decoder=status)
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
