"""Product-name evidence shared by action readers; never foreground truth.

The catalogue mirrors the display catalogue, enforced by a contract test.
Unknown/shared infrastructure is not a positive claim for another product.
"""
import json
import re
from pathlib import Path

CATALOG = json.loads(Path(__file__).with_name('service_catalog.json').read_text())
REVISION = 'activity-identity-v1'
DOMAINS = {host: service for service, hosts in CATALOG['domains'].items() for host in hosts}


def service_for_host(value):
    if not isinstance(value, str) or len(value) > 254:
        return None
    host = value.lower().removesuffix('.')
    labels = host.split('.')
    if len(host) > 253 or len(labels) < 2 or not all(
            re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label) for label in labels):
        return None
    if host in CATALOG['exact_hosts']:
        return CATALOG['exact_hosts'][host]
    return next((DOMAINS[h] for i in range(len(labels)-1)
                 if (h := '.'.join(labels[i:])) in DOMAINS), None)


def conflicts_with(names, service):
    return any(outer or (owner is not None and owner != service)
               for name, outer in names for owner in [service_for_host(name)])
