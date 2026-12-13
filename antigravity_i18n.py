#!/usr/bin/env python3
"""
Antigravity 2.x Desktop UI Localization Patcher (Windows / Electron)
Zero-dependency pure-Python ASAR surgical patcher with backup, restore, hot-reload dictionary,
native menu localization, and missing-string capture workflow.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Dict, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
HOOKS_DIR = SCRIPT_DIR / "hooks"
DICT_SOURCE = SCRIPT_DIR / "dict" / "dictionary.zh-CN.json"
USER_DATA_DIR = Path.home() / ".gemini" / "antigravity-i18n"

MAIN_MARKER_START = "/* __ANTIGRAVITY_I18N_MAIN_START__ */"
MAIN_MARKER_END = "/* __ANTIGRAVITY_I18N_MAIN_END__ */"
PRELOAD_MARKER_START = "/* __ANTIGRAVITY_I18N_PRELOAD_START__ */"
PRELOAD_MARKER_END = "/* __ANTIGRAVITY_I18N_PRELOAD_END__ */"

BLOCK_SIZE = 4 * 1024 * 1024


def compute_integrity(data: bytes) -> dict:
    full_hash = hashlib.sha256(data).hexdigest()
    blocks = []
    if len(data) == 0:
        blocks.append(hashlib.sha256(b"").hexdigest())
    else:
        for start in range(0, len(data), BLOCK_SIZE):
            blocks.append(hashlib.sha256(data[start : start + BLOCK_SIZE]).hexdigest())
    return {
        "algorithm": "SHA256",
        "hash": full_hash,
        "blockSize": BLOCK_SIZE,
        "blocks": blocks,
    }


def read_asar_header(asar_path: Path) -> Tuple[dict, int]:
    with asar_path.open("rb") as f:
        prefix = f.read(16)
        if len(prefix) != 16:
            raise ValueError(f"Invalid ASAR archive (too short): {asar_path}")
        _, header_size, _, json_len = struct.unpack("<IIII", prefix)
        raw_json = f.read(json_len)
        header = json.loads(raw_json.decode("utf-8"))
        data_offset = 8 + header_size
        return header, data_offset


def read_asar_member(asar_path: Path, header: dict, data_offset: int, rel_path: str) -> bytes:
    node = header
    for part in rel_path.split("/"):
        node = node["files"][part]
    if node.get("unpacked"):
        raise ValueError(f"Member {rel_path} is unpacked, not inside ASAR")
    with asar_path.open("rb") as f:
        f.seek(data_offset + int(node["offset"]))
        return f.read(int(node["size"]))


def rewrite_asar_surgical(src_asar: Path, dst_asar: Path, replacements: Dict[str, bytes]) -> None:
    """
    Surgically rewrites an ASAR archive, replacing only the specified packed files while
    preserving all other files, unpacked entries, executable flags, and SHA-256 integrity hashes.
    """
    header, src_data_offset = read_asar_header(src_asar)
    new_header = copy.deepcopy(header)

    # Collect ordered write plan: list of (rel_path, src_offset_or_none, size_or_bytes)
    write_plan = []
    current_offset = 0

    def walk(node: dict, prefix: str = "") -> None:
        nonlocal current_offset
        files = node.get("files", {})
        for name, entry in files.items():
            rel = f"{prefix}/{name}" if prefix else name
            if "files" in entry:
                walk(entry, rel)
                continue
            if entry.get("unpacked"):
                # Keep unpacked metadata 100% intact
                continue
            if "link" in entry:
                continue

            if rel in replacements:
                new_bytes = replacements[rel]
                entry["size"] = len(new_bytes)
                entry["offset"] = str(current_offset)
                if "integrity" in entry:
                    entry["integrity"] = compute_integrity(new_bytes)
                write_plan.append(("bytes", new_bytes))
                current_offset += len(new_bytes)
            else:
                old_offset = int(entry["offset"])
                old_size = int(entry["size"])
                entry["offset"] = str(current_offset)
                write_plan.append(("copy", (src_data_offset + old_offset, old_size)))
                current_offset += old_size

    walk(new_header)

    json_bytes = json.dumps(new_header, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    pad_len = (4 - (len(json_bytes) % 4)) % 4
    padded_json = json_bytes + (b"\x00" * pad_len)
    prefix = struct.pack(
        "<IIII",
        4,
        8 + len(padded_json),
        4 + len(padded_json),
        len(json_bytes),
    )

    with src_asar.open("rb") as src_f, dst_asar.open("wb") as dst_f:
        dst_f.write(prefix)
        dst_f.write(padded_json)
        for kind, payload in write_plan:
            if kind == "bytes":
                dst_f.write(payload)
            else:
                abs_offset, length = payload
                src_f.seek(abs_offset)
                remaining = length
                while remaining > 0:
                    chunk = src_f.read(min(remaining, 1024 * 1024))
                    if not chunk:
                        raise IOError("Unexpected EOF while copying ASAR data")
                    dst_f.write(chunk)
                    remaining -= len(chunk)


def strip_block(text: str, start_marker: str, end_marker: str) -> str:
    pattern = re.compile(
        r"\r?\n?" + re.escape(start_marker) + r"[\s\S]*?" + re.escape(end_marker) + r"\r?\n?",
        re.MULTILINE,
    )
    return pattern.sub("\n", text)


def inject_main(main_js: str, hook_code: str) -> str:
    cleaned = strip_block(main_js, MAIN_MARKER_START, MAIN_MARKER_END)
    strict_match = re.match(r'^(\s*["\']use strict["\'];\s*\r?\n)', cleaned)
    if strict_match:
        prefix = strict_match.group(1)
        rest = cleaned[len(prefix) :]
        return prefix + hook_code.strip() + "\n" + rest
    return hook_code.strip() + "\n" + cleaned


def inject_preload(preload_js: str, hook_code: str) -> str:
    cleaned = strip_block(preload_js, PRELOAD_MARKER_START, PRELOAD_MARKER_END).rstrip()
    return cleaned + "\n\n" + hook_code.strip() + "\n"


def detect_antigravity_dir(explicit: Optional[str] = None) -> Path:
    if explicit:
        p = Path(explicit).expanduser().resolve()
        if (p / "resources" / "app.asar").is_file():
            return p
        raise FileNotFoundError(f"指定的目录不是有效的 Antigravity 安装目录: {p}")

    candidates = []
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        candidates.append(Path(local_app_data) / "Programs" / "Antigravity")
        candidates.append(Path(local_app_data) / "Antigravity")
    program_files = os.environ.get("ProgramFiles")
    if program_files:
        candidates.append(Path(program_files) / "Antigravity")

    for c in candidates:
        if (c / "resources" / "app.asar").is_file():
            return c
    raise FileNotFoundError(
        "未自动找到 Antigravity 安装目录，请使用 --app-dir 指定包含 resources/app.asar 的安装路径。"
    )


def get_app_version(asar_path: Path) -> str:
    try:
        header, offset = read_asar_header(asar_path)
        pkg = json.loads(read_asar_member(asar_path, header, offset, "package.json").decode("utf-8"))
        return str(pkg.get("version", "unknown"))
    except Exception:
        return "unknown"


def is_asar_patched(asar_path: Path) -> Tuple[bool, bool]:
    header, offset = read_asar_header(asar_path)
    main_js = read_asar_member(asar_path, header, offset, "dist/main.js").decode("utf-8", errors="replace")
    preload_js = read_asar_member(asar_path, header, offset, "dist/preload.js").decode("utf-8", errors="replace")
    return (MAIN_MARKER_START in main_js), (PRELOAD_MARKER_START in preload_js)


def is_antigravity_running() -> bool:
    if sys.platform != "win32":
        return False
    try:
        out = subprocess.check_output(
            ["tasklist", "/FI", "IMAGENAME eq Antigravity.exe", "/NH"],
            text=True,
            stderr=subprocess.DEVNULL,
        )
        return "Antigravity.exe" in out
    except Exception:
        return False


def kill_antigravity() -> None:
    if sys.platform != "win32":
        return
    subprocess.run(
        ["taskkill", "/F", "/IM", "Antigravity.exe"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    for _ in range(20):
        if not is_antigravity_running():
            return
        time.sleep(0.25)


def sync_user_data_files(overwrite_dict: bool = True) -> None:
    USER_DATA_DIR.mkdir(parents=True, exist_ok=True)
    dst_dict = USER_DATA_DIR / "dictionary.json"
    if overwrite_dict or not dst_dict.exists():
        shutil.copy2(DICT_SOURCE, dst_dict)

    cfg_path = USER_DATA_DIR / "config.json"
    if not cfg_path.exists():
        cfg = {
            "enabled": True,
            "locale": "zh-CN",
            "captureUntranslated": False,
            "translateMenus": True,
            "showToasts": True,
        }
        cfg_path.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    custom_path = USER_DATA_DIR / "custom.json"
    if not custom_path.exists():
        custom = {
            "_comment": "在此添加或覆盖自定义界面翻译；保存后在 Antigravity 内即时热生效，升级不会覆盖本文件。",
            "exact": {},
            "patterns": [],
            "ignore": [],
        }
        custom_path.write_text(json.dumps(custom, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def cmd_install(args: argparse.Namespace) -> int:
    sync_user_data_files(overwrite_dict=True)

    if args.target_asar:
        asar_path = Path(args.target_asar).resolve()
        backup_path = asar_path.with_suffix(".asar.i18n.bak")
        meta_path = asar_path.with_suffix(".asar.i18n.meta.json")
    else:
        app_dir = detect_antigravity_dir(args.app_dir)
        asar_path = app_dir / "resources" / "app.asar"
        backup_path = app_dir / "resources" / "app.asar.i18n.bak"
        meta_path = app_dir / "resources" / "app.asar.i18n.meta.json"

        if is_antigravity_running():
            if args.kill:
                print("[*] 正在关闭正在运行的 Antigravity...")
                kill_antigravity()
            else:
                print("[!] 检测到 Antigravity.exe 正在运行，app.asar 文件处于占用状态。")
                print("    请先完全退出 Antigravity（包括系统托盘图标），然后再运行本脚本；")
                print("    或附加参数 --kill 自动关闭后打补丁。")
                return 2

    if not asar_path.is_file():
        print(f"[!] 未找到 app.asar: {asar_path}")
        return 1

    app_version = get_app_version(asar_path)
    main_patched, preload_patched = is_asar_patched(asar_path)
    already_patched = main_patched or preload_patched

    # Preserve pristine backup; refresh backup automatically if Antigravity updated to a new unpatched version
    if not already_patched:
        shutil.copy2(asar_path, backup_path)
        meta_path.write_text(
            json.dumps(
                {"version": app_version, "backedUpAt": time.strftime("%Y-%m-%d %H:%M:%S")},
                ensure_ascii=False,
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )
        print(f"[+] 已备份原始 app.asar (v{app_version}) -> {backup_path}")
    elif not backup_path.exists():
        print("[!] 警告：当前 app.asar 已打过补丁且未找到备份文件，将以原地幂等更新方式刷新钩子。")

    main_hook = (HOOKS_DIR / "i18n_main.js").read_text(encoding="utf-8")
    preload_hook = (HOOKS_DIR / "i18n_preload.js").read_text(encoding="utf-8")

    header, offset = read_asar_header(asar_path)
    orig_main = read_asar_member(asar_path, header, offset, "dist/main.js").decode("utf-8")
    orig_preload = read_asar_member(asar_path, header, offset, "dist/preload.js").decode("utf-8")

    new_main = inject_main(orig_main, main_hook).encode("utf-8")
    new_preload = inject_preload(orig_preload, preload_hook).encode("utf-8")

    with tempfile.NamedTemporaryFile(dir=asar_path.parent, prefix="app.asar.tmp.", delete=False) as tf:
        tmp_path = Path(tf.name)

    try:
        rewrite_asar_surgical(
            asar_path,
            tmp_path,
            {
                "dist/main.js": new_main,
                "dist/preload.js": new_preload,
            },
        )
        # Sanity verify the rewritten ASAR before replacing
        v_main, v_preload = is_asar_patched(tmp_path)
        if not (v_main and v_preload):
            raise RuntimeError("ASAR verification failed after rewrite")
        os.replace(tmp_path, asar_path)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise

    print(f"[+] 成功为 Antigravity v{app_version} 安装中文界面补丁！")
    print(f"    词典与配置目录: {USER_DATA_DIR}")
    print("    快捷键:")
    print("      Ctrl + Alt + L         实时切换 中/英 界面（无需重启）")
    print("      Ctrl + Alt + R         热重载外部词典（无需重启）")
    print("      Ctrl + Alt + Shift + C 开启/关闭「缺词自动采集模式」")
    return 0


def cmd_restore(args: argparse.Namespace) -> int:
    if args.target_asar:
        asar_path = Path(args.target_asar).resolve()
        backup_path = asar_path.with_suffix(".asar.i18n.bak")
    else:
        app_dir = detect_antigravity_dir(args.app_dir)
        asar_path = app_dir / "resources" / "app.asar"
        backup_path = app_dir / "resources" / "app.asar.i18n.bak"

        if is_antigravity_running():
            if args.kill:
                print("[*] 正在关闭正在运行的 Antigravity...")
                kill_antigravity()
            else:
                print("[!] 检测到 Antigravity.exe 正在运行，请先退出后再还原，或使用 --kill。")
                return 2

    if not backup_path.is_file():
        print(f"[!] 未找到备份文件: {backup_path}")
        return 1

    shutil.copy2(backup_path, asar_path)
    print(f"[+] 已从备份完美还原原始 app.asar: {asar_path}")
    return 0


def cmd_status(args: argparse.Namespace) -> int:
    try:
        if args.target_asar:
            asar_path = Path(args.target_asar).resolve()
            backup_path = asar_path.with_suffix(".asar.i18n.bak")
        else:
            app_dir = detect_antigravity_dir(args.app_dir)
            asar_path = app_dir / "resources" / "app.asar"
            backup_path = app_dir / "resources" / "app.asar.i18n.bak"
        version = get_app_version(asar_path)
        m_ok, p_ok = is_asar_patched(asar_path)
        print(f"Antigravity ASAR : {asar_path}")
        print(f"客户端版本        : {version}")
        print(f"补丁状态          : {'已安装' if (m_ok and p_ok) else '未安装'} (main={m_ok}, preload={p_ok})")
        print(f"原始备份          : {'存在' if backup_path.is_file() else '不存在'}")
    except Exception as e:
        print(f"Antigravity 检测失败: {e}")

    dict_path = USER_DATA_DIR / "dictionary.json"
    custom_path = USER_DATA_DIR / "custom.json"
    untrans_path = USER_DATA_DIR / "untranslated.json"
    cfg_path = USER_DATA_DIR / "config.json"

    def count_keys(path: Path, field: Optional[str] = None) -> int:
        if not path.is_file():
            return 0
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            target = data.get(field, {}) if field else data
            return len(target) if isinstance(target, dict) else 0
        except Exception:
            return 0

    print(f"数据目录          : {USER_DATA_DIR}")
    print(f"基础词典词条数    : {count_keys(dict_path, 'exact')}")
    print(f"自定义覆盖词条数  : {count_keys(custom_path, 'exact')}")
    print(f"待翻译采集词条数  : {count_keys(untrans_path)}")
    if cfg_path.is_file():
        print(f"当前配置          : {cfg_path.read_text(encoding='utf-8').strip()}")
    return 0


def cmd_sync_dict(_args: argparse.Namespace) -> int:
    sync_user_data_files(overwrite_dict=True)
    print(f"[+] 已同步最新基础词典至 {USER_DATA_DIR / 'dictionary.json'}（若 Antigravity 正在运行将自动热重载）")
    return 0


def cmd_merge(args: argparse.Namespace) -> int:
    sync_user_data_files(overwrite_dict=False)
    src_file = Path(args.file).expanduser().resolve()
    incoming = json.loads(src_file.read_text(encoding="utf-8"))
    if isinstance(incoming, dict) and "exact" in incoming and isinstance(incoming["exact"], dict):
        pairs = incoming["exact"]
    elif isinstance(incoming, dict):
        pairs = incoming
    else:
        raise ValueError("翻译文件应为 JSON 对象 {\"English\": \"中文\"}")

    custom_path = USER_DATA_DIR / "custom.json"
    custom = json.loads(custom_path.read_text(encoding="utf-8"))
    exact = custom.setdefault("exact", {})
    added = 0
    for k, v in pairs.items():
        if isinstance(k, str) and isinstance(v, str) and v.strip():
            exact[k] = v.strip()
            added += 1

    custom["exact"] = dict(sorted(exact.items(), key=lambda kv: kv[0].lower()))
    custom_path.write_text(json.dumps(custom, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # Remove newly translated keys from untranslated.json if present
    untrans_path = USER_DATA_DIR / "untranslated.json"
    if untrans_path.is_file():
        untrans = json.loads(untrans_path.read_text(encoding="utf-8"))
        if isinstance(untrans, dict):
            remaining = {k: v for k, v in untrans.items() if k not in exact}
            untrans_path.write_text(json.dumps(remaining, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"[+] 已合并 {added} 条翻译到 {custom_path}（Antigravity 若在运行将自动热生效）")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Antigravity 2.x 桌面端中文界面本地化工具")
    parser.add_argument("--app-dir", help="自定义 Antigravity 安装目录（默认自动检测）")
    parser.add_argument("--target-asar", help="直接指定目标 app.asar 路径（用于测试）")
    sub = parser.add_subparsers(dest="command", required=True)

    p_inst = sub.add_parser("install", help="备份并安装中文界面补丁")
    p_inst.add_argument("--kill", action="store_true", help="自动关闭正在运行的 Antigravity.exe 后打补丁")
    p_inst.set_defaults(func=cmd_install)

    p_rest = sub.add_parser("restore", help="从备份还原原始英文 app.asar")
    p_rest.add_argument("--kill", action="store_true", help="自动关闭正在运行的 Antigravity.exe 后还原")
    p_rest.set_defaults(func=cmd_restore)

    p_stat = sub.add_parser("status", help="查看补丁与词典状态")
    p_stat.set_defaults(func=cmd_status)

    p_sync = sub.add_parser("sync-dict", help="仅同步基础词典（不改 app.asar，支持运行中热更新）")
    p_sync.set_defaults(func=cmd_sync_dict)

    p_merge = sub.add_parser("merge", help="将翻译好的 JSON 合并进 custom.json 并清理 untranslated.json")
    p_merge.add_argument("file", help="包含 {\"English\": \"中文\"} 的 JSON 文件路径")
    p_merge.set_defaults(func=cmd_merge)

    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
