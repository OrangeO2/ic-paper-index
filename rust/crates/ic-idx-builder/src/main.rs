use ic_idx_builder::{build_from_repo, simulate_380k, write_indexes};
use std::path::PathBuf;

fn main() {
    if let Err(error) = run() {
        eprintln!("ic-idx-builder: {error}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    let mut root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(3)
        .unwrap()
        .to_path_buf();
    let mut out = root.join("_site/data/packs");
    let mut simulate = false;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--repo-root" => {
                i += 1;
                root = PathBuf::from(args.get(i).ok_or("missing --repo-root path")?);
            }
            "--out" => {
                i += 1;
                out = PathBuf::from(args.get(i).ok_or("missing --out path")?);
            }
            "--simulate-380k" => simulate = true,
            other => return Err(format!("unknown argument {other}").into()),
        }
        i += 1;
    }
    let rules = root.join("src_app/src/lib/searchRules.json");
    let mut index = build_from_repo(&root, &rules)?;
    if simulate {
        index = simulate_380k(index);
    }
    for (name, bytes, count) in write_indexes(&index, &out)? {
        println!("{} rows={} bytes={}", name, count, bytes);
    }
    Ok(())
}
