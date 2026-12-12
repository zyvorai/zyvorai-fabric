# Naming and clone URL

Sentra is the product name (formerly Zyvor Fabric). Technical identifiers keep the `zyvor-fabricd` names so existing installs, config files and environment variables keep working.

| Item | Value |
|------|-------|
| Product | **Sentra** (formerly Zyvor Fabric) |
| GitHub | [zyvorai/sentra](https://github.com/zyvorai/sentra) (`zyvorai/zyvorai-fabric` and `zyvorai/fabric` redirect) |
| systemd unit | `zyvor-fabricd.service` |
| Binary | `zyvor-fabricd`, `fabricctl` (was `zyvorctl` before 0.3.0), `zyvor-fabricd-ctl` |
| Config | `/etc/zyvor-fabricd/zyvor-fabricd.toml` |
| State | `/var/lib/zyvor-fabricd/` |
| Env vars | `ZYVOR_FABRICD_*` |
| Terraform | `zyvorai/zyvor-fabricd` |
| API paths | `/api/*` |

```bash
git clone https://github.com/zyvorai/sentra.git
cd sentra
```

`scripts/deploy-remote.sh` rsyncs to `~/zyvor-fabric` by default. Override with `DEPLOY_DIR` if needed.

See also: [POSITIONING.md](POSITIONING.md), [ARCHITECTURE.md](../ARCHITECTURE.md).
