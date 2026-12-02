#!/usr/bin/env python3
"""Gera o pacote .zip limpo da extensão TabAb Slideshow para:
- Upload na Microsoft Edge Add-ons / Chrome Web Store
- Distribuição e extração para instalação local (Windows e Linux)
"""

import json
import os
import zipfile

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
DIST_DIR = os.path.join(ROOT_DIR, "dist")

EXTENSION_FILES = [
    "manifest.json",
    "background.js",
    "offscreen.html",
    "offscreen.js",
    "content.js",
    "popup.html",
    "popup.css",
    "popup.js",
    "options.html",
    "options.css",
    "options.js",
]

EXTENSION_DIRS = [
    "icons",
]


def build_zip():
    manifest_path = os.path.join(ROOT_DIR, "manifest.json")
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    desc = manifest.get("description", "")
    if len(desc) > 132:
        raise ValueError(f"description em manifest.json tem {len(desc)} caracteres (máximo permitido pelas lojas: 132)")

    version = manifest.get("version", "1.0.0")
    os.makedirs(DIST_DIR, exist_ok=True)
    zip_name = f"tabab-slideshow-v{version}.zip"
    zip_path = os.path.join(DIST_DIR, zip_name)

    added = []
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel_file in EXTENSION_FILES:
            abs_file = os.path.join(ROOT_DIR, rel_file)
            if not os.path.isfile(abs_file):
                raise FileNotFoundError(f"Arquivo obrigatório ausente: {rel_file}")
            zf.write(abs_file, arcname=rel_file)
            added.append(rel_file)

        for rel_dir in EXTENSION_DIRS:
            abs_dir = os.path.join(ROOT_DIR, rel_dir)
            for root, _, files in os.walk(abs_dir):
                for fname in sorted(files):
                    if not fname.lower().endswith(".png"):
                        continue
                    abs_path = os.path.join(root, fname)
                    arcname = os.path.relpath(abs_path, ROOT_DIR).replace("\\", "/")
                    zf.write(abs_path, arcname=arcname)
                    added.append(arcname)

    size_kb = os.path.getsize(zip_path) / 1024
    print(f"Pacote gerado com sucesso: {zip_path}")
    print(f"Arquivos incluídos ({len(added)}): {', '.join(added)}")
    print(f"Tamanho total: {size_kb:.1f} KB")
    return zip_path


if __name__ == "__main__":
    build_zip()
