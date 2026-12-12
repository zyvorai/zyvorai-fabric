<div align="center">

# Sentra

[![CI](https://img.shields.io/github/actions/workflow/status/zyvorai/sentra/ci.yml?branch=main&style=flat-square&labelColor=1d1d1f&label=CI)](https://github.com/zyvorai/sentra/actions/workflows/ci.yml)
[![Merion](https://img.shields.io/github/actions/workflow/status/zyvorai/sentra/merion.yml?branch=main&style=flat-square&labelColor=1d1d1f&label=Merion)](https://github.com/zyvorai/sentra/actions/workflows/merion.yml)
[![Agent Runtime](https://img.shields.io/github/actions/workflow/status/zyvorai/sentra/agent-runtime.yml?branch=main&style=flat-square&labelColor=1d1d1f&label=Agent%20Runtime)](https://github.com/zyvorai/sentra/actions/workflows/agent-runtime.yml)
[![AI Workloads](https://img.shields.io/github/actions/workflow/status/zyvorai/sentra/ai-workloads.yml?branch=main&style=flat-square&labelColor=1d1d1f&label=AI%20Workloads)](https://github.com/zyvorai/sentra/actions/workflows/ai-workloads.yml)
[![License: Zyvor Production](https://img.shields.io/badge/license-Zyvor%20Production-0071e3?style=flat-square&labelColor=1d1d1f)](LICENSE)
[![Rust](https://img.shields.io/badge/rust-backend-0071e3?style=flat-square&labelColor=1d1d1f&logo=rust&logoColor=white)](backend/)
[![React](https://img.shields.io/badge/react-19.3-0071e3?style=flat-square&labelColor=1d1d1f&logo=react&logoColor=white)](web/)
[![Kubernetes](https://img.shields.io/badge/kubernetes-ready-0071e3?style=flat-square&labelColor=1d1d1f&logo=kubernetes&logoColor=white)](docs/KUBERNETES.md)
[![Built on FluxVM](https://img.shields.io/badge/VM%20engine-FluxVM-0071e3?style=flat-square&labelColor=1d1d1f)](https://github.com/zyvorai/zyvor-fluxvm)
[![Built on GuestKit](https://img.shields.io/badge/guest%20tooling-GuestKit-0071e3?style=flat-square&labelColor=1d1d1f)](https://github.com/zyvorai/zyvor-guestkit)

[![Book a demo](https://img.shields.io/badge/Book_a_demo-0071e3?style=for-the-badge)](https://zyvor.dev/schedule?utm_source=github&utm_medium=fabric&utm_campaign=readme_hero)
[![30-day PoC](https://img.shields.io/badge/30--day_PoC-000000?style=for-the-badge)](https://zyvor.dev/poc?utm_source=github&utm_medium=fabric&utm_campaign=readme_hero)
[![Deploy](https://img.shields.io/badge/Deploy_in_about_5_minutes-7d7aff?style=for-the-badge)](#quickstart)

<img src="docs/social/sentra-hero-dark.jpg" alt="Sentra: agents propose, people approve." width="100%">

<h3>Run AI agents on your own infrastructure.<br>They propose. You approve.</h3>

**Sentra** launches coding agents in sealed sandboxes on your own Linux servers, records every step, and applies a change only after a person approves it. Secrets stay on the host. The VMs, networks and storage the agents run on are managed by the same daemon.

[**Get started**](#quickstart) · [**Meet Merion**](docs/merion/README.md) · [**Documentation**](docs/index.md) · [**Talk to Zyvor**](https://zyvor.dev)

</div>

<p align="center"><img src="docs/assets/merion/launch-hero.png" alt="Your agent gets a real computer, you keep the keys. A sealed cell, approvals signed on your phone, nothing applied until you say so." width="900"></p>

<br>

<div align="center">

# Hand it off.
## Review what changed.

</div>

Sentra is the console for the agents you run. Everything an agent does shows up in one place, and nothing it wants to change takes effect until you decide.

<table>
<tr>
<td width="50%"><img src="docs/assets/sentra/overview-dark.png" alt="Sentra overview: agents running, approvals waiting, success rate and a prompt to start a task."><br><sub><b>Overview.</b> What is running, what needs you, what failed.</sub></td>
<td width="50%"><img src="docs/assets/sentra/approvals-light.png" alt="Approvals inbox: a pending change with Review, Deny and Approve."><br><sub><b>Approvals.</b> The longest wait first, with the diff one click away.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/sentra/runs-dark.png" alt="Runs list with status, cost and duration per run."><br><sub><b>Runs.</b> Every session with its timeline, cost and replay.</sub></td>
<td width="50%"><img src="docs/assets/sentra/evals-light.png" alt="Evals: an agent run against known cases, with a score per version."><br><sub><b>Evals.</b> Run an agent against known cases and compare versions.</sub></td>
</tr>
</table>

<h4>What is in the console</h4>

| Area | What you do there |
|---|---|
| **Launch** | Brief a coding agent (Claude, Codex or Gemini) with a repo, branch, task and budget. Sentra checks the brief first. |
| **Runs** | Watch a session live, replay it, see model calls, tool calls, egress and cost per step. |
| **Approvals** | Approve or deny what agents want to change, with the diff. Audit trail on every decision. |
| **Registry** | Agents and versions, each with its reach (sealed, scoped or wide) and per-version results. |
| **Tools, Triggers, Memory** | The tool servers and skills agents can use, what starts them (schedules, webhooks), and what they remember. |
| **Evals** | Known cases with checks, run against any agent version, compared over time. |
| **Usage and budgets** | Spend per agent and model against the limits you set. |
| **Infrastructure** | VMs, networks, storage, backups and monitoring: the platform underneath, unchanged. |

<div align="center">

<sub>Formerly Zyvor Fabric. Binaries, config paths and environment variables keep the <code>zyvor-fabricd</code> names. See <a href="docs/NAMING.md">NAMING</a>.</sub>

</div>

---

<div align="center">

# Underneath: one daemon.
## Four front doors.

</div>

`zyvor-fabricd` gives you VM lifecycle, software-defined networking, pluggable storage, security policy and **OpenAI-compatible AI inference**. The CLI, the web console, the Kubernetes operator and Terraform all talk to the same API, so nothing drifts between them.

Fabric does not implement VM execution itself, and that is deliberate: **Fabric decides what should exist. [FluxVM](https://github.com/zyvorai/zyvor-fluxvm) makes it exist. [GuestKit](https://github.com/zyvorai/zyvor-guestkit) prepares the disk.**

<table>
<tr>
<td valign="top" width="33%">
<h4>Compute and network</h4>
VM lifecycle and software-defined networking, with a TC/eBPF dataplane that enforces per-VM policy and rate limits.<br><br>
<a href="docs/network-fabric-architecture.md">Network Fabric ›</a>
</td>
<td valign="top" width="33%">
<h4>Secure by default</h4>
PAM, LDAP and OIDC sign-in, JWT auth, three-tier RBAC, audit export and encryption at rest. Built in, not bolted on.<br><br>
<a href="SECURITY.md">Security ›</a>
</td>
<td valign="top" width="33%">
<h4>Private inference <sub>Beta</sub></h4>
OpenAI-compatible endpoints on the same daemon: models, Maglev-weighted backends and API keys. Single-cluster Beta, not GA.<br><br>
<a href="docs/ai-workloads-at-a-glance.md">AI Workloads ›</a>
</td>
</tr>
<tr>
<td valign="top" width="33%">
<h4>Agents in a sealed cell</h4>
Merion gives an AI agent a real computer without your network. The host sets the rules; you hold the approvals.<br><br>
<a href="docs/merion/README.md">Merion ›</a>
</td>
<td valign="top" width="33%">
<h4>Kubernetes and Terraform</h4>
Run in a cluster with Helm. The operator turns <code>VirtualMachine</code> resources into API calls. A Terraform provider is included.<br><br>
<a href="docs/KUBERNETES.md">Kubernetes ›</a>
</td>
<td valign="top" width="33%">
<h4>Console and CLI</h4>
A web console of 90+ pages and <code>fabricctl</code>, both first-class against the same REST API.<br><br>
<a href="docs/web-ui.md">Web console ›</a>
</td>
</tr>
</table>

![Capabilities at a glance: Compute, Network, Secure, AI](docs/ux/readme-capabilities.jpg)

> **Naming:** the product is **Zyvor Fabric**; the daemon, unit and paths stay `zyvor-fabricd`. Canonical repo: [zyvorai/sentra](https://github.com/zyvorai/sentra). See [docs/NAMING.md](docs/NAMING.md).

<a id="ai-workloads-beta"></a>

---

<div align="center">

# Merion.
## Your agent gets a real computer.<br>You keep the keys.

</div>

An open workstation for an AI agent you can't fully trust: a sealed microVM, network rules the host enforces, and approvals only you can give. Run it, read it, take it with you.

<table>
<tr>
<td valign="top" width="50%">
<h4>Approve from anywhere</h4>
Your <b>phone</b> (iPhone or Android) signs each decision with a key that never leaves the device. <b>Slack and Teams</b> get the same request, with the host-rendered preview and its digest. Buttons appear only when no phone signature is required.<br><br>
<a href="docs/merion/design/chatops-approvals.md">Chat approvals ›</a> · <a href="integrations/android-merion/README.md">Android ›</a>
</td>
<td valign="top" width="50%">
<h4>See everything it did</h4>
Every action lands in a signed audit trail. Send it to any <b>OpenTelemetry</b> collector; an allowlist keeps file contents, previews and credentials out.<br><br>
<a href="docs/merion/design/otlp-export.md">OpenTelemetry export ›</a>
</td>
</tr>
<tr>
<td valign="top" width="50%">
<h4>Propose, then decide</h4>
The agent speculates in an isolated copy of the cell. Its changes wait behind an approval, and nothing is applied until a person says yes. The agent can never approve.<br><br>
<a href="docs/merion/README.md">How it works ›</a>
</td>
<td valign="top" width="50%">
<h4>Sealed by design</h4>
A deny-all network policy set by the host, credentials that never enter the cell, and a counter that shows zero outbound connections. The docs say plainly what the evidence class does not prove.<br><br>
<a href="docs/merion/STATUS.md">Status ›</a>
</td>
</tr>
</table>

<p align="center">
  <img src="docs/assets/demos/merion-live-speculate.gif" alt="Merion with a real FluxVM microVM: an agent proposes a file change, a person approves it, and only then is it applied in the guest. A second proposal is denied and the file stays." width="820">
</p>
<p align="center"><sub><b>An agent proposes. A person decides.</b> A real run on a shared lab host. The waits are trimmed; the printed times (75 s to speculate, 118 s to apply) are what that loaded host took, not a benchmark. <a href="docs/assets/demos/README.md">How these are made</a></sub></p>

<p align="center">
  <img src="docs/assets/merion/solvor-home.png" alt="Solvor, the Mac client for Merion: use cases" width="49%"> <img src="docs/assets/merion/solvor-result.png" alt="Solvor: a run's result" width="49%">
</p>
<p align="center"><sub>Solvor, the native Mac client for Merion: pick a use case, then read the result of a run in a sealed cell.</sub></p>

---

<div align="center">

# Every cluster.
## One view.

</div>

Register your other Fabric daemons and see their hosts, VMs and health together in the console. A host that is down never breaks the list, and maintenance runs on the target host's own API with your own permissions. [Federation guide ›](docs/federation.md)

![Zyvor Fabric dashboard](docs/assets/dashboard.png)

<p align="center"><sub>The console dashboard: fleet health, capability status and live VM metrics at a glance.</sub></p>

---

<div align="center">

# Get started.
## Five minutes. One server.

</div>

<a id="quick-start"></a>

<a id="quickstart"></a>

Requires a Linux server with KVM and systemd: Fedora, RHEL, Rocky, AlmaLinux, CentOS, Ubuntu or Debian. `setup.sh` installs the build packages (including `make`, a C/C++ compiler, libclang and the PAM and OpenSSL headers) and Rust. It does **not** upgrade Node.js: the web console needs **Node.js 22 or later**, and where the distribution ships an older one (Ubuntu 24.04 has 18) install it first.

```bash
# Ubuntu / Debian: Node.js 22 first, if `node -v` is older
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
#   Fedora / RHEL family: curl -fsSL https://rpm.nodesource.com/setup_22.x | sudo bash - && sudo dnf install -y nodejs

git clone https://github.com/zyvorai/sentra.git fabric && cd fabric
sudo ./setup.sh                                      # installs packages and Rust, builds, installs and starts zyvor-fabricd
sudo cat /var/lib/zyvor-fabricd/.admin_password      # first sign-in as admin
# the CLI needs a token (this step uses jq, which setup.sh installs); creating VMs for real also needs FluxVM on this host (port 7788)
export ZYVOR_FABRIC_TOKEN=$(curl -sk -X POST https://localhost:9095/api/auth/login -H 'Content-Type: application/json' \
  -d "{\"username\":\"admin\",\"password\":\"$(sudo cat /var/lib/zyvor-fabricd/.admin_password)\"}" | jq -r .token)
fabricctl create web-01 --image fedora-41 --cpus 2 --memory 4096 --tenant acme
# Web UI → https://localhost:9095   (console at /app; self-signed certificate)
```

The daemon listens on `127.0.0.1:9095` by default. To reach the console from another machine, use an SSH tunnel (`ssh -L 9095:127.0.0.1:9095 USER@HOST`) or set `ZYVOR_FABRICD_LISTEN=0.0.0.0:9095` in `/etc/zyvor-fabricd/zyvor-fabricd.env` and restart the service (`setup.sh` rewrites that file when run again).

Default ports: **9095** (API and UI) and **7788** (FluxVM on localhost). The full path table, verification commands and multi-tenant notes are in [Getting started](docs/getting-started.md); a laptop dev setup is in [QUICKSTART.md](QUICKSTART.md).

<a id="deploy"></a>

### Deploy your way

| | |
|---|---|
| **Bare metal** <a id="bare-metal-systemd--easiest-path"></a> | `./scripts/ship USER@HOST` ships FluxVM and Fabric in one command. [Details](docs/deploy.md#bare-metal-systemd--easiest-path) |
| **Docker / Podman** (eval) | `BUILDER=docker ./scripts/build-container-images.sh` (needs FluxVM and GuestKit checked out as `../FluxVM` and `../guestkit`), then `make docker-up` and open `http://localhost:9095/app`. Needs a rootful engine, `/dev/kvm` and the `nbd` module. [Details](docs/DOCKER.md) |
| **Kubernetes** <a id="run-on-kubernetes"></a> | `./scripts/deploy k8s USER@HOST` for a k3s lab, or Helm from `charts/zyvor-fabric`. [Details](docs/deploy.md#run-on-kubernetes) · [Guide](docs/KUBERNETES.md) |
| **Operator only** | CRDs that drive an already-running fabricd, from [`operator/`](operator/) |

---

## Who it is for

| If you are… | Use it for | Start here |
|---|---|---|
| Building with AI agents | A sealed microVM per agent run, network rules the host sets, approvals you hold | [Merion](docs/merion/README.md) |
| Running a private cloud | VMs, networking, storage and security from one daemon | [Quickstart](#quickstart) |
| Running Kubernetes | VMs as `VirtualMachine` resources next to your pods | [Kubernetes](docs/KUBERNETES.md) |
| Managing a Mac fleet | Solvor, the native Mac client for Merion | [Solvor](integrations/macos-merion) |
| Wanting inference near your VMs | OpenAI-compatible endpoints on the same daemon (single-cluster Beta) | [AI Workloads](docs/ai-workloads.md) |

<a id="is-this-for-you"></a>

**Is this for you?** It fits API-first automation, single-host or small-cluster deployments, security-conscious teams, and private inference next to the VMs. It is not yet the right fit for large multi-host clusters with mature live migration, a deep libvirt-XML ecosystem, or first-class Windows guests. [The honest version](docs/why-fabric.md#is-this-for-you) and the [FAQ](docs/quick-reference/faq.md).

## How it fits together

![Fabric decides; FluxVM runs; GuestKit prepares](docs/ux/readme-how-it-works.jpg)

- <a id="architecture-fluxvm--guestkit"></a>**Architecture:** how Fabric composes FluxVM and GuestKit: [docs/architecture-fluxvm-guestkit.md](docs/architecture-fluxvm-guestkit.md)
- <a id="zyvor-platform-stack"></a>**Zyvor platform stack:** where Fabric sits among the Zyvor products: [docs/platform-stack.md](docs/platform-stack.md)

## Maturity

| Area | Status (from the repo's own docs) |
|---|---|
| VM lifecycle, networking, storage, security, CLI, console, operator, Terraform | Shipped; see [FEATURES.md](FEATURES.md) |
| Live migration | Disk-copy path GA; native FluxVM transport **preview**; full HA cutover **pre-GA** |
| AI Workloads | Single-cluster **Beta**; multi-site HA store stays **Preview**; **not GA** ([at a glance](docs/ai-workloads-at-a-glance.md)) |
| Merion (was Keep) | Evidence class `software-test`; Merion 0.2 hardware still gated; the Kubernetes chart is rendered and schema-checked but never installed in a cluster ([status](docs/merion/STATUS.md)) |
| Slack/Teams approvals, OpenTelemetry export, federation view, Android app | Merged. Tested against local fakes; not yet against a live Slack workspace, collector, second daemon or Android device |

---

## What's new

| | |
|---|---|
| **Fixes from clean-install testing** | `setup.sh` now installs what a clean server was missing and stops early with instructions when Node.js is too old. `fabricctl` reports refused `start`/`stop`/`restart`/`delete` as failures instead of success, and gains `fabricctl version`. Console create forms that always failed, and a Create VM wizard that submitted before review, are fixed |
| **Hardening** | Per-user and per-IP login lockout, security headers, consistent JSON API errors, oversized or alias-expanding YAML refused, and default Helm installs generate a random JWT secret instead of a public placeholder |
| **Timed and counted limits** | Auto-approve grants that expire (`ttl_minutes`), a write limit per session (`sequence.max_writes`), and model-call caps per run and per goal. All off by default. [Grants](docs/merion/design/auto-approve-changesets.md), [writes](docs/merion/design/sequence-policy.md), [budgets](docs/merion/design/model-budgets.md) |
| **MCP gateway** | Register tool servers; a cell reaches them only through the broker, which allows listed tools, rate limits, journals names (never arguments) and keeps approvals. [Design](docs/merion/design/mcp-gateway.md) |
| **Signed session recording** | A masked, ordered, Ed25519-signed replay bundle of what a session did; content is left out. [Design](docs/merion/design/session-recording.md) |
| **Delegated vs autonomous** | Every egress journal row says whether a person's own connection, a host credential or nothing was used. [Design](docs/merion/design/on-behalf-of.md) |
| **Run webhook** | One signed `run.finished` event per run, with no content. [Design](docs/merion/design/run-webhooks.md) |
| **Approve from Slack or Teams** | Requests arrive with the host-rendered preview and its digest. Buttons only when no phone signature is required. [Design](docs/merion/design/chatops-approvals.md) |
| **OpenTelemetry export** | Audit entries as OTLP logs, decided approvals as spans, one trace per session. [Design](docs/merion/design/otlp-export.md) |
| **One view across daemons** | Peer Fabric hosts, VMs and health in one console page. [Guide](docs/federation.md) |
| **Android approvals** | `merion-approval-v1` signed with a Keystore key behind biometrics. [README](integrations/android-merion/README.md) |
| **Phone-only approvals** | With signatures required, an unsigned, flipped or forged decision is refused (403) and the approval keeps waiting; a valid one works once. |
| **Speculative execution** | `POST /v1/sessions/{id}/speculate` holds file changes behind a `changeset` approval; a person's approve applies them on FluxVM. Auto-approve is off by default and a required phone signature always wins. [Design](docs/merion/design/auto-approve-changesets.md) |
| **Rename** | **Keep is now Merion**, end to end. [Verification](docs/merion/VERIFICATION.md#after-the-keep--merion-rename-2026-10-16) |

Every release, with the details: **[CHANGELOG.md](CHANGELOG.md)**.

## Documentation

| Topic | Doc |
|---|---|
| Every document, by area | [docs/index.md](docs/index.md) · [docs/documentation-map.md](docs/documentation-map.md) |
| Getting started and deploy | [docs/getting-started.md](docs/getting-started.md) · [docs/deploy.md](docs/deploy.md) · [QUICKSTART.md](QUICKSTART.md) |
| Positioning, overview and every feature | [docs/POSITIONING.md](docs/POSITIONING.md) · [docs/PRODUCT_OVERVIEW.md](docs/PRODUCT_OVERVIEW.md) · [FEATURES.md](FEATURES.md) |
| Architecture | [docs/architecture.md](docs/architecture.md) · [docs/architecture-fluxvm-guestkit.md](docs/architecture-fluxvm-guestkit.md) |
| REST API, OIDC/SSO and networking | [docs/api.md](docs/api.md) · [docs/oidc.md](docs/oidc.md) · [docs/networking.md](docs/networking.md) |
| AI Workloads (Beta) | [docs/ai-workloads.md](docs/ai-workloads.md) · [Tutorial 15](docs/tutorials/15-ai-workloads.md) |
| Merion | [docs/merion/README.md](docs/merion/README.md) · [docs/merion/at-a-glance.md](docs/merion/at-a-glance.md) |
| Tutorials and user manuals | [docs/tutorials/README.md](docs/tutorials/README.md) · [docs/user/README.md](docs/user/README.md) |

## Contributing

Source contributions are by arrangement with Zyvor AI Labs (sales@zyvor.dev). See **[CONTRIBUTING.md](CONTRIBUTING.md)** for the development setup, code style and PR process.

```bash
make build          # backend + web
make test           # Rust + web tests
make lint && make fmt
```

`docs/` and this README are authoritative; historical build summaries in the repo root are snapshots.

## Part of the Zyvor stack

| Product | Role next to Zyvor Fabric |
|---|---|
| **Zyvor Fabric** | Private cloud control plane: VMs, networking, storage, security, inference |
| **[FluxVM](https://github.com/zyvorai/zyvor-fluxvm)** | The VM engine Fabric is built on: makes what Fabric decides exist |
| **[GuestKit](https://github.com/zyvorai/zyvor-guestkit)** | Offline VM disk inspection, repair and customization; prepares the disk |
| **[hyper2kvm](https://github.com/zyvorai/zyvor-h2kvm)** | Multi-cloud VM migration, listed next to Fabric in the [platform stack](docs/platform-stack.md) |

→ [zyvor.dev](https://zyvor.dev)

## Support

A 30-day trial is available on request from sales@zyvor.dev (a paid evaluation Order at no charge); production and any other use needs a paid Order under the Zyvor Production Licence v2.0. If it helps you, you can donate any amount you like: <https://rzp.io/rzp/utwdYh3>. A donation is voluntary and supports development and maintenance. It is not a purchase: it buys no support, SLA, features, priority or license, and it is not tax-deductible (Zyvor AI Labs Private Limited is a company, not a charity). Zyvor Enterprise (supported releases, SLAs, a named contact and enterprise features) is separate: [sales@zyvor.dev](mailto:sales@zyvor.dev).

## License and support

Zyvor Fabric is **source-available** under the [Zyvor Production Licence v2.0](LICENSE) (SPDX: `LicenseRef-Zyvor-Production-2.0`). A 30-day trial is available on request from [sales@zyvor.dev](mailto:sales@zyvor.dev) (a paid evaluation Order at no charge); production and any other use needs a paid Order under the Zyvor Production Licence v2.0 ([zyvor.dev/buy](https://zyvor.dev/buy)). See [NOTICE](NOTICE).

**Price:** INR 67,999 per node per year incl. 18% GST in India; US$686 per node per year excl. tax elsewhere. Buy: [zyvor.dev/buy](https://zyvor.dev/buy). Orders of USD 5,000 or more and quotes are invoiced in USD through Skydo.

**Zyvor Enterprise** adds what production teams ask for: supported releases, deployment and upgrade guidance, priority incident triage, a named technical contact and 24x7 critical intake. Plans and terms: [docs/SUBSCRIPTION-MODEL.md](docs/SUBSCRIPTION-MODEL.md) · [Pricing](https://zyvor.dev/pricing?utm_source=github&utm_medium=fabric&utm_campaign=readme_license) · [sales@zyvor.dev](mailto:sales@zyvor.dev). Support is on the one Zyvor Support meter per worker node per year: Supported INR 59,999 in India / USD 600 elsewhere, Supported Plus INR 119,999 in India / USD 1,200 elsewhere. Prices: INR incl. 18% GST in India; US dollars excl. tax elsewhere. Buy / get a quote: [zyvor.dev/buy](https://zyvor.dev/buy).

Report vulnerabilities per [SECURITY.md](SECURITY.md).

---

<div align="center">

### Run your private cloud from one daemon

[![Book a demo](https://img.shields.io/badge/Book_a_demo-0071e3?style=for-the-badge)](https://zyvor.dev/schedule?utm_source=github&utm_medium=fabric&utm_campaign=readme_footer)
[![30-day PoC](https://img.shields.io/badge/Start_a_30--day_PoC-000000?style=for-the-badge)](https://zyvor.dev/poc?utm_source=github&utm_medium=fabric&utm_campaign=readme_footer)
[![Pricing](https://img.shields.io/badge/Pricing-1d1d1f?style=for-the-badge)](https://zyvor.dev/pricing?utm_source=github&utm_medium=fabric&utm_campaign=readme_footer)
[![Contact sales](https://img.shields.io/badge/Contact_sales-2997ff?style=for-the-badge)](mailto:sales@zyvor.dev?subject=Zyvor%20Fabric)
[![Star on GitHub](https://img.shields.io/github/stars/zyvorai/sentra?style=for-the-badge&logo=github&label=Star&color=2997ff)](https://github.com/zyvorai/sentra)

</div>
