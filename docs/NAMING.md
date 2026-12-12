# Naming

Sentra is the product name (formerly Zyvor Fabric). The daemon is **`sentrad`** (formerly `zyvor-fabricd`).

| Item | Name | Was |
|------|------|-----|
| Product | **Sentra** | Zyvor Fabric |
| GitHub | [zyvorai/sentra](https://github.com/zyvorai/sentra) (the old `zyvorai/zyvorai-fabric` and `zyvorai/fabric` redirect) | |
| Daemon | `sentrad` (crate and binary) | `zyvor-fabricd` |
| Host agent | `sentrad-agent` | `zyvor-fabricd-agent` |
| Agent runtime | `sentra-agent-runtime` | `zyvor-fabric-agent-runtime` |
| Operator | `sentra-operator` | `zyvor-fabricd-operator` |
| CLI | `sentractl` | `fabricctl` |
| Diagnostics | `sentra-doctor` | `fabric-doctor` |
| Library crates | `sentra-storage`, `sentra-system`, `sentra-vm`, `sentra-sdk`, ... | `zyvor-fabric-*` |
| Environment variables | `SENTRA_*` and `SENTRAD_*` | `ZYVOR_FABRIC_*` and `ZYVOR_FABRICD_*` |

## Old environment variables still work

Each binary copies an old `ZYVOR_FABRICD_*` or `ZYVOR_FABRIC_*` variable to its new name at startup unless the new name is already set. An existing service file or env file does not need editing. New files should use the new names.

## Identifiers that keep their old names

These are stored on disk, on the network or in someone else's configuration, so renaming them would break a running install. They will move only with a migration.

| Identifier | Why it stays |
|------------|--------------|
| `/etc/zyvor-fabricd/`, `/var/lib/zyvor-fabricd/`, `/usr/share/zyvor-fabricd/` and the config file names (`zyvor-fabricd.toml`, `zyvor-fabricd.env`) | Existing installs keep their data and config where it is |
| Prometheus metrics `zyvor_fabricd_*` | Dashboards and alerts query them |
| nftables table and chain names (`zyvor-fabricd`, `zyvor-fabricd_*`), networkd files (`50-zyvor-fabricd-*`), the DNS suffixes `.zyvor-fabricd.local` and `.zyvor-fabricd.io`, the leader key `/zyvor-fabricd/leader` | Rules and records already on hosts |
| PAM service `zyvor-fabricd`, Kubernetes field manager, TOTP and JWT issuer strings, license `product_id` `zyvor-fabric`, FluxVM `orchestrationOwner` | Part of stored state or an agreement with another system |
| Browser storage keys (`zyvor-fabricd-theme`, `zyvor-fabricd-pinned-pages`, `zyvor-fabricd-recent-pages`, `zyvor-fabric-saved-login`) | Renaming would reset every user's saved preferences |
| Terraform provider `zyvorai/zyvor-fabricd`, Ansible module `zyvor_fabric_vm`, Python package `fabricctl`, npm package `@zyvor/fabric-agent` | Published interfaces that users' code refers to |
| Helm chart `charts/zyvor-fabric` | Release names and values files refer to it |

Release history in `CHANGELOG.md` and the old rename scripts keep the names that were current at the time.

```bash
git clone https://github.com/zyvorai/sentra.git
cd sentra
```

`scripts/deploy-remote.sh` rsyncs to `~/zyvor-fabric` by default. Override with `DEPLOY_DIR` if needed.

See also: [POSITIONING.md](POSITIONING.md), [ARCHITECTURE.md](../ARCHITECTURE.md).
