// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

use anyhow::Result;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloudInitConfig {
    pub instance_id: String,
    pub hostname: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user_data: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta_data: Option<MetaData>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub network_config: Option<NetworkConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetaData {
    pub instance_id: String,
    pub hostname: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub public_keys: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkConfig {
    pub version: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ethernets: Option<serde_yaml::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserData {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub users: Option<Vec<User>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ssh_authorized_keys: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub packages: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runcmd: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct User {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sudo: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shell: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ssh_authorized_keys: Option<Vec<String>>,
}

/// Longest instance id (or scope) accepted as a directory name.
pub const MAX_INSTANCE_ID_LEN: usize = 128;

/// Files `generate` writes into an instance directory.
const GENERATED_FILES: [&str; 4] = ["meta-data", "user-data", "network-config", "cloud-init.iso"];

/// Accepts an identifier that is safe to use as a single directory name: 1 to
/// [`MAX_INSTANCE_ID_LEN`] ASCII letters, digits, `.`, `_` or `-`, starting
/// with a letter or digit and without `..`.
pub fn validate_instance_id(id: &str) -> Result<()> {
    let starts_ok = id.starts_with(|c: char| c.is_ascii_alphanumeric());
    let chars_ok = id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if !starts_ok || !chars_ok || id.contains("..") || id.len() > MAX_INSTANCE_ID_LEN {
        anyhow::bail!(
            "instance id must be 1-{MAX_INSTANCE_ID_LEN} characters from [A-Za-z0-9._-], \
             start with a letter or digit and not contain '..'"
        );
    }
    Ok(())
}

/// Creates `parent/name` if needed and returns it, refusing anything that is
/// not a real directory directly inside `parent` (a symlink, a file).
fn child_dir(parent: &Path, name: &str) -> Result<PathBuf> {
    validate_instance_id(name)?;
    let dir = parent.join(name);
    match fs::create_dir(&dir) {
        Ok(()) => {}
        Err(e) if e.kind() == ErrorKind::AlreadyExists => {}
        Err(e) => return Err(e.into()),
    }
    if !fs::symlink_metadata(&dir)?.is_dir()
        || dir.canonicalize()?.parent() != Some(parent.canonicalize()?.as_path())
    {
        anyhow::bail!("refusing to use '{name}': not a directory inside the output directory");
    }
    Ok(dir)
}

/// Removes whatever is at `path` (a symlink itself, not its target).
fn remove_if_present(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.into()),
    }
}

/// Writes a new file at `path`, never through an existing link.
fn write_new(path: &Path, contents: &[u8]) -> Result<()> {
    remove_if_present(path)?;
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?
        .write_all(contents)?;
    Ok(())
}

pub struct CloudInitGenerator {
    output_dir: PathBuf,
}

impl CloudInitGenerator {
    pub fn new<P: AsRef<Path>>(output_dir: P) -> Result<Self> {
        let output_dir = output_dir.as_ref().to_path_buf();
        fs::create_dir_all(&output_dir)?;
        Ok(Self { output_dir })
    }

    /// A generator confined to the subdirectory `scope` (for example a VM
    /// name), so that equal instance ids of different scopes never share files.
    pub fn scoped(&self, scope: &str) -> Result<Self> {
        Ok(Self {
            output_dir: child_dir(&self.output_dir, scope)?,
        })
    }

    pub fn generate(&self, config: &CloudInitConfig) -> Result<PathBuf> {
        let vm_dir = child_dir(&self.output_dir, &config.instance_id)?;
        for name in GENERATED_FILES {
            // `user-data` and `network-config` are optional: keep an earlier
            // regular file, but never leave a link for the ISO tool to follow.
            let path = vm_dir.join(name);
            if fs::symlink_metadata(&path).is_ok_and(|m| !m.is_file()) {
                remove_if_present(&path)?;
            }
        }

        // Write meta-data
        if let Some(meta) = &config.meta_data {
            let meta_data = serde_yaml::to_string(meta)?;
            write_new(&vm_dir.join("meta-data"), meta_data.as_bytes())?;
        } else {
            // Default meta-data
            let meta = MetaData {
                instance_id: config.instance_id.clone(),
                hostname: config.hostname.clone(),
                public_keys: None,
            };
            let meta_data = serde_yaml::to_string(&meta)?;
            write_new(&vm_dir.join("meta-data"), meta_data.as_bytes())?;
        }

        // Write user-data
        if let Some(user_data) = &config.user_data {
            write_new(
                &vm_dir.join("user-data"),
                format!("#cloud-config\n{}", user_data).as_bytes(),
            )?;
        }

        // Write network-config
        if let Some(network) = &config.network_config {
            let network_data = serde_yaml::to_string(network)?;
            write_new(&vm_dir.join("network-config"), network_data.as_bytes())?;
        }

        // Generate ISO image (NoCloud datasource)
        self.generate_iso(&vm_dir)?;

        Ok(vm_dir.join("cloud-init.iso"))
    }

    fn generate_iso(&self, vm_dir: &Path) -> Result<()> {
        use std::process::Command;

        let iso_path = vm_dir.join("cloud-init.iso");
        remove_if_present(&iso_path)?;

        // Use genisoimage or mkisofs to create ISO
        let output = Command::new("genisoimage")
            .arg("-output")
            .arg(&iso_path)
            .arg("-volid")
            .arg("cidata")
            .arg("-joliet")
            .arg("-rock")
            .arg(vm_dir)
            .output();

        match output {
            Ok(out) if out.status.success() => Ok(()),
            Ok(out) => {
                let stderr = String::from_utf8_lossy(&out.stderr);
                Err(anyhow::anyhow!("Failed to generate ISO: {}", stderr))
            }
            Err(_) => {
                // Fallback to mkisofs
                let output = Command::new("mkisofs")
                    .arg("-output")
                    .arg(&iso_path)
                    .arg("-volid")
                    .arg("cidata")
                    .arg("-joliet")
                    .arg("-rock")
                    .arg(vm_dir)
                    .output()?;

                if output.status.success() {
                    Ok(())
                } else {
                    let stderr = String::from_utf8_lossy(&output.stderr);
                    Err(anyhow::anyhow!("Failed to generate ISO: {}", stderr))
                }
            }
        }
    }
}

/// `agent_url` is the guest-reachable URL for zyvor-fabricd's own
/// `/vendor/zyvor-guest-agent` route (see server.rs) -- there's no distro
/// package for GuestKit's in-guest agent (unlike qemu-guest-agent), so
/// installing it means curling the binary from somewhere. Pass `None` to
/// skip agent installation entirely rather than reference a package that
/// doesn't exist.
pub fn create_default_user_data(
    username: &str,
    ssh_key: Option<&str>,
    agent_url: Option<&str>,
) -> String {
    let user_data = UserData {
        users: Some(vec![User {
            name: username.to_string(),
            sudo: Some("ALL=(ALL) NOPASSWD:ALL".to_string()),
            shell: Some("/bin/bash".to_string()),
            ssh_authorized_keys: ssh_key.map(|key| vec![key.to_string()]),
        }]),
        ssh_authorized_keys: ssh_key.map(|key| vec![key.to_string()]),
        packages: None,
        runcmd: agent_url.map(|url| {
            vec![
                format!("curl -fsSL {url} -o /usr/local/bin/zyvor-guest-agent"),
                "chmod +x /usr/local/bin/zyvor-guest-agent".to_string(),
            ]
        }),
    };

    serde_yaml::to_string(&user_data).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    /// A fresh empty directory, removed on drop.
    struct Scratch(PathBuf);

    impl Scratch {
        fn new(label: &str) -> Self {
            let dir = std::env::temp_dir()
                .join(format!("cloud-init-test-{label}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn config(instance_id: &str) -> CloudInitConfig {
        CloudInitConfig {
            instance_id: instance_id.to_string(),
            hostname: "h".to_string(),
            user_data: Some("packages: [curl]\n".to_string()),
            meta_data: None,
            network_config: None,
        }
    }

    #[test]
    fn refuses_identifiers_that_are_not_a_plain_name() {
        let scratch = Scratch::new("ids");
        let out = scratch.0.join("out");
        let generator = CloudInitGenerator::new(&out).unwrap();
        let absolute = scratch.0.join("absolute").display().to_string();
        let too_long = "a".repeat(MAX_INSTANCE_ID_LEN + 1);
        for id in [
            absolute.as_str(),
            "../escaped",
            "a/../../escaped",
            "a/b",
            "a\\b",
            "",
            ".",
            "..",
            ".hidden",
            "-flag",
            "a..b",
            "a b",
            "a\0b",
            too_long.as_str(),
        ] {
            assert!(generator.generate(&config(id)).is_err(), "{id:?} accepted");
            assert!(generator.scoped(id).is_err(), "scope {id:?} accepted");
        }
        assert!(!scratch.0.join("absolute").exists());
        assert!(!scratch.0.join("escaped").exists());
        assert!(!out.join("meta-data").exists());
        assert_eq!(fs::read_dir(&out).unwrap().count(), 0);
    }

    #[test]
    fn accepts_ordinary_identifiers() {
        for id in ["web-1", "i-0123abc", "vm_1.example", "9"] {
            assert!(validate_instance_id(id).is_ok(), "{id:?}");
        }
    }

    #[test]
    fn refuses_an_instance_directory_that_is_a_symlink() {
        let scratch = Scratch::new("dirlink");
        let out = scratch.0.join("out");
        let outside = scratch.0.join("outside");
        fs::create_dir_all(&outside).unwrap();
        let generator = CloudInitGenerator::new(&out).unwrap();
        symlink(&outside, out.join("vm")).unwrap();
        assert!(generator.generate(&config("vm")).is_err());
        assert!(generator.scoped("vm").is_err());
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 0);
    }

    #[test]
    fn does_not_write_through_symlinked_files() {
        let scratch = Scratch::new("filelink");
        let out = scratch.0.join("out");
        let victim = scratch.0.join("victim");
        let generator = CloudInitGenerator::new(&out).unwrap();
        fs::create_dir_all(out.join("vm")).unwrap();
        for name in GENERATED_FILES {
            fs::write(&victim, "untouched").unwrap();
            let link = out.join("vm").join(name);
            let _ = fs::remove_file(&link);
            symlink(&victim, &link).unwrap();
            // May fail where no ISO tool is installed; the victim must survive either way.
            let _ = generator.generate(&config("vm"));
            assert_eq!(fs::read_to_string(&victim).unwrap(), "untouched", "{name}");
        }
    }
}
