"""V5 identity rules plus experimental Instagram/Maps inactivity inference."""
from .switching_v5 import Engine as V5Engine, POLICY as V5_POLICY, TARGETS
from .inactivity import HomeCheck, SETTINGS

POLICY = dict(V5_POLICY, version='app-bursts-v6',
              quiet_clears_selection='experimental_instagram_and_maps_only',
              inactivity=SETTINGS, foreground_truth=False)


class Engine(V5Engine):
    home_check_type = HomeCheck

    def accelerated_return(self, service, check, end_ms):
        return False

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.home_check = self.home_check_type()
        self.idle_guards = {}
        self.return_nominations = {}

    def tick(self, end_ms, packets=(), **kwargs):
        previous_tick, first_event = self.last_tick, len(self.events)
        previous_selection, previous_service = self.selected, self.selected_service
        row = super().tick(end_ms, packets, **kwargs)
        # A fresh hostname can belong to background traffic too. After an idle
        # release, even a v5 nomination must pass the separate return check.
        # Retain that guard across intervening services, including background
        # WhatsApp or an unmapped service. Neither proves Instagram was reopened.
        nominated = self.selected if self.selected in self.idle_guards else None
        if nominated:
            self.return_nominations[nominated] = end_ms
            self.selected, self.selected_service = previous_selection, previous_service
            self.events[first_event:] = [e for e in self.events[first_event:]
                                        if not (e['kind']=='switch' and e.get('service')==nominated)]
        elif self.selected_service != previous_service:
            self.return_nominations.clear()
        usable = row['state'] != 'unavailable' and end_ms-previous_tick == POLICY['bin_ms']
        if not usable:
            self.return_nominations.clear()
        self.return_nominations = {s:t for s,t in self.return_nominations.items()
                                   if end_ms-t <= SETTINGS['return_window_ms']}
        guarded = {}
        resumed = None
        for service, check in list(self.idle_guards.items()):
            result = check.update(end_ms, row['bytes'], 'neutral', available=usable)
            if (result['action'] != 'resume' and usable and service in self.return_nominations
                    and self.accelerated_return(service, check, end_ms)):
                check.inactive = False
                result = check.snapshot('active', 'Strong repeated service traffic: app selection restored.', action='resume')
                result['return_evidence'] = 'strong_repeated_named_payload'
            guarded[service] = result
            if result['action'] == 'resume':
                eligible = self.selected_service == 'inactive:'+service or service in self.return_nominations
                if eligible and resumed is None:
                    resumed = service
                    self.home_check = check
                    del self.idle_guards[service]
                else:
                    # Repeated background traffic alone does not override a
                    # different app. Keep checking for an accepted nomination.
                    check.inactive = True
                    result.update(action=None, phase='return_check')
        if resumed:
            evidence = guarded[resumed]
        elif self.selected_service and self.selected_service.startswith('inactive:'):
            evidence = guarded.get(self.selected_service[9:])
            if evidence is None:
                raise RuntimeError('Inactive selection lost its return guard')
        else:
            if self.home_check.inactive:
                self.home_check = self.home_check_type()
            evidence = self.home_check.update(end_ms, row['bytes'], self.selected, available=usable)
            pending_return = next((s for s in self.return_nominations
                                   if guarded[s]['phase'] == 'return_check'), None)
            if pending_return and self.selected == 'neutral':
                evidence = guarded[pending_return]
        action = evidence.pop('action', None)
        if action:
            previous = self.selected
            service = evidence['service']
            self.selected = 'neutral' if action == 'release' else service
            self.selected_service = 'inactive:'+service if action == 'release' else service
            if action == 'release':
                self.idle_guards[service] = self.home_check
            self.return_nominations.pop(service, None)
            self.pending.pop(service, None)
            self.emit('switch', end_ms, previous=previous, service=service,
                      basis='experimental_inactivity' if action=='release' else 'sustained_service_return',
                      reason=evidence['reason'], home_observed=False)
        row['selected'] = self.selected
        row['inactivity'] = evidence
        row['neutral_rule'] = 'recognised_service_or_experimental_instagram_maps_inactivity'
        if row['state'] != 'unavailable':
            row['trigger'] = self.selected in TARGETS and bool(sum(row['bytes'].get(self.selected, (0,0))))
            row['state'] = 'active' if row['trigger'] else 'held' if self.selected else 'waiting'
            if action or evidence['phase'] not in ('off', 'active') and not self.last_conflict:
                row['reason'] = evidence['reason']
        for event in self.events[first_event:]:
            if event['kind'] == 'burst':
                event['selected'] = self.selected
                event['trigger'] = row['state'] != 'unavailable' and self.selected in TARGETS and event['service'] == self.selected
        return row
