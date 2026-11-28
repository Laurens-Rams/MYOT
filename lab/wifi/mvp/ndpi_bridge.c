/* Optional evidence ABI wrapper for the installed nDPI 6.0 library.
 * Validated in ../2026-11-03-ndpi-activity-lab; owned by a separate process.
 * Uses the public packet API; no packet capture, file or network access. */
#include <ndpi_api.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct lab_flow {
  struct ndpi_flow_struct *flow;
  ndpi_protocol protocol;
  unsigned processed;
};
struct lab_result {
  char protocol[96], confidence[64], hostname[256];
  unsigned state, processed, guessed;
};

void *lab_init(int no_ip_lists) {
  struct ndpi_detection_module_struct *m =
    ndpi_init_detection_module(NULL, NDPI_LICENSE_NOT_FOR_PROFIT_LGPL);
  if (!m) return NULL;
  if (ndpi_set_config(m, NULL, "dpi.guess_on_giveup", "0") != NDPI_CFG_OK ||
      ndpi_set_config(m, NULL, "fpc", "0") != NDPI_CFG_OK ||
      (no_ip_lists && ndpi_set_config(m, "all", "ip_list.load", "0") != NDPI_CFG_OK) ||
      ndpi_finalize_initialization(m) != 0) {
    ndpi_exit_detection_module(m); return NULL;
  }
  return m;
}
void lab_close(void *m) { ndpi_exit_detection_module(m); }
const char *lab_version(void) { return ndpi_revision(); }
void *lab_flow_new(void) {
  struct lab_flow *f = calloc(1, sizeof(*f));
  if (!f) return NULL;
  f->flow = ndpi_flow_malloc(sizeof(*f->flow));
  if (!f->flow) { free(f); return NULL; }
  memset(f->flow, 0, sizeof(*f->flow));
  return f;
}
void lab_flow_close(void *p) {
  struct lab_flow *f = p;
  ndpi_free_flow(f->flow); free(f);
}
int lab_packet(void *m, void *p, const unsigned char *ip, unsigned len,
               unsigned long long timestamp_ms, struct lab_result *out) {
  struct lab_flow *f = p;
  if (!len || len > 65535) return -1;
  /* Match ndpiReader's maximum TCP/UDP inspection budget. Do not call
   * giveup: no end-of-file classification can become an earlier event. */
  unsigned budget = f->flow->l4_proto == 6 ? 80 : 24;
  if ((f->flow->state != NDPI_STATE_CLASSIFIED || f->flow->extra_packets_func != NULL) &&
      (f->processed == 0 || f->processed < budget)) {
    f->protocol = ndpi_detection_process_packet(m, f->flow, ip, len, timestamp_ms, NULL);
    f->processed++;
  }
  memset(out, 0, sizeof(*out));
  ndpi_protocol2name(m, f->protocol.proto, out->protocol, sizeof(out->protocol));
  snprintf(out->confidence, sizeof(out->confidence), "%s", ndpi_confidence_get_name(f->flow->confidence));
  snprintf(out->hostname, sizeof(out->hostname), "%s", f->flow->host_server_name);
  out->state = f->flow->state;
  out->processed = f->processed;
  out->guessed = f->flow->protocol_was_guessed;
  return 0;
}
