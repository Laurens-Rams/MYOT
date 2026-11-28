"""Immutable input-policy provenance; topology is configuration, never packet endpoints."""
import hashlib
import ipaddress
import json
import re

POLICY = 'internet_peer_v1'
VERSION = 1
FILTER_COUNTERS = ('kept_internet_packets', 'filtered_local_packets', 'filtered_noninternet_packets')
PROFILE_COUNTERS = FILTER_COUNTERS + ('profile_faults',)
PROFILE_MAX_AGE_S = 30
LEGACY_POLICY = {'policy': 'gateway_all_v1', 'version': 1}


def make_profile(local_networks, local_addresses):
    for values in (local_networks, local_addresses):
        if not isinstance(values, (list, tuple)) or not 1 <= len(values) <= 256:
            raise ValueError('The input profile needs between one and 256 local networks and addresses')
        if any(not isinstance(value, str) or len(value) > 80 or '%' in value for value in values):
            raise ValueError('Use plain local IP addresses and network prefixes without interface suffixes')
    value = {'policy': POLICY, 'version': VERSION,
             'local_networks': sorted({str(ipaddress.ip_network(item, strict=False)) for item in local_networks}),
             'local_addresses': sorted({str(ipaddress.ip_address(item)) for item in local_addresses})}
    value['profile_hash'] = hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=True).encode()).hexdigest()
    return value


def validate_profile(value):
    if not isinstance(value, dict) or set(value) != {'policy', 'version', 'profile_hash', 'local_networks', 'local_addresses'}:
        raise ValueError('Capture profile has missing or unsupported fields')
    if value['policy'] != POLICY or type(value['version']) is not int or value['version'] != VERSION:
        raise ValueError('Unsupported capture input policy')
    expected = make_profile(value['local_networks'], value['local_addresses'])
    if value != expected:
        raise ValueError('Capture profile must be canonical and match its content hash')
    return expected


def semantic_policy(profile):
    if profile is None:
        return dict(LEGACY_POLICY)
    value = validate_descriptor(profile)
    return {'policy': value['policy'], 'version': value['version']}


def public_descriptor(private_profile):
    value = validate_profile(private_profile)
    return {key: value[key] for key in ('policy', 'version', 'profile_hash')}


def validate_descriptor(value):
    # The collector validates private topology and computes its digest locally.
    # Server provenance binds that digest without retaining addresses/prefixes.
    if not isinstance(value, dict) or set(value) != {'policy', 'version', 'profile_hash'}:
        raise ValueError('Capture descriptor must contain only its policy, version and private-profile hash')
    if value['policy'] != POLICY or type(value['version']) is not int or value['version'] != VERSION:
        raise ValueError('Unsupported capture input policy')
    if not isinstance(value['profile_hash'], str) or not re.fullmatch('[0-9a-f]{64}', value['profile_hash']):
        raise ValueError('Capture profile needs a valid content hash')
    return dict(value)
