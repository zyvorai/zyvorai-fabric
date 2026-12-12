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

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/social/sentra-share-card-dark.png">
  <img src="docs/social/sentra-share-card.png" alt="Sentra: agents propose, you approve. A run waiting for approval with the diff and Approve / Deny." width="100%">
</picture>

### Run AI agents on your own infrastructure.

**Sentra** launches coding agents in sealed sandboxes on your own Linux servers, records every step, and applies a change only after a person approves it. Credentials stay on the host. The VMs, networks and storage the agents run on are managed by the same daemon.

[**Get started**](#quickstart) · [**Documentation**](docs/index.md) · [**Merion, the agent runtime**](docs/merion/README.md) · [**Talk to Zyvor**](https://zyvor.dev)

</div>

---

## How it works

1. **Launch.** Pick a runtime (Claude, Codex or Gemini), a repository, a branch and a task. Sentra checks the brief and the egress and credential settings before anything starts.
2. **Run.** Each session gets its own FluxVM microVM. The host sets the network rules and injects credentials at the egress broker, so secrets never enter the sandbox.
3. **Watch.** Model calls, tool calls, egress, approvals and cost land on one timeline you can replay.
4. **Decide.** Anything the agent wants to change waits as a changeset. You review the diff and approve or deny. The agent cannot approve its own work.
5. **Improve.** Run an agent against known cases, compare versions, and cap spend with budgets.

<table>
<tr>
<td width="50%"><img src="docs/assets/sentra/overview-dark.png" alt="Overview: agents running, approvals waiting, success rate, and a prompt to start a task."><br><sub><b>Overview.</b> What is running, what needs you, what failed.</sub></td>
<td width="50%"><img src="docs/assets/sentra/approvals-light.png" alt="Approvals inbox with a pending change and Review, Deny and Approve buttons."><br><sub><b>Approvals.</b> The longest wait first, the diff one click away.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/sentra/runs-dark.png" alt="Runs list with status, cost and duration."><br><sub><b>Runs.</b> Every session with its timeline, cost and replay.</sub></td>
<td width="50%"><img src="docs/assets/sentra/evals-light.png" alt="Evals: an agent run against known cases with a score per version."><br><sub><b>Evals.</b> Known cases with checks, compared across versions.</sub></td>
</tr>
</table>

## What is in the console

| Area | What you do there |
|---|---|
| **Launch** | Brief a coding agent with a repo, branch, task, egress allowlist and budget |
| **Runs** | Watch live, replay, see cost per step, and compare two runs side by side |
| **[Agent insights](web/AGENT_INSIGHTS.md)** | Compare version performance, investigate failed sessions and estimate spend from priced model calls |
| **Approvals** | Review diffs, approve or deny, with an audit trail on every decision |
| **Goals and Conversations** | Give an agent an outcome, approve its plan, and read the chats people have had with agents |
| **Registry** | Agents and versions, each with its reach (sealed, scoped or wide) and per-version results; make any version live or roll back, held back by the eval gate when it regresses |
| **Tools, Triggers, Memory** | Tool servers and skills agents may use, what starts them (schedules, webhooks) and what they remember |
| **Evals** | Run an agent against known cases; flag regressions between versions |
| **Usage and budgets** | Spend per agent and model against the limits you set |
| **Governance** | Agent audit and infrastructure audit, access control, and which model endpoints agents may send text to (revocable) |
| **Infrastructure** | VMs, networks, storage, backups and monitoring: the platform underneath |

<p align="center">
  <img src="docs/assets/demos/merion-live-speculate.gif" alt="A real run: an agent proposes a file change, a person approves it, and only then is it applied in the guest. A second proposal is denied and the file stays." width="820">
</p>
<p align="center"><sub><b>An agent proposes. A person decides.</b> A real run on a shared lab host. Waits are trimmed; the printed times (75 s to speculate, 118 s to apply) are what that loaded host took, not a benchmark. <a href="docs/assets/demos/README.md">How these are made</a></sub></p>

## Built for review

- **Sealed by design.** A deny-all network policy set by the host, credentials that never enter the sandbox, and a counter that shows zero outbound connections. [What the evidence does and does not prove](docs/merion/STATUS.md).
- **Approve from anywhere.** Your phone signs each decision with a key that never leaves the device; Slack and Teams get the same request with the host-rendered preview. [Chat approvals](docs/merion/design/chatops-approvals.md) · [Android](integrations/android-merion/README.md)
- **See everything.** Every action is in a signed audit trail, exportable to any OpenTelemetry collector. [OpenTelemetry export](docs/merion/design/otlp-export.md)
- **Tools through a gateway.** Register MCP tool servers; a sandbox reaches them only through the broker, which allows listed tools, rate limits and journals names (never arguments). [MCP gateway](docs/merion/design/mcp-gateway.md)

## Infrastructure underneath

Agents need somewhere to run. Sentra includes the private cloud they run on: VM lifecycle, software-defined networking with a TC/eBPF dataplane, pluggable storage, security policy and OpenAI-compatible inference (Beta), from one Rust daemon, `zyvor-fabricd`. The CLI (`fabricctl`), the console, the Kubernetes operator and Terraform all use the same API.

![Sentra, Infrastructure overview](docs/assets/dashboard.png)

<p align="center"><sub>The Infrastructure section: fleet health, capacity and live VM metrics.</sub></p>

**Sentra decides what should exist. [FluxVM](https://github.com/zyvorai/zyvor-fluxvm) makes it exist. [GuestKit](https://github.com/zyvorai/zyvor-guestkit) prepares the disk.**

![Sentra decides; FluxVM runs; GuestKit prepares](docs/ux/readme-how-it-works.jpg)

[Network Fabric](docs/network-fabric-architecture.md) · [Security](SECURITY.md) · [Kubernetes](docs/KUBERNETES.md) · [AI Workloads](docs/ai-workloads-at-a-glance.md) · [Federation](docs/federation.md) · [Architecture](docs/architecture-fluxvm-guestkit.md)

---

## Get started

<a id="quick-start"></a>
<a id="quickstart"></a>

Requires a Linux server with KVM and systemd: Fedora, RHEL, Rocky, AlmaLinux, CentOS, Ubuntu or Debian. `setup.sh` installs the build packages (including `make`, a C/C++ compiler, libclang and the PAM and OpenSSL headers) and Rust. It does **not** upgrade Node.js: the web console needs **Node.js 22 or later**, and where the distribution ships an older one (Ubuntu 24.04 has 18) install it first.

```bash
# Ubuntu / Debian: Node.js 22 first, if `node -v` is older
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
#   Fedora / RHEL family: curl -fsSL https://rpm.nodesource.com/setup_22.x | sudo bash - && sudo dnf install -y nodejs

git clone https://github.com/zyvorai/sentra.git && cd sentra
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


### Deploy your way

| | |
|---|---|
| **Bare metal** <a id="bare-metal-systemd--easiest-path"></a> | `./scripts/ship USER@HOST` ships FluxVM and Sentra in one command. [Details](docs/deploy.md#bare-metal-systemd--easiest-path) |
| **Docker / Podman** (eval) | `BUILDER=docker ./scripts/build-container-images.sh` (needs FluxVM and GuestKit checked out as `../FluxVM` and `../guestkit`), then `make docker-up` and open `http://localhost:9095/app`. Needs a rootful engine, `/dev/kvm` and the `nbd` module. [Details](docs/DOCKER.md) |
| **Kubernetes** <a id="run-on-kubernetes"></a> | `./scripts/deploy k8s USER@HOST` for a k3s lab, or Helm from `charts/zyvor-fabric`. [Details](docs/deploy.md#run-on-kubernetes) · [Guide](docs/KUBERNETES.md) |
| **Operator only** | CRDs that drive an already-running fabricd, from [`operator/`](operator/) |

Real agent sessions also need FluxVM on the host, an agent template (see [Tutorial 11](docs/tutorials/11-agent-runtime-quickstart.md)) and a model API key, set on the host and never in the browser.

---

## Who it is for

| If you are… | Use it for | Start here |
|---|---|---|
| Building with AI agents | A sealed microVM per run, network rules the host sets, approvals you hold | [Merion](docs/merion/README.md) |
| Running a private cloud | VMs, networking, storage and security from one daemon | [Quickstart](#quickstart) |
| Running Kubernetes | VMs as `VirtualMachine` resources next to your pods | [Kubernetes](docs/KUBERNETES.md) |
| Managing a Mac fleet | Solvor, the native Mac client for Merion | [Solvor](integrations/macos-merion) |
| Wanting inference near your VMs | OpenAI-compatible endpoints on the same daemon (single-cluster Beta) | [AI Workloads](docs/ai-workloads.md) |

**Is this for you?** It fits API-first automation, single-host or small-cluster deployments, security-conscious teams, and private inference next to the VMs. It is not yet the right fit for large multi-host clusters with mature live migration, a deep libvirt-XML ecosystem, or first-class Windows guests. [The honest version](docs/why-fabric.md#is-this-for-you) and the [FAQ](docs/quick-reference/faq.md).

## Maturity

| Area | Status (from the repo's own docs) |
|---|---|
| VM lifecycle, networking, storage, security, CLI, console, operator, Terraform | Shipped; see [FEATURES.md](FEATURES.md) |
| Live migration | Disk-copy path GA; native FluxVM transport **preview**; full HA cutover **pre-GA** |
| AI Workloads | Single-cluster **Beta**; multi-site HA store stays **Preview**; **not GA** ([at a glance](docs/ai-workloads-at-a-glance.md)) |
| Merion (was Keep) | Evidence class `software-test`; Merion 0.2 hardware still gated; the Kubernetes chart is rendered and schema-checked but never installed in a cluster ([status](docs/merion/STATUS.md)) |
| Slack/Teams approvals, OpenTelemetry export, federation view, Android app | Merged. Tested against local fakes; not yet against a live Slack workspace, collector, second daemon or Android device |
| Sentra console (agent pages) | New. Runs, approvals, registry, evals and the launcher are tested against a mock backend and a live runtime; real coding-agent sessions need a model key and have not been exercised end to end |

Every release, with the details: **[CHANGELOG.md](CHANGELOG.md)**.

## Documentation

| Topic | Doc |
|---|---|
| Every document, by area | [docs/index.md](docs/index.md) · [docs/documentation-map.md](docs/documentation-map.md) |
| Getting started and deploy | [docs/getting-started.md](docs/getting-started.md) · [docs/deploy.md](docs/deploy.md) · [QUICKSTART.md](QUICKSTART.md) |
| Agents and Merion | [docs/merion/README.md](docs/merion/README.md) · [Tutorial 11](docs/tutorials/11-agent-runtime-quickstart.md) · [agent-runtime](agent-runtime/README.md) |
| Positioning, overview and every feature | [docs/POSITIONING.md](docs/POSITIONING.md) · [docs/PRODUCT_OVERVIEW.md](docs/PRODUCT_OVERVIEW.md) · [FEATURES.md](FEATURES.md) |
| Architecture | [docs/architecture.md](docs/architecture.md) · [docs/architecture-fluxvm-guestkit.md](docs/architecture-fluxvm-guestkit.md) |
| REST API, OIDC/SSO and networking | [docs/api.md](docs/api.md) · [docs/oidc.md](docs/oidc.md) · [docs/networking.md](docs/networking.md) |
| Tutorials and user manuals | [docs/tutorials/README.md](docs/tutorials/README.md) · [docs/user/README.md](docs/user/README.md) |

> **Naming:** the product is **Sentra** (formerly Sentra). The daemon, unit, binaries and paths keep the `zyvor-fabricd` names. See [docs/NAMING.md](docs/NAMING.md).

## Contributing

Source contributions are by arrangement with Zyvor AI Labs (sales@zyvor.dev). See **[CONTRIBUTING.md](CONTRIBUTING.md)** for the development setup, code style and PR process.

```bash
make build          # backend + web
make test           # Rust + web tests
make lint && make fmt
```

`docs/` and this README are authoritative; historical build summaries in the repo root are snapshots.

## Part of the Zyvor stack

| Product | Role next to Sentra |
|---|---|
| **Sentra** | Agent control plane and the private cloud under it |
| **[FluxVM](https://github.com/zyvorai/zyvor-fluxvm)** | The VM engine: makes what Sentra decides exist |
| **[GuestKit](https://github.com/zyvorai/zyvor-guestkit)** | Offline VM disk inspection, repair and customization |
| **[hyper2kvm](https://github.com/zyvorai/zyvor-h2kvm)** | Multi-cloud VM migration, listed in the [platform stack](docs/platform-stack.md) |

→ [zyvor.dev](https://zyvor.dev)

## Support

A 30-day trial is available on request from sales@zyvor.dev (a paid evaluation Order at no charge); production and any other use needs a paid Order under the Zyvor Production Licence v2.0. If it helps you, you can donate any amount you like: <https://rzp.io/rzp/utwdYh3>. A donation is voluntary and supports development and maintenance. It is not a purchase: it buys no support, SLA, features, priority or license, and it is not tax-deductible (Zyvor AI Labs Private Limited is a company, not a charity). Zyvor Enterprise (supported releases, SLAs, a named contact and enterprise features) is separate: [sales@zyvor.dev](mailto:sales@zyvor.dev).

## License and support

Sentra is **source-available** under the [Zyvor Production Licence v2.0](LICENSE) (SPDX: `LicenseRef-Zyvor-Production-2.0`). A 30-day trial is available on request from [sales@zyvor.dev](mailto:sales@zyvor.dev) (a paid evaluation Order at no charge); production and any other use needs a paid Order under the Zyvor Production Licence v2.0 ([zyvor.dev/buy](https://zyvor.dev/buy)). See [NOTICE](NOTICE).

**Price:** INR 67,999 per node per year incl. 18% GST in India; US$686 per node per year excl. tax elsewhere. Buy: [zyvor.dev/buy](https://zyvor.dev/buy). Orders of USD 5,000 or more and quotes are invoiced in USD through Skydo.

**Zyvor Enterprise** adds what production teams ask for: supported releases, deployment and upgrade guidance, priority incident triage, a named technical contact and 24x7 critical intake. Plans and terms: [docs/SUBSCRIPTION-MODEL.md](docs/SUBSCRIPTION-MODEL.md) · [Pricing](https://zyvor.dev/pricing?utm_source=github&utm_medium=fabric&utm_campaign=readme_license) · [sales@zyvor.dev](mailto:sales@zyvor.dev). Support is on the one Zyvor Support meter per worker node per year: Supported INR 59,999 in India / USD 600 elsewhere, Supported Plus INR 119,999 in India / USD 1,200 elsewhere. Prices: INR incl. 18% GST in India; US dollars excl. tax elsewhere. Buy / get a quote: [zyvor.dev/buy](https://zyvor.dev/buy).

Report vulnerabilities per [SECURITY.md](SECURITY.md).

---

<div align="center">

### Run AI agents on your own infrastructure

[![Book a demo](https://img.shields.io/badge/Book_a_demo-0071e3?style=for-the-badge)](https://zyvor.dev/schedule?utm_source=github&utm_medium=fabric&utm_campaign=readme_footer)
[![30-day PoC](https://img.shields.io/badge/Start_a_30--day_PoC-000000?style=for-the-badge)](https://zyvor.dev/poc?utm_source=github&utm_medium=fabric&utm_campaign=readme_footer)
[![Pricing](https://img.shields.io/badge/Pricing-1d1d1f?style=for-the-badge)](https://zyvor.dev/pricing?utm_source=github&utm_medium=fabric&utm_campaign=readme_footer)
[![Contact sales](https://img.shields.io/badge/Contact_sales-2997ff?style=for-the-badge)](mailto:sales@zyvor.dev?subject=Sentra)
[![Star on GitHub](https://img.shields.io/github/stars/zyvorai/sentra?style=for-the-badge&logo=github&label=Star&color=2997ff)](https://github.com/zyvorai/sentra)

</div>
