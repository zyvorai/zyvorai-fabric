# Naming

Sentra is the product name (formerly Zyvor Fabric). The daemon is **`sentrad`** (formerly `zyvor-fabricd`).

| Item | Name | Was |
|------|------|-----|
| Product | **Sentra** | Zyvor Fabric |
| GitHub | [zyvorai/sentra](https://github.com/zyvorai/sentra) (the old `zyvorai/zyvorai-fabric` and `zyvorai/fabric` redirect) | |
| Daemon | `sentrad` | `zyvor-fabricd` |
| Host agent | `sentrad-agent` | `zyvor-fabricd-agent` |
| Agent runtime | `sentra-agent-runtime` | `zyvor-fabric-agent-runtime` |
| Operator | `sentra-operator` | `zyvor-fabricd-operator` |
| CLI | `sentractl` | `fabricctl` |
| Diagnostics | `sentra-doctor` | `fabric-doctor` |
| Library crates | `sentra-storage`, `sentra-system`, `sentra-vm`, `sentra-sdk`, ... | `zyvor-fabric-*` |
| systemd unit | `sentrad.service` | `zyvor-fabricd.service` |
| Config and state | `/etc/sentrad/sentrad.toml`, `/var/lib/sentrad/` | `/etc/zyvor-fabricd/`, `/var/lib/zyvor-fabricd/` |
| Environment variables | `SENTRA_*` and `SENTRAD_*` | `ZYVOR_FABRIC_*` and `ZYVOR_FABRICD_*` |
| Metrics | `sentrad_*` | `zyvor_fabricd_*` |
| Helm chart | `charts/sentra` | `charts/zyvor-fabric` |
| Terraform provider | `zyvorai/sentrad` | `zyvorai/zyvor-fabricd` |
| npm SDK | `@zyvor/sentra-agent` | `@zyvor/fabric-agent` |

There is no migration from the old names: an install made before the rename needs its config, data directory, unit and dashboards moved by hand. The only thing carried over is environment variables. Each binary copies an old `ZYVOR_FABRICD_*` or `ZYVOR_FABRIC_*` variable to its new name at startup unless the new name is already set.

Release history in `CHANGELOG.md` and the old rename scripts keep the names that were current at the time.

```bash
git clone https://github.com/zyvorai/sentra.git
cd sentra
```

`scripts/deploy-remote.sh` rsyncs to `~/sentra` by default. Override with `DEPLOY_DIR` if needed.

See also: [POSITIONING.md](POSITIONING.md), [ARCHITECTURE.md](../ARCHITECTURE.md).
