# Local Codex metrics experiment

[Issue #37](https://github.com/chbarbosa/foodstock/issues/37#issuecomment-7718034087) uses Codex CLI 0.177.4 and Collector Contrib 0.147.0. The Collector has its own Compose project and dedicated standard Docker bridge. It receives OTLP/HTTP metrics on host loopback and writes filtered metrics to bounded local Docker logs. Use one synthetic producer at a time. Keep test credentials, production data, and private configuration outside the Collector. Unfiltered attributes can exist in Collector memory, so restrict access to the host and Docker daemon. Keep payload capture and dumps disabled. External export requires explicit Tech Lead approval. See [ADR-010](../../docs/adr/010-agentic-observability.md).

The Tech Lead accepted residual egress risk for the synthetic PoC. The standard bridge allows the Collector to initiate outbound connections, including DNS and external destinations reachable through Docker. The loopback port binding limits inbound access. The Collector is configured with filtered local stdout as its sole telemetry destination, and external telemetry export still requires explicit Tech Lead approval.

## Limited PoC results

The review scope is native turn duration and token metrics, synthetic Collector filtering and aggregation, and teardown. Successful shell-tool metrics and resilience experiments are deferred. The approved architecture uses loopback OTLP/HTTP and a metrics-only pipeline. Issue #40 owns quality instrumentation.

| Scenario | Status | Observed result |
| --- | --- | --- |
| OBS-01 · Turn duration | **PASS** | A reply-only control exported one `codex.turn.e2e_duration_ms` sample with sum 1,684 ms while the CLI remained open. The initial no-tool export window contained two samples and is reported as an aggregate. |
| OBS-02 · Successful tool read | **FAIL** | The read-only policy denied the synthetic file read on both attempts. Tool counters and duration histograms were emitted for the denied attempts. Successful-read metrics and attribution of individual tool samples are **NOT VERIFIED** and deferred. |
| OBS-03 · Token usage | **PASS** | The CLI exported `codex.turn.token_usage` histograms. The no-tool control's input, cached input, output, reasoning output and total matched the CLI usage event. Token categories overlap. The table uses the emitted `total` directly. |
| OBS-04 · Collector security and aggregation | **FAIL** for the JSON response check | The allowlist, canary checks on Docker output, collision correction, and the tested binary protobuf cases passed. A malformed JSON request returned HTTP 400 and echoed the canary to the caller. See the detailed results below. |
| OBS-05 · Collector outage | **NOT VERIFIED** | Deferred. |
| OBS-06 · Recovery and delivery loss | **NOT VERIFIED** | Deferred. Native startup buffering and periodic in-memory aggregation provide no durable replay guarantee. Delivery loss was not measured. |
| OBS-07 · Final export on shutdown | **NOT VERIFIED** | The temporary CLI exited normally, but no shutdown-export timing experiment was run. |
| OBS-08 · Teardown | **PASS** | The temporary CLI had telemetry disabled before logout. Logout ran against the temporary file store and exited 0. The temporary credential file and experiment directory were removed. The normal Codex configuration SHA-256 matched its original fingerprint. The Collector container and project bridge were removed, and there was no host listener on TCP 4318. Provider-side revocation was not independently verified. |

### Native measurements

Codex CLI 0.177.4 used binary OTLP/HTTP with a configured 5-second export interval, 2-second HTTP metrics timeout, and delta temporality. Each of these windows arrived while the CLI was open. Duration and tool-duration cells give histogram sum and sample count. Tool calls are the emitted counter values, including tool events for denied attempts. They are not counts of successful reads.

| Metric | Initial no-tool window | No-tool control | Denied read | Denied retry |
| --- | ---: | ---: | ---: | ---: |
| `codex.turn.e2e_duration_ms` | 4,972 ms (2) | 1,684 ms (1) | 10,727 ms (1) | 6,098 ms (1) |
| `codex.tool.call` | Absent | Absent | 2 | 2 |
| `codex.tool.call.duration_ms` | Absent | Absent | 5,931 ms (2) | 110 ms (2) |

The reported resource attributes were `env=foodstock-obs` and `service.version=0.177.4`, with scope `codex`. `codex.tool.call` and `codex.turn.token_usage` had an empty native OTLP unit. The token table shows histogram sums in tokens. Each category had two samples in the initial window and one in each later window. No unexpected filtering was observed in these captured native exports.

| `token_type` | Initial no-tool | No-tool control | Denied read | Denied retry |
| --- | ---: | ---: | ---: | ---: |
| `input` | 16,851 | 11,236 | 21,781 | 22,236 |
| `cached_input` | 5,632 | 11,191 | 21,561 | 22,008 |
| `cache_write_input` | 0 | 0 | 0 | 0 |
| `output` | 103 | 10 | 73 | 68 |
| `reasoning_output` | 74 | 0 | 0 | 0 |
| `total` | 16,954 | 11,246 | 21,854 | 22,304 |

### Configuration, security and synthetic regression results

- **PASS** · Compose and the pinned Collector configuration validator passed. Native validation originally required an explicit `metric` context for `aggregate_on_attributes`. The final configuration uses that context. Docker Engine 29.9.3 on Windows used Collector Contrib 0.147.0 with image digest `sha256:e7c92c715f28ff142f3bcaccd4fc5603cf4c71276ef09954a38eb4038500a5a5`.
- **PASS** · The approved standard bridge published only `127.0.0.1:4318`. The previous internal-only bridge did not publish the port on this engine. Host loopback POSTs to `/v1/metrics`, `/v1/logs`, and `/v1/traces` returned 200, 404, and 404 respectively. Both non-loopback IPv4 host addresses and IPv6 loopback failed to connect. A separate LAN peer check is **NOT VERIFIED**.
- **PASS** · Unknown metric names, prohibited attributes, invalid resource values and token types, and exemplar points were withheld. No synthetic canary appeared in either Docker log stream. Counter values 1 and 2 merged to 3. Compatible histogram samples produced count 2, sum 10, and buckets `[1,1]`. Counter windows and histogram bounds that disagreed were withheld while valid controls exported.
- **PASS** · Both token orderings exported distinct `input=4` and `output=8` points. Compatible same-type points merged to count 2 and sum 7. Different windows or bucket limits for the same type caused the metric to be withheld. The final export guard required empty metric metadata after removing the temporary token-type keys.
- **PASS** · Valid nonempty protobuf returned 200 and exported counter value 23. Truncated protobuf returned 400 without echoing the canary in the tested response or Docker logs.
- **FAIL** · Malformed JSON returned 400 and echoed the canary in its response body. The Collector logs contained no canary. The pinned receiver serializes decoder errors before the allowlist and has no native response sanitization setting. Local clients could retain reflected input. The tested binary case does not establish safety for every decoder error. [OBS-04 regression evidence](https://github.com/chbarbosa/foodstock/issues/37#issuecomment-7784133066)

The Tech Lead signed in with an existing OpenAI account using the operator-restricted temporary home. Local credentials and configuration were isolated, while requests and associated usage may be linked to that account. The Collector received no credentials. [Approved account decision](https://github.com/chbarbosa/foodstock/issues/37#issuecomment-7784269142)

## Static check

Run from the repository root in PowerShell. Compose config validation needs neither an image nor a running daemon.

```powershell
$obs = 'infrastructure/observability/compose.yaml'
docker compose -f $obs config --quiet
```

## Experimental runbook

Run these steps only after human approval for execution. Use a local Docker Engine 28 or newer, an approved account and an isolated development environment. Have the pinned image available locally before running the commands below. Record its resolved digest.

```powershell
codex --version
docker version --format '{{.Server.Version}}'
docker image inspect otel/opentelemetry-collector-contrib:0.147.0 --format '{{json .RepoDigests}}'
docker compose -f $obs run --rm --no-deps --pull never collector validate --config=/etc/otelcol-contrib/collector.yaml
docker compose -f $obs up -d --pull never collector
docker compose -f $obs port collector 4318
docker network inspect foodstock-observability_default --format 'driver={{.Driver}} internal={{.Internal}}'
$otlp = 'http://127.0.0.1:4318'
'{}' | curl.exe --noproxy '*' -fsS -H 'Content-Type: application/json' --data-binary '@-' "$otlp/v1/metrics"
docker compose -f $obs logs --timestamps collector
```

Expect `127.0.0.1:4318`, a dedicated bridge with `internal=false`, and a successful loopback POST. Inspect the Collector container and confirm its only published port and its read-only configuration mount. Repeat the POST against `/v1/logs` and `/v1/traces` and expect HTTP 404. From the host and a second same-LAN machine, run `Test-NetConnection <host-LAN-IP> -Port 4318` and expect failure. Confirm the receiver is reachable through the published loopback port before using any Codex credentials. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/)

In a disposable PowerShell session, record the original Codex config SHA-256 or its absence. Set the session's `CODEX_HOME` to a fresh temporary directory restricted to the operator. Create a separate scratch directory for `$fixtureDir` and write only `OBS_CANARY` to `fixture.txt`. Copy no existing config or credentials. Clear inherited `OTEL_*` variables and confirm loopback bypasses proxies. Stage the following configuration separately. Use `metrics_exporter = "none"` in the temporary active config for manual `codex login`. Activate the staged config only for the approved run and restore the telemetry-disabled config at exit. Keep credentials out of command arguments, evidence, and mounts.

```toml
cli_auth_credentials_store = "file"
web_search = "disabled"
sandbox_mode = "read-only"

[analytics]
enabled = false

[feedback]
enabled = false

[otel]
environment = "foodstock-obs"
exporter = "none"
trace_exporter = "none"
log_user_prompt = false
log_agent_responses = false
log_guardian_assessments = false
metrics_exporter = { otlp-http = { endpoint = "http://127.0.0.1:4318/v1/metrics", protocol = "binary" } }
```

Codex 0.177.4 provides no configurable source allowlist for native metric attributes. The Collector allows delta sums and histograms only for the four names listed in its configuration. It strips unapproved attributes and free-text metadata and drops points with exemplars. It aggregates points within each metric batch by retained attributes and matching windows and histogram layouts. If multiple points for the same retained identity survive a batch, the final filter withholds that metric. Aggregation across batches, resources, scopes, or writers is outside this trial.

The duration histograms measure turn and instrumented tool durations in milliseconds. The tool sum counts instrumented tool results. Token usage is a histogram with a blank native OTLP unit and a sum in tokens per category. Categories overlap, and zero can mean the provider supplied no usage. [Codex token metric source](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/src/state/turn_token_usage.rs)

```powershell
$env:OTEL_METRIC_EXPORT_INTERVAL = '5000'
$env:OTEL_EXPORTER_OTLP_METRICS_TIMEOUT = '2000'
$env:OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE = 'delta'
codex --strict-config --sandbox read-only --ask-for-approval never -C $fixtureDir
```

In the control terminal use `docker compose -f $obs logs --timestamps --follow collector`.
Submit a reply-only synthetic turn, leave the CLI open for two intervals, and record the filtered duration and token histograms. Run the OBS-04 probes in a quiet Collector window. The linked Issue #37 plan retains the deferred scenarios.

On Windows, create the temporary home as the operator who will sign in. If Codex cannot create its helper aliases because that home is under the system temporary directory, set `TEMP` and `TMP` for the experiment process to a separate scratch directory that does not contain the Codex home.

The trial uses no Collector batch processor, sending queue, or durable metrics store. Docker log rotation can erase evidence independently of delivery loss.

### OBS-04 synthetic probes

The pinned OTLP/HTTP receiver can echo malformed JSON in its error response before the allowlist runs. There is no native setting in this version to sanitize that response. A local sender or its logs could retain reflected input. Use binary protobuf for the synthetic Codex trial and keep raw error bodies and sensitive data out of evidence. A clean result on the tested binary errors does not guarantee all decoder errors are payload-free.

Use only synthetic data. Send each case separately as an OTLP JSON `resourceMetrics` request to `"$otlp/v1/metrics"`, using `curl.exe --noproxy '*' -H 'Content-Type: application/json' --data-binary '@-'` with the JSON piped on stdin. Use delta temporality (`aggregationTemporality: 1`) and the same valid `startTimeUnixNano` and `timeUnixNano` within a case unless the case varies them.

For example, this probe expects a single tool-count point with value 3 and a scrubbed description and attributes.

```powershell
@'
{"resourceMetrics":[{"resource":{"attributes":[
  {"key":"env","value":{"stringValue":"OBS_CANARY"}},
  {"key":"service.version","value":{"stringValue":"0.177.4"}}
]},"scopeMetrics":[{"metrics":[
  {"name":"codex.tool.call","description":"OBS_CANARY","sum":{
    "aggregationTemporality":1,"isMonotonic":true,"dataPoints":[
      {"startTimeUnixNano":"1000000000","timeUnixNano":"2000000000","asInt":"1",
       "attributes":[{"key":"prompt","value":{"stringValue":"OBS_CANARY_A"}}]},
      {"startTimeUnixNano":"1000000000","timeUnixNano":"2000000000","asInt":"2",
       "attributes":[{"key":"prompt","value":{"stringValue":"OBS_CANARY_B"}}]}
    ]}},
  {"name":"obs.unlisted","gauge":{"dataPoints":[{"asInt":"1"}]}}
]}]}]}
'@ | curl.exe --noproxy '*' -fsS -H 'Content-Type: application/json' --data-binary '@-' "$otlp/v1/metrics"
```

| Input | Expected result |
| --- | --- |
| A monotonic `codex.tool.call` sum with integer points 1 and 2 differing only by a synthetic `prompt` attribute. Include an unknown metric, invalid `env` value, and canaries in resource, scope, description, metadata, and schema URL fields. | A single sum point of 3. The unknown metric, disallowed fields, and canary values are absent. |
| Two `codex.tool.call.duration_ms` points with unit `ms`, one explicit bound of 5, counts of 1 each, sums of 4 and 6, and bucket counts of `[1,0]` and `[0,1]`. | One point with count 2, sum 10, and buckets `[1,1]`. |
| Repeat the sum with different start times. Separately repeat the duration histogram with a changed bound on one point. | Each conflicting metric is withheld. |
| Send `codex.turn.token_usage` with `input` then `output`, then reverse the input ordering. Include an invalid token type in a separate mixed request. | Both valid categories keep their original sums in either order. The invalid point is removed. Temporary token-counting metadata is cleared before export. |
| Send two `input` points for one window with matching bounds, then repeat with conflicting windows and, separately, conflicting bucket bounds. | Compatible points merge into one point. Each conflicting metric is withheld. |
| Send an otherwise allowed point with a canary in an exemplar attribute. | The exemplar point is withheld. Its canary is absent from Docker stdout and stderr. |
| POST a valid nonempty OTLP protobuf metrics request, then a truncated protobuf request containing a canary, using `application/x-protobuf`. | The valid request returns 200 and exports its expected point. The truncated request returns 400. Its canary must be absent from the response and Docker logs. This check covers the tested malformed fixture. |
| POST malformed JSON containing a synthetic canary. | Known failure. The pinned receiver returns 400 and can echo part of the input in the response body. The canary must stay out of Docker stdout and stderr. |

### Teardown

Stop the Codex process. Run `codex logout` with the temporary `CODEX_HOME` still active. Check that its credential file is gone, then delete only the verified experiment-owned directory and close the disposable shell. If logout or cleanup fails, consult the Tech Lead before revoking any account-wide sessions. Compare the original Codex config fingerprint or absence from the original shell.

Record sanitized counts, timings, and pass/fail results before teardown. Save the Collector ID with `docker compose -f $obs ps -aq collector`, then run `docker compose -f $obs down`. Confirm the old container ID is absent, the loopback port is closed, and no experiment log copies remain. The Docker `local` driver retains at most two 1 MB files per container during the run. Its files are managed by Docker. [Docker local logging driver](https://docs.docker.com/engine/logging/drivers/local/)
